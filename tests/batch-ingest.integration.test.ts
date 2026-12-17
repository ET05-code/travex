/** The set-based batch path must leave the database exactly as the one-fix-at-a-time path does. */
import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { db } from "../lib/db";
import { recordLocation, recordLocationBatch, type GpsFix } from "../lib/spatial/locations";
import { purgeFarms } from "./helpers/cleanup";

const tag = randomBytes(3).toString("hex");
const farmIds: string[] = [];

interface Rig { farmId: string; sensorId: string; livestockId: string | null; fenceId: string }

async function rig(label: string, withAnimal = true): Promise<Rig> {
  const farm = await db.farm.create({ data: { name: `Batch ${label} ${tag}`, slug: `batch-${label}-${tag}` } });
  farmIds.push(farm.id);
  const sensor = await db.sensor.create({ data: { farmId: farm.id, macAddress: `BT${label.toUpperCase()}${tag.toUpperCase()}`.slice(0, 12).padEnd(12, "0"), status: "ONLINE", batteryLevel: 90 } });
  const animal = withAnimal ? await db.livestock.create({ data: { farmId: farm.id, tagNumber: `T-${label}`, species: "CATTLE", sensorId: sensor.id } }) : null;
  // KEEP_IN square: lng 10.0-10.1, lat 5.0-5.1
  const [fence] = await db.$queryRaw<Array<{ id: string }>>`
    INSERT INTO "Geofence" ("farmId","name","type","isActive","boundary")
    VALUES (${farm.id}::uuid, 'Paddock', 'KEEP_IN', true, ST_MakeEnvelope(10.0, 5.0, 10.1, 5.1, 4326)) RETURNING "id"::text`;
  return { farmId: farm.id, sensorId: sensor.id, livestockId: animal?.id ?? null, fenceId: fence!.id };
}

const T0 = Date.now() - 3_600_000;
const at = (minutes: number) => new Date(T0 + minutes * 60_000);
const fix = (minutes: number, lng: number, lat: number, extra: Partial<GpsFix> = {}): Omit<GpsFix, "sensorId"> => ({ recordedAt: at(minutes), lng, lat, ...extra });

async function snapshot(r: Rig) {
  const history = await db.$queryRaw<Array<{ t: string; lng: number; lat: number; acc: number | null; spd: number | null }>>`
    SELECT "recordedAt"::text AS t, ST_X("location") AS lng, ST_Y("location") AS lat, "accuracyMeters" AS acc, "speedKmh" AS spd
    FROM "LocationHistory" WHERE "sensorId" = ${r.sensorId}::uuid ORDER BY "recordedAt"`;
  const [sensor] = await db.$queryRaw<Array<{ ping: string | null; battery: number | null; status: string; lng: number | null; lat: number | null }>>`
    SELECT "lastPingAt"::text AS ping, "batteryLevel" AS battery, "status"::text AS status, ST_X("lastLocation") AS lng, ST_Y("lastLocation") AS lat FROM "Sensor" WHERE "id" = ${r.sensorId}::uuid`;
  const alerts = await db.$queryRaw<Array<{ status: string; episodes: number; at: string }>>`
    SELECT "status"::text AS status, "episodes" AS episodes, "lastSeenAt"::text AS at FROM "GeofenceAlert" WHERE "farmId" = ${r.farmId}::uuid ORDER BY "geofenceId"`;
  return { history, sensor, alerts };
}

/** Old path: one fix at a time, oldest first (this is how ingestFixes used to work). */
async function oneByOne(r: Rig, fixes: Array<Omit<GpsFix, "sensorId">>) {
  const ordered = [...fixes].sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());
  let stored = 0, duplicates = 0;
  for (const f of ordered) {
    const out = await recordLocation(db, r.farmId, { ...f, sensorId: r.sensorId });
    if (out.status === "inserted") stored += 1; else if (out.status === "duplicate") duplicates += 1;
  }
  return { stored, duplicates };
}

async function compare(name: string, make: (r: Rig) => Array<Array<Omit<GpsFix, "sensorId">>>) {
  const a = await rig(`${name}a`), b = await rig(`${name}b`);
  let oldTotals = { stored: 0, duplicates: 0 }, newTotals = { stored: 0, duplicates: 0 };
  for (const group of make(a)) { const o = await oneByOne(a, group); oldTotals = { stored: oldTotals.stored + o.stored, duplicates: oldTotals.duplicates + o.duplicates }; }
  for (const group of make(b)) { const n = await recordLocationBatch(db, b.farmId, b.sensorId, group); newTotals = { stored: newTotals.stored + n.inserted, duplicates: newTotals.duplicates + n.duplicates }; }
  assert.deepEqual(newTotals, oldTotals, `${name}: stored/duplicate counts`);
  assert.deepEqual(await snapshot(b), await snapshot(a), `${name}: database state`);
}

describe("batch ingestion parity (PostgreSQL)", () => {
  after(async () => { await purgeFarms(db, farmIds); await db.$disconnect(); });
  before(() => undefined);

  it("a plain in-order batch, inside the fence", () => compare("plain", () => [[fix(1, 10.01, 5.01, { accuracyMeters: 5, speedKmh: 1.2, batteryLevel: 80 }), fix(2, 10.02, 5.02), fix(3, 10.03, 5.03, { batteryLevel: 70 })]]));
  it("an out-of-order batch gives the same result as sorted", () => compare("order", () => [[fix(3, 10.03, 5.03), fix(1, 10.01, 5.01), fix(2, 10.02, 5.02, { batteryLevel: 60 })]]));
  it("repeated fixes inside one batch and across batches are counted as duplicates", () => compare("dups", () => [[fix(1, 10.01, 5.01), fix(1, 10.05, 5.05), fix(2, 10.02, 5.02)], [fix(2, 10.02, 5.02), fix(3, 10.03, 5.03)]]));
  it("leaving the fence at the newest fix opens exactly one alert; returning resolves it", () => compare("breach", () => [[fix(1, 10.01, 5.01), fix(2, 10.5, 5.5)], [fix(3, 10.02, 5.02), fix(4, 10.03, 5.03)], [fix(5, 11.0, 6.0), fix(6, 11.1, 6.1)]]));
  it("a late batch older than what is known does not move the sensor or alerts", () => compare("late", () => [[fix(10, 10.5, 5.5)], [fix(1, 10.01, 5.01), fix(2, 10.02, 5.02)]]));
  it("low battery on the newest fix flips the status; a fix without battery keeps the old level", () => compare("battery", () => [[fix(1, 10.01, 5.01, { batteryLevel: 15 }), fix(2, 10.02, 5.02)], [fix(3, 10.03, 5.03, { batteryLevel: 55 }), fix(4, 10.04, 5.04)]]));

  it("reports what happened: counts and net alert changes", async () => {
    const r = await rig("report");
    const first = await recordLocationBatch(db, r.farmId, r.sensorId, [fix(1, 10.01, 5.01), fix(2, 10.5, 5.5)]);
    assert.deepEqual(first, { inserted: 2, duplicates: 0, unassigned: false, alertsOpened: 1, alertsResolved: 0 });
    const again = await recordLocationBatch(db, r.farmId, r.sensorId, [fix(1, 10.01, 5.01), fix(2, 10.5, 5.5)]);
    assert.deepEqual(again, { inserted: 0, duplicates: 2, unassigned: false, alertsOpened: 0, alertsResolved: 0 });
    const back = await recordLocationBatch(db, r.farmId, r.sensorId, [fix(3, 10.02, 5.02)]);
    assert.equal(back.alertsResolved, 1);
  });

  it("a sensor nobody wears stores nothing but still shows as alive", async () => {
    const r = await rig("free", false);
    const out = await recordLocationBatch(db, r.farmId, r.sensorId, [fix(1, 10.01, 5.01), fix(2, 10.02, 5.02)]);
    assert.deepEqual(out, { inserted: 0, duplicates: 0, unassigned: true, alertsOpened: 0, alertsResolved: 0 });
    const snap = await snapshot(r);
    assert.equal(snap.history.length, 0);
    assert.notEqual(snap.sensor!.ping, null);
  });

  it("cannot write into another farm's animal", async () => {
    const mine = await rig("own"), theirs = await rig("other");
    const out = await recordLocationBatch(db, mine.farmId, theirs.sensorId, [fix(1, 10.01, 5.01)]);
    assert.equal(out.unassigned, true);
    assert.equal((await snapshot(theirs)).history.length, 0);
  });

  it("rejects bad input before touching the database", async () => {
    const r = await rig("bad");
    await assert.rejects(recordLocationBatch(db, r.farmId, r.sensorId, [fix(1, 200, 5)]));
    await assert.rejects(recordLocationBatch(db, r.farmId, r.sensorId, [fix(1, 10, 5, { batteryLevel: 101 })]));
    await assert.rejects(recordLocationBatch(db, r.farmId, r.sensorId, [{ recordedAt: new Date("nope"), lng: 10, lat: 5 }]));
    await assert.rejects(recordLocationBatch(db, "not-a-uuid", r.sensorId, [fix(1, 10, 5)]));
    assert.equal((await snapshot(r)).history.length, 0);
  });

  it("stores 500 fixes in one call", async () => {
    const r = await rig("big");
    const fixes = Array.from({ length: 500 }, (_, i) => fix(i, 10.0 + (i % 100) * 0.0009, 5.0 + (i % 50) * 0.0009, { accuracyMeters: 4 }));
    const out = await recordLocationBatch(db, r.farmId, r.sensorId, fixes);
    assert.equal(out.inserted, 500);
    assert.equal((await snapshot(r)).history.length, 500);
  });
});
