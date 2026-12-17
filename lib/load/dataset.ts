import type { PrismaClient } from "@prisma/client";
import { hashPassword } from "@/lib/auth/password";
import { reconcileAlerts } from "@/lib/spatial/alerts";

/**
 * A practice dataset for local testing: several farms, thousands of animals, and a long GPS history.
 *
 * The device keys are PREDICTABLE (so the load test can use them without storing a file), which makes this
 * dataset a local-only tool. It refuses to run against anything but a local database.
 */
export interface DatasetSpec {
  farms: number;
  animalsPerFarm: number;
  days: number;
  /** Minutes between stored fixes for each animal. */
  intervalMinutes: number;
  /** Fences per farm: one keep-in paddock plus (n - 1) keep-out squares. */
  fencesPerFarm: number;
  /** Index of the first farm (default 0). Farms are numbered first .. first + farms - 1, at most 999. */
  firstFarm?: number;
}

export const TIERS: Record<"tiny" | "small" | "medium" | "large", DatasetSpec> = {
  tiny: { farms: 1, animalsPerFarm: 5, days: 1, intervalMinutes: 15, fencesPerFarm: 2 },
  small: { farms: 3, animalsPerFarm: 100, days: 3, intervalMinutes: 15, fencesPerFarm: 4 },
  medium: { farms: 10, animalsPerFarm: 500, days: 7, intervalMinutes: 15, fencesPerFarm: 8 },
  large: { farms: 20, animalsPerFarm: 2000, days: 7, intervalMinutes: 15, fencesPerFarm: 12 },
};

export const PRACTICE_PASSWORD = "Practice-demo-1";
export const practiceEmail = (farmIndex: number): string => `practice-${farmIndex}@example.test`;
export const practiceSlug = (farmIndex: number): string => `practice-${farmIndex}`;
export const practiceTag = (farmIndex: number, animal: number): string => `P${farmIndex}-${String(animal).padStart(5, "0")}`;
/** Valid device key shape: tvx_live_ + 32 URL-safe characters. */
export function practiceKey(farmIndex: number, animal: number): string {
  return `tvx_live_${`Practice${String(farmIndex).padStart(3, "0")}${String(animal).padStart(6, "0")}`.padEnd(32, "x")}`;
}
/** Where farm n sits: farms are about 17 km apart so their tracks never overlap. */
export const farmHome = (farmIndex: number): { lng: number; lat: number } => ({ lng: 10.15 + (farmIndex % 5) * 0.16, lat: 5.0 + Math.floor(farmIndex / 5) * 0.16 + (farmIndex % 5) * 0.01 });

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function assertLocalDatabase(databaseUrl: string | undefined, env: string | undefined = process.env.NODE_ENV): void {
  if (env === "production") throw new Error("Refusing to create practice data when NODE_ENV=production.");
  let host = "";
  try { host = new URL(databaseUrl ?? "").hostname; } catch { /* handled below */ }
  if (!LOCAL_HOSTS.has(host)) throw new Error(`Refusing to create practice data on "${host || "an unknown host"}": its device keys are predictable. Use a local database.`);
}

export function assertSpec(spec: DatasetSpec): void {
  const within = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;
  if (!within(spec.firstFarm ?? 0, 0, 999) || (spec.firstFarm ?? 0) + spec.farms > 1000 || !within(spec.farms, 1, 100) || !within(spec.animalsPerFarm, 1, 20_000) || !within(spec.days, 1, 90) || !within(spec.intervalMinutes, 1, 1440) || !within(spec.fencesPerFarm, 1, 200)) {
    throw new Error("Dataset size out of range (farms 1-100, animals 1-20000, days 1-90, interval 1-1440 minutes, fences 1-200).");
  }
}

export interface DatasetReport {
  farms: number;
  animals: number;
  fixes: number;
  fences: number;
  seconds: number;
}

/** Adds the dataset. Run it once; `purgeDataset` removes it. */
export async function createDataset(db: PrismaClient, spec: DatasetSpec, log: (line: string) => void = () => undefined): Promise<DatasetReport> {
  assertSpec(spec);
  const started = Date.now();
  const passwordHash = await hashPassword(PRACTICE_PASSWORD);
  const pings = Math.floor((spec.days * 24 * 60) / spec.intervalMinutes);
  let animals = 0, fixes = 0, fences = 0;

  const first = spec.firstFarm ?? 0;
  for (let f = first; f < first + spec.farms; f += 1) {
    const home = farmHome(f);
    const slug = practiceSlug(f);
    const existing = await db.farm.findUnique({ where: { slug }, select: { id: true } });
    if (existing) throw new Error(`Farm "${slug}" already exists. Run with --purge first.`);

    const farm = await db.farm.create({ data: { name: `Practice Farm ${f}`, slug } });
    await db.user.create({ data: { farmId: farm.id, fullName: `Practice Owner ${f}`, email: practiceEmail(f), passwordHash, role: "OWNER", emailVerifiedAt: new Date() } });

    // Fences: a paddock around home, then keep-out squares scattered inside it.
    await db.$executeRaw`
      INSERT INTO "Geofence" ("farmId","name","type","isActive","boundary")
      SELECT ${farm.id}::uuid, 'Paddock', 'KEEP_IN', true,
             ST_MakeEnvelope(${home.lng}::float8 - 0.02, ${home.lat}::float8 - 0.02, ${home.lng}::float8 + 0.02, ${home.lat}::float8 + 0.02, 4326)`;
    if (spec.fencesPerFarm > 1) {
      await db.$executeRaw`
        INSERT INTO "Geofence" ("farmId","name","type","isActive","boundary")
        SELECT ${farm.id}::uuid, 'Keep out ' || n, 'KEEP_OUT', true,
               ST_MakeEnvelope(${home.lng}::float8 + ((n % 7) - 3) * 0.004, ${home.lat}::float8 + ((n % 5) - 2) * 0.005,
                               ${home.lng}::float8 + ((n % 7) - 3) * 0.004 + 0.002, ${home.lat}::float8 + ((n % 5) - 2) * 0.005 + 0.002, 4326)
        FROM generate_series(1, ${spec.fencesPerFarm - 1}::int) n`;
    }
    fences += spec.fencesPerFarm;

    // Devices (with predictable keys) and animals.
    await db.$executeRaw`
      INSERT INTO "Sensor" ("farmId","macAddress","model","status","batteryLevel","apiKeyHash","apiKeyPrefix","apiKeyCreatedAt")
      SELECT ${farm.id}::uuid, upper(lpad(to_hex(${f}::int * 1000000 + n::int), 16, '0')), 'Practice Collar', 'ONLINE', 40 + (n % 60),
             encode(sha256(convert_to('tvx_live_' || rpad('Practice' || lpad(${f}::text,3,'0') || lpad(n::text,6,'0'), 32, 'x'), 'utf8')), 'hex'),
             'tvx_live_Prac', now()
      FROM generate_series(1, ${spec.animalsPerFarm}::int) n`;
    await db.$executeRaw`
      INSERT INTO "Livestock" ("farmId","tagNumber","name","species","sex","status","sensorId")
      SELECT ${farm.id}::uuid, 'P' || ${f}::int::text || '-' || lpad(s.n::text, 5, '0'), 'Animal ' || s.n,
             (ARRAY['CATTLE','CATTLE','CATTLE','GOAT','SHEEP'])[1 + (s.n % 5)]::"Species", 'UNKNOWN', 'ACTIVE', s.id
      FROM (SELECT id, (row_number() OVER (ORDER BY "macAddress"))::int AS n FROM "Sensor" WHERE "farmId" = ${farm.id}::uuid) s`;
    animals += spec.animalsPerFarm;

    // History: smooth grazing loops around home; about 1 animal in 50 wanders far enough to leave the paddock.
    const inserted = await db.$executeRaw`
      INSERT INTO "LocationHistory" ("farmId","livestockId","sensorId","recordedAt","location","accuracyMeters","speedKmh")
      SELECT ${farm.id}::uuid, a.id, a."sensorId",
             date_trunc('minute', now()) - make_interval(mins => ((${pings}::int - g::int) * ${spec.intervalMinutes}::int)),
             ST_SetSRID(ST_MakePoint(
               ${home.lng}::float8 + a.reach * 0.011 * sin(g * 0.045 + a.phase) + 0.003 * sin(g * 0.31 + a.phase * 2),
               ${home.lat}::float8 + a.reach * 0.009 * cos(g * 0.037 + a.phase) + 0.003 * cos(g * 0.27 + a.phase)), 4326),
             3 + 9 * abs(sin(g + a.phase)), 0.2 + 2.5 * abs(sin(g * 0.2 + a.phase))
      FROM (SELECT l.id, l."sensorId",
                   (abs(hashtextextended(l.id::text, 7)) % 6283) / 1000.0 AS phase,
                   CASE WHEN abs(hashtextextended(l.id::text, 11)) % 50 = 0 THEN 3.2 ELSE 1 END AS reach
            FROM "Livestock" l WHERE l."farmId" = ${farm.id}::uuid) a
      CROSS JOIN generate_series(1, ${pings}::int) g`;
    fixes += Number(inserted);

    await db.$executeRaw`
      UPDATE "Sensor" s SET "lastPingAt" = h."recordedAt", "lastLocation" = h."location"
      FROM (SELECT DISTINCT ON ("sensorId") "sensorId", "recordedAt", "location" FROM "LocationHistory" WHERE "farmId" = ${farm.id}::uuid ORDER BY "sensorId", "recordedAt" DESC) h
      WHERE s."id" = h."sensorId" AND s."farmId" = ${farm.id}::uuid`;
    const alerts = await reconcileAlerts(db, farm.id);
    log(`farm ${f - first + 1}/${spec.farms}: ${spec.animalsPerFarm} animals, ${Number(inserted).toLocaleString("en")} fixes, ${alerts.opened} alerts opened`);
  }
  await db.$executeRawUnsafe("ANALYZE");
  return { farms: spec.farms, animals, fixes, fences, seconds: (Date.now() - started) / 1000 };
}

/** Removes every practice farm and everything under it. Needs an administrative role (it deletes audit rows). */
export async function purgeDataset(db: PrismaClient, range: { from: number; to: number } = { from: 0, to: 999 }): Promise<number> {
  const all = await db.farm.findMany({ where: { slug: { startsWith: "practice-" } }, select: { id: true, slug: true } });
  const farms = all.filter(({ slug }) => {
    const n = /^practice-(\d{1,3})$/.exec(slug)?.[1];
    return n !== undefined && Number(n) >= range.from && Number(n) <= range.to;
  });
  for (const { id } of farms) {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('travex.audit_purge', 'on', true)`;
      for (const table of ["AuditEvent", "GeofenceAlert", "LocationHistory", "Invitation", "AuthToken", "Session", "GatewayKey"]) {
        await tx.$executeRawUnsafe(`DELETE FROM "${table}" WHERE "farmId" = '${id}'::uuid`);
      }
      await tx.$executeRaw`UPDATE "Livestock" SET "sensorId" = NULL WHERE "farmId" = ${id}::uuid`;
      for (const table of ["Livestock", "Sensor", "Geofence", "User"]) {
        await tx.$executeRawUnsafe(`DELETE FROM "${table}" WHERE "farmId" = '${id}'::uuid`);
      }
      await tx.$executeRaw`DELETE FROM "Farm" WHERE "id" = ${id}::uuid`;
    }, { timeout: 600_000, maxWait: 600_000 });
  }
  return farms.length;
}
