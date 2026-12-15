/**
 * Pretends to be GPS trackers so you can watch animals move on the Command Map.
 *
 * Two modes:
 *
 *  1) A device you registered in the dashboard (no database access needed):
 *       npm run simulate -- --key tvx_live_XXXX --lat 5.96 --lng 10.15
 *
 *  2) Every demo collar of one farm (needs DATABASE_URL; rotates the keys of
 *     sensors whose model is "Demo Collar", i.e. the sample herd only):
 *       npm run simulate -- --email you@example.com
 *
 * Options:  --url http://localhost:3000   --interval 4 (seconds)   --escape (wander out of the fence)
 * Stop with Ctrl-C.
 */
import { db } from "../lib/db";
import { rotateDeviceKey } from "../lib/devices/registry";

interface Args {
  url: string;
  intervalSeconds: number;
  escape: boolean;
  key?: string;
  email?: string;
  lat: number;
  lng: number;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { url: "http://localhost:3000", intervalSeconds: 4, escape: false, lat: 5.96, lng: 10.15 };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const next = argv[i + 1];
    if (flag === "--url" && next) { args.url = next.replace(/\/$/, ""); i += 1; }
    else if (flag === "--interval" && next) { args.intervalSeconds = Math.max(1, Number(next)); i += 1; }
    else if (flag === "--key" && next) { args.key = next; i += 1; }
    else if (flag === "--email" && next) { args.email = next.toLowerCase(); i += 1; }
    else if (flag === "--lat" && next) { args.lat = Number(next); i += 1; }
    else if (flag === "--lng" && next) { args.lng = Number(next); i += 1; }
    else if (flag === "--escape") args.escape = true;
    else { console.error(`Unknown or incomplete option: ${flag}`); process.exit(2); }
  }
  if (!args.key && !args.email) {
    console.error("Give either --key <device key> or --email <farm owner email>. See the header of this file.");
    process.exit(2);
  }
  return args;
}

interface Walker {
  label: string;
  key: string;
  lat: number;
  lng: number;
  heading: number; // radians
  battery: number;
  home: { lat: number; lng: number };
}

const METRES_PER_DEGREE_LAT = 111_320;

function step(walker: Walker, escape: boolean): void {
  // Wander: small turns, 4-14 m per tick. Drift back toward home unless escaping.
  walker.heading += (Math.random() - 0.5) * 0.9;
  const metres = 4 + Math.random() * 10;
  const dLat = (Math.cos(walker.heading) * metres) / METRES_PER_DEGREE_LAT;
  const dLng = (Math.sin(walker.heading) * metres) / (METRES_PER_DEGREE_LAT * Math.cos((walker.lat * Math.PI) / 180));
  walker.lat += dLat;
  walker.lng += dLng;

  const farM = Math.hypot((walker.lat - walker.home.lat) * METRES_PER_DEGREE_LAT, (walker.lng - walker.home.lng) * METRES_PER_DEGREE_LAT * Math.cos((walker.lat * Math.PI) / 180));
  if (!escape && farM > 350) {
    walker.heading = Math.atan2(walker.home.lng - walker.lng, walker.home.lat - walker.lat);
  }
  if (escape) walker.heading += 0.02;
  walker.battery = Math.max(3, walker.battery - (Math.random() < 0.08 ? 1 : 0));
}

async function post(args: Args, walker: Walker): Promise<string> {
  const response = await fetch(`${args.url}/api/v1/ingest`, {
    method: "POST",
    headers: { Authorization: `Bearer ${walker.key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      ts: Math.floor(Date.now() / 1000),
      lat: Number(walker.lat.toFixed(6)),
      lng: Number(walker.lng.toFixed(6)),
      acc: 4 + Math.round(Math.random() * 6),
      speed: Number((Math.random() * 4).toFixed(1)),
      battery: walker.battery,
    }),
  });
  const body = (await response.json().catch(() => ({}))) as { stored?: number; alertsOpened?: number; error?: string; message?: string };
  if (!response.ok) return `${walker.label}: HTTP ${response.status} ${body.error ?? ""} ${body.message ?? ""}`.trim();
  return `${walker.label}: stored ${body.stored ?? 0}${body.alertsOpened ? `, ALERT opened` : ""}`;
}

async function buildWalkers(args: Args): Promise<Walker[]> {
  if (args.key) {
    return [{ label: "device", key: args.key, lat: args.lat, lng: args.lng, heading: Math.random() * Math.PI * 2, battery: 85, home: { lat: args.lat, lng: args.lng } }];
  }

  const user = await db.user.findUnique({ where: { email: args.email! }, select: { farmId: true } });
  if (!user) { console.error(`No account with email ${args.email}.`); process.exit(1); }
  const demo = await db.sensor.findMany({
    where: { farmId: user.farmId, model: "Demo Collar", status: { not: "DECOMMISSIONED" } },
    select: { id: true, livestock: { select: { tagNumber: true } } },
  });
  if (demo.length === 0) {
    console.error("This farm has no demo collars. Sign in, open the Command Map and click “Load sample herd” first.");
    process.exit(1);
  }

  const located = await db.$queryRaw<Array<{ id: string; lng: number | null; lat: number | null }>>`
    SELECT "id", ST_X("lastLocation") AS lng, ST_Y("lastLocation") AS lat FROM "Sensor" WHERE "farmId" = ${user.farmId}::uuid`;
  const where = new Map(located.map((row) => [row.id, row]));

  const walkers: Walker[] = [];
  for (const sensor of demo) {
    const rotated = await rotateDeviceKey(db, user.farmId, sensor.id);
    if (!rotated) continue;
    const at = where.get(sensor.id);
    const lat = at?.lat ?? args.lat;
    const lng = at?.lng ?? args.lng;
    walkers.push({ label: sensor.livestock?.tagNumber ?? rotated.macAddress, key: rotated.apiKey, lat, lng, heading: Math.random() * Math.PI * 2, battery: 70 + Math.floor(Math.random() * 25), home: { lat: 5.96, lng: 10.15 } });
  }
  await db.$disconnect();
  return walkers;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const walkers = await buildWalkers(args);
  console.log(`Simulating ${walkers.length} tracker(s) → ${args.url}  (every ${args.intervalSeconds}s, Ctrl-C to stop)`);

  let tick = 0;
  let stop = false;
  process.on("SIGINT", () => { stop = true; });
  while (!stop) {
    tick += 1;
    const lines = await Promise.all(walkers.map(async (w) => { step(w, args.escape); return post(args, w).catch((e: Error) => `${w.label}: ${e.message}`); }));
    console.log(`#${tick}  ${lines.join("  |  ")}`);
    await new Promise((resolve) => setTimeout(resolve, args.intervalSeconds * 1000));
  }
  console.log("Stopped.");
}

void main();
