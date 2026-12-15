/**
 * End-to-end data-layer tests against a REAL PostgreSQL + PostGIS database
 * (DATABASE_URL). They create their own farms and delete them afterwards.
 */
import { strict as assert } from "node:assert";
import { after, before, describe, it } from "node:test";
import { randomBytes } from "node:crypto";
import { db } from "../lib/db";
import {
  DeviceError,
  assignDevice,
  authenticateDevice,
  decommissionDevice,
  listDevices,
  registerDevice,
  rotateDeviceKey,
} from "../lib/devices/registry";
import { ingestFixes } from "../lib/devices/ingest";
import { parseIngestBody } from "../lib/devices/payload";
import { createGeofence } from "../lib/spatial/geofences";
import { listAlerts, reconcileAlerts } from "../lib/spatial/alerts";
import { getFarmKpis, getHerd } from "../lib/spatial/locations";

const tag = randomBytes(3).toString("hex");
const farmIds: string[] = [];

async function makeFarm(label: string): Promise<string> {
  const farm = await db.farm.create({ data: { name: `IT ${label} ${tag}`, slug: `it-${label}-${tag}` } });
  farmIds.push(farm.id);
  return farm.id;
}

async function makeAnimal(farmId: string, tagNumber: string): Promise<string> {
  const animal = await db.livestock.create({ data: { farmId, tagNumber, species: "CATTLE" } });
  return animal.id;
}

function mac(): string {
  const t = randomBytes(3).toString("hex");
  return `02:AA:BB:${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4, 6)}`.toUpperCase();
}

const PADDOCK = {
  type: "Polygon",
  coordinates: [[[10.14, 5.95], [10.16, 5.95], [10.16, 5.97], [10.14, 5.97], [10.14, 5.95]]],
};
const INSIDE = { lng: 10.15, lat: 5.96 };
const OUTSIDE = { lng: 10.2, lat: 6.0 };
const T0 = Date.now() - 3_600_000;
const at = (minutes: number): string => new Date(T0 + minutes * 60_000).toISOString();

function send(device: { sensorId: string; farmId: string; macAddress: string }, fixes: unknown[]) {
  return ingestFixes(db, device, parseIngestBody(fixes));
}

describe("device ingestion + alerts (PostGIS)", () => {
  let farmA = "";
  let farmB = "";
  let animalA = "";
  let device: { sensorId: string; farmId: string; macAddress: string };
  let key = "";
  let fenceId = "";

  before(async () => {
    farmA = await makeFarm("a");
    farmB = await makeFarm("b");
    animalA = await makeAnimal(farmA, "T-001");
    const registered = await registerDevice(db, farmA, { macAddress: mac(), model: "Test Collar" });
    key = registered.apiKey;
    await assignDevice(db, farmA, animalA, registered.id);
    const auth = await authenticateDevice(db, key);
    assert.ok(auth, "freshly registered key must authenticate");
    device = auth;
    const fence = await createGeofence(db, farmA, { name: "Paddock", type: "KEEP_IN", boundary: PADDOCK });
    fenceId = fence.id;
  });

  after(async () => {
    for (const id of farmIds) {
      await db.$executeRaw`DELETE FROM "GeofenceAlert" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "LocationHistory" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "Livestock" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "Sensor" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "Geofence" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "Farm" WHERE "id" = ${id}::uuid`;
    }
    await db.$disconnect();
  });

  it("authenticates by key and takes the farm from the device record", async () => {
    assert.equal(device.farmId, farmA);
    assert.equal(await authenticateDevice(db, "tvx_live_" + "x".repeat(32)), null);
    assert.equal(await authenticateDevice(db, "garbage"), null);
  });

  it("stores an in-fence fix without opening an alert", async () => {
    const r = await send(device, [{ ...INSIDE, ts: at(0), battery: 90 }]);
    assert.equal(r.stored, 1);
    assert.equal(r.alertsOpened, 0);
    assert.equal((await listAlerts(db, farmA)).length, 0);
    const herd = await getHerd(db, farmA);
    assert.equal(herd[0]?.breaching, false);
    // The fix is an hour old (see T0), so the collar already counts as offline.
    assert.equal(herd[0]?.online, false);
  });

  it("is idempotent for retransmitted fixes", async () => {
    const r = await send(device, [{ ...INSIDE, ts: at(0), battery: 90 }]);
    assert.equal(r.stored, 0);
    assert.equal(r.duplicates, 1);
  });

  it("opens exactly one alert when the animal leaves, and keeps it open", async () => {
    const first = await send(device, [{ ...OUTSIDE, ts: at(5) }]);
    assert.equal(first.alertsOpened, 1);
    const second = await send(device, [{ ...OUTSIDE, ts: at(6) }, { ...OUTSIDE, ts: at(7) }]);
    assert.equal(second.alertsOpened, 0);
    const open = await listAlerts(db, farmA, { status: "OPEN" });
    assert.equal(open.length, 1);
    assert.equal(open[0]?.geofenceId, fenceId);
    assert.equal(open[0]?.episodes, 1);
    assert.equal((await getFarmKpis(db, farmA)).geofenceBreaches, 1);
    assert.equal((await getHerd(db, farmA))[0]?.breaching, true);
  });

  it("ignores a late buffered fix when deciding alerts", async () => {
    // An old INSIDE fix (before the breach) arrives late: it is stored but must not close the alert.
    const r = await send(device, [{ ...INSIDE, ts: at(2) }]);
    assert.equal(r.stored, 1);
    assert.equal(r.alertsResolved, 0);
    assert.equal((await listAlerts(db, farmA, { status: "OPEN" })).length, 1);
  });

  it("resolves the alert when the animal returns, and re-opens it as episode 2", async () => {
    const back = await send(device, [{ ...INSIDE, ts: at(10) }]);
    assert.equal(back.alertsResolved, 1);
    const resolved = await listAlerts(db, farmA, { status: "RESOLVED" });
    assert.equal(resolved.length, 1);
    assert.ok(resolved[0]?.resolvedAt);

    const again = await send(device, [{ ...OUTSIDE, ts: at(15) }]);
    assert.equal(again.alertsOpened, 1);
    const all = await listAlerts(db, farmA);
    assert.equal(all.length, 1, "still one row per animal+fence");
    assert.equal(all[0]?.status, "OPEN");
    assert.equal(all[0]?.episodes, 2);
  });

  it("rejects an inconsistent alert row at the database level", async () => {
    await assert.rejects(
      db.$executeRaw`UPDATE "GeofenceAlert" SET "status" = 'RESOLVED', "resolvedAt" = NULL WHERE "farmId" = ${farmA}::uuid`,
      /GeofenceAlert_status_resolved_chk/,
    );
  });

  it("keeps a registered-but-unassigned device alive without storing its fixes", async () => {
    const spare = await registerDevice(db, farmA, { macAddress: mac() });
    const auth = await authenticateDevice(db, spare.apiKey);
    assert.ok(auth);
    const r = await send(auth, [{ ...INSIDE, ts: new Date(Date.now() - 60_000).toISOString(), battery: 77 }]);
    assert.equal(r.unassigned, 1);
    assert.equal(r.stored, 0);
    const listed = (await listDevices(db, farmA)).find((d) => d.id === spare.id);
    assert.equal(listed?.online, true);
    assert.equal(listed?.batteryLevel, 77);
    assert.equal(listed?.animal, null);
  });

  it("rotating a key kills the old one immediately", async () => {
    const rotated = await rotateDeviceKey(db, farmA, device.sensorId);
    assert.ok(rotated);
    assert.equal(await authenticateDevice(db, key), null);
    const auth = await authenticateDevice(db, rotated.apiKey);
    assert.equal(auth?.sensorId, device.sensorId);
    key = rotated.apiKey;
  });

  it("never lets one farm touch another farm's devices", async () => {
    assert.equal(await rotateDeviceKey(db, farmB, device.sensorId), null);
    const animalB = await makeAnimal(farmB, "B-001");
    await assert.rejects(assignDevice(db, farmB, animalB, device.sensorId), DeviceError);
    assert.equal(await decommissionDevice(db, farmB, device.sensorId), false);
    assert.equal((await listDevices(db, farmB)).length, 0);
    assert.equal((await getHerd(db, farmB)).every((row) => row.sensorId === null), true);
  });

  it("refuses a second animal on the same device", async () => {
    const another = await makeAnimal(farmA, "T-002");
    await assert.rejects(assignDevice(db, farmA, another, device.sensorId), /already on animal T-001/);
  });

  it("treats a silent device as offline", async () => {
    await db.$executeRaw`UPDATE "Sensor" SET "lastPingAt" = now() - interval '2 hours' WHERE "id" = ${device.sensorId}::uuid`;
    assert.equal((await getHerd(db, farmA)).find((r) => r.livestockId === animalA)?.online, false);
    const kpis = await getFarmKpis(db, farmA);
    assert.equal(kpis.sensorsOnline, 1, "only the spare device is online");
  });

  it("reconciles alerts when a fence appears or is switched off", async () => {
    const farm = await makeFarm("c");
    const animal = await makeAnimal(farm, "R-001");
    const reg = await registerDevice(db, farm, { macAddress: mac() });
    await assignDevice(db, farm, animal, reg.id);
    const auth = await authenticateDevice(db, reg.apiKey);
    assert.ok(auth);
    await send(auth, [{ ...OUTSIDE, ts: new Date(Date.now() - 60_000).toISOString() }]);
    assert.equal((await listAlerts(db, farm)).length, 0, "no fences yet, so nothing to breach");

    const fence = await createGeofence(db, farm, { name: "Late fence", type: "KEEP_IN", boundary: PADDOCK });
    const added = await reconcileAlerts(db, farm);
    assert.equal(added.opened, 1);
    assert.equal((await listAlerts(db, farm, { status: "OPEN" })).length, 1);
    assert.equal((await reconcileAlerts(db, farm)).opened, 0, "a second run opens nothing new");

    await db.$executeRaw`UPDATE "Geofence" SET "isActive" = false WHERE "id" = ${fence.id}::uuid`;
    const off = await reconcileAlerts(db, farm);
    assert.equal(off.resolved, 1);
    assert.equal((await listAlerts(db, farm, { status: "OPEN" })).length, 0);
  });

  it("decommissioning unassigns the animal and disables the key", async () => {
    assert.equal(await decommissionDevice(db, farmA, device.sensorId), true);
    assert.equal(await authenticateDevice(db, key), null);
    const animal = await db.livestock.findFirst({ where: { id: animalA } });
    assert.equal(animal?.sensorId, null);
    assert.equal((await listDevices(db, farmA)).some((d) => d.id === device.sensorId), false);
  });
});
