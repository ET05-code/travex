/**
 * Load test against a RUNNING Travex server and a database that holds the practice dataset.
 *
 *   npm run load:dataset -- --tier medium
 *   npm run build && npm run start                      (measure a production build, not `next dev`)
 *   npm run load:test -- --url http://localhost:3000 --seconds 10 --out results.json
 *
 * What it measures (each for a fixed time, at several levels of concurrency):
 *   ingest, single fix       one GPS fix per request, spread over many devices
 *   ingest, 50 and 500 fixes the batch sizes trackers use when they buffer offline
 *   rate limit               one device hammering the endpoint: expect a burst, then 429s
 *   map snapshot             what the command map polls, for the biggest farm
 *   animal track             7 days of one animal's history
 *   fence check cost         how the per-fix breach query grows with the number of fences (directly on the database)
 *
 * The load generator runs on the machine it is pointed at unless you run it elsewhere, so absolute numbers are
 * lower than a dedicated test rig would give. Treat them as a floor and compare runs on the same machine.
 */
import { createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { db } from "../../lib/db";
import { findBreaches } from "../../lib/spatial/geofences";
import { assertLocalDatabase, farmHome, practiceKey } from "../../lib/load/dataset";

interface Stat {
  name: string;
  concurrency: number;
  seconds: number;
  requests: number;
  perSecond: number;
  fixesPerSecond: number | null;
  statuses: Record<string, number>;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  bytesPerResponse: number;
}

const args = process.argv.slice(2);
const opt = (flag: string, fallback: string): string => {
  const at = args.indexOf(flag);
  return at >= 0 && args[at + 1] ? args[at + 1]! : fallback;
};
const BASE = opt("--url", "http://localhost:3000").replace(/\/$/, "");
const SECONDS = Number(opt("--seconds", "10"));
const OUT = opt("--out", "");
/** `--only map,fence` runs just those parts: ingest, batch, rate, map, fence. */
const ONLY = opt("--only", "").split(",").filter(Boolean);
const want = (part: string): boolean => ONLY.length === 0 || ONLY.includes(part);

const quantile = (sorted: number[], q: number): number => (sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!);
const round = (n: number, digits = 1): number => Math.round(n * 10 ** digits) / 10 ** digits;

async function drive(
  name: string,
  concurrency: number,
  seconds: number,
  makeRequest: (n: number) => { path: string; init: RequestInit; fixes?: number },
): Promise<Stat> {
  const latencies: number[] = [];
  const statuses: Record<string, number> = {};
  let counter = 0, fixes = 0, bytes = 0;
  const stopAt = performance.now() + seconds * 1000;
  const started = performance.now();
  async function worker(): Promise<void> {
    while (performance.now() < stopAt) {
      const n = counter++;
      const { path, init, fixes: perRequest } = makeRequest(n);
      const t0 = performance.now();
      let key: string;
      try {
        const res = await fetch(BASE + path, init);
        const body = await res.arrayBuffer();
        bytes += body.byteLength;
        key = String(res.status);
        if (res.status === 200 && perRequest) fixes += perRequest;
      } catch {
        key = "network_error";
      }
      latencies.push(performance.now() - t0);
      statuses[key] = (statuses[key] ?? 0) + 1;
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  const elapsed = (performance.now() - started) / 1000;
  const sorted = latencies.sort((a, b) => a - b);
  return {
    name, concurrency, seconds: round(elapsed), requests: sorted.length, perSecond: round(sorted.length / elapsed),
    fixesPerSecond: fixes > 0 ? round(fixes / elapsed) : null, statuses,
    p50: round(quantile(sorted, 0.5)), p95: round(quantile(sorted, 0.95)), p99: round(quantile(sorted, 0.99)), max: round(sorted[sorted.length - 1] ?? 0),
    bytesPerResponse: sorted.length ? Math.round(bytes / sorted.length) : 0,
  };
}

function print(stat: Stat): void {
  const codes = Object.entries(stat.statuses).map(([k, v]) => `${k}:${v}`).join(" ");
  console.log(`${stat.name.padEnd(26)} c=${String(stat.concurrency).padEnd(3)} ${String(stat.perSecond).padStart(8)} req/s${stat.fixesPerSecond ? ` ${String(stat.fixesPerSecond).padStart(9)} fixes/s` : "                 "}  p50 ${String(stat.p50).padStart(7)} ms  p95 ${String(stat.p95).padStart(7)}  p99 ${String(stat.p99).padStart(7)}  [${codes}]`);
}

async function main(): Promise<void> {
  assertLocalDatabase(process.env.DATABASE_URL);
  const results: Stat[] = [];
  const keep = async (stat: Promise<Stat>): Promise<void> => { const s = await stat; results.push(s); print(s); };

  // Which practice farms exist, and how big the biggest is.
  const farms = await db.$queryRaw<Array<{ idx: number; id: string; animals: number }>>`
    SELECT substring(f.slug from 10)::int AS idx, f.id::text AS id, (SELECT count(*)::int FROM "Livestock" l WHERE l."farmId" = f.id) AS animals
    FROM "Farm" f WHERE f.slug ~ '^practice-[0-9]{1,3}$' ORDER BY animals DESC, idx LIMIT 50`;
  if (farms.length === 0) throw new Error("No practice farms. Run `npm run load:dataset -- --tier medium` first.");
  const big = farms[0]!;
  const totalAnimals = farms.reduce((sum, f) => sum + f.animals, 0);
  console.log(`Target ${BASE}. ${farms.length} practice farms, ${totalAnimals.toLocaleString("en")} animals; biggest: farm ${big.idx} with ${big.animals}.\n`);

  const pickDevice = (): { farm: number; animal: number } => {
    const farm = farms[Math.floor(Math.random() * farms.length)]!;
    return { farm: farm.idx, animal: 1 + Math.floor(Math.random() * farm.animals) };
  };
  const home = (farm: number) => farmHome(farm);
  const jitter = (v: number, spread: number) => v + (Math.random() - 0.5) * spread;
  const ingestHeaders = (farm: number, animal: number) => ({ "content-type": "application/json", authorization: `Bearer ${practiceKey(farm, animal)}` });

  console.log("— Ingest: one fix per request —");
  let tsCounter = 0;
  for (const c of want("ingest") ? [1, 8, 32] : []) {
    await keep(drive("ingest single fix", c, SECONDS, () => {
      const { farm, animal } = pickDevice();
      const h = home(farm);
      // Distinct millisecond timestamps per request so nothing is dropped as a duplicate.
      const recordedAt = new Date(Date.now() - 1000 + (tsCounter++ % 997)).toISOString();
      return { path: "/api/v1/ingest", init: { method: "POST", headers: ingestHeaders(farm, animal), body: JSON.stringify({ lat: jitter(h.lat, 0.02), lng: jitter(h.lng, 0.02), ts: recordedAt, battery: 70 }) }, fixes: 1 };
    }));
  }

  console.log("\n— Ingest: buffered batches —");
  const t0 = Date.now() - 6 * 3600_000;
  for (const [size, c] of want("batch") ? ([[50, 4], [50, 16], [500, 4], [500, 8]] as const) : []) {
    let batch = 0;
    await keep(drive(`ingest batch of ${size}`, c, SECONDS, () => {
      const { farm, animal } = pickDevice();
      const h = home(farm);
      const base = t0 - (batch++) * size * 1000; // every request gets its own window of time
      const fixes = Array.from({ length: size }, (_, i) => ({ lat: jitter(h.lat, 0.02), lng: jitter(h.lng, 0.02), ts: new Date(base + i * 1000).toISOString() }));
      return { path: "/api/v1/ingest", init: { method: "POST", headers: ingestHeaders(farm, animal), body: JSON.stringify({ fixes }) }, fixes: size };
    }));
  }

  console.log("\n— Rate limit: one device, as fast as possible —");
  if (want("rate")) {
    const farm = big.idx, animal = big.animals;
    await keep(drive("one device hammering", 1, 5, (n) => {
      const h = home(farm);
      return { path: "/api/v1/ingest", init: { method: "POST", headers: ingestHeaders(farm, animal), body: JSON.stringify({ lat: h.lat, lng: h.lng, ts: new Date(Date.now() - 500_000 - n).toISOString() }) }, fixes: 1 };
    }));
  }

  console.log("\n— Map and history reads (signed-in owner of the biggest farm) —");
  const owner = await db.user.findFirstOrThrow({ where: { farmId: big.id }, select: { id: true, farmId: true } });
  const token = randomBytes(32).toString("base64url");
  await db.session.create({ data: { userId: owner.id, farmId: owner.farmId, tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 3600_000) } });
  const cookie = { cookie: `travex_session=${token}` };
  for (const c of want("map") ? [1, 8, 24] : []) await keep(drive(`map snapshot (${big.animals} animals)`, c, SECONDS, () => ({ path: "/api/map/live", init: { headers: cookie } })));
  const sample = await db.$queryRaw<Array<{ id: string }>>`SELECT id::text FROM "Livestock" WHERE "farmId" = ${big.id}::uuid ORDER BY "tagNumber" LIMIT 200`;
  for (const [hours, c] of want("map") ? ([[24, 8], [168, 8]] as const) : []) {
    await keep(drive(`track, last ${hours} h`, c, SECONDS, () => ({ path: `/api/map/track?animalId=${sample[Math.floor(Math.random() * sample.length)]!.id}&hours=${hours}`, init: { headers: cookie } })));
  }
  await db.session.deleteMany({ where: { userId: owner.id, tokenHash: createHash("sha256").update(token).digest("hex") } });

  console.log("\n— Fence check cost per fix (directly on the database) —");
  const fenceTimes: Array<{ fences: number; msPerFix: number }> = [];
  if (want("fence")) {
    const scratch = await db.farm.create({ data: { name: "Scratch fences", slug: "practice-999" } });
    try {
      let have = 0;
      for (const target of [1, 12, 100, 500, 2000]) {
        await db.$executeRaw`
          INSERT INTO "Geofence" ("farmId","name","type","isActive","boundary")
          SELECT ${scratch.id}::uuid, 'f' || n, CASE WHEN n = 1 THEN 'KEEP_IN' ELSE 'KEEP_OUT' END::"GeofenceType", true,
                 ST_MakeEnvelope(10.0 + (n % 50) * 0.01, 5.0 + (n / 50) * 0.01, 10.0 + (n % 50) * 0.01 + 0.004, 5.0 + (n / 50) * 0.01 + 0.004, 4326)
          FROM generate_series(${have + 1}::int, ${target}::int) n`;
        have = target;
        await db.$executeRawUnsafe("ANALYZE \"Geofence\"");
        const N = 300;
        const s = performance.now();
        for (let i = 0; i < N; i += 1) await findBreaches(db, scratch.id, { lng: 10.0 + Math.random() * 0.5, lat: 5.0 + Math.random() * 0.4 });
        const per = (performance.now() - s) / N;
        fenceTimes.push({ fences: target, msPerFix: round(per, 2) });
        console.log(`${String(target).padStart(5)} fences: ${round(per, 2)} ms per fix`);
      }
    } finally {
      await db.geofence.deleteMany({ where: { farmId: scratch.id } });
      await db.farm.delete({ where: { id: scratch.id } });
    }
  }

  console.log("\n— Database size —");
  const sizes = await db.$queryRaw<Array<{ name: string; rows: number; table: string; indexes: string }>>`
    SELECT c.relname::text AS name, c.reltuples::bigint::float8 AS rows,
           pg_size_pretty(pg_table_size(c.oid)) AS "table", pg_size_pretty(pg_indexes_size(c.oid)) AS indexes
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname IN ('LocationHistory','Sensor','Livestock','Geofence','GeofenceAlert','AuditEvent','RateLimitBucket')
    ORDER BY pg_total_relation_size(c.oid) DESC`;
  for (const s of sizes) console.log(`${s.name.padEnd(18)} ~${Math.round(Number(s.rows)).toLocaleString("en").padStart(12)} rows  table ${s.table.padStart(9)}  indexes ${s.indexes.padStart(9)}`);

  if (OUT) writeFileSync(OUT, JSON.stringify({ when: new Date().toISOString(), base: BASE, farms: farms.length, animals: totalAnimals, results, fenceTimes, sizes }, null, 2));
}

main()
  .catch((error: unknown) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; })
  .finally(() => db.$disconnect());
