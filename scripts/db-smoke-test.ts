/**
 * End-to-end check of the Travex data layer against your real database:
 * tenant isolation, the 1-to-1 sensor rule, CHECK constraints, ingestion and
 * breach detection. It creates two throwaway farms and deletes them again.
 *
 *   npx tsx scripts/db-smoke-test.ts
 */
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { seedDemoData } from "@/lib/demo/sample-herd";
import {
  createGeofence,
  deleteGeofence,
  findBreaches,
  listGeofences,
  updateGeofence,
} from "@/lib/spatial/geofences";
import {
  getFarmKpis,
  getLivePositions,
  getTrack,
  recordLocation,
} from "@/lib/spatial/locations";

let failures = 0;

function check(label: string, ok: boolean, detail = ""): void {
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${!ok && detail ? `  -> ${detail}` : ""}`);
}

async function rejects(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message.replace(/\s+/g, " ").slice(0, 160) : String(error);
  }
}

const SQUARE = {
  type: "Polygon",
  coordinates: [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]],
} as const;
const BOW_TIE = {
  type: "Polygon",
  coordinates: [[[0, 0], [1, 1], [1, 0], [0, 1], [0, 0]]],
} as const;

async function main(): Promise<void> {
  const { farmId: demoFarmId, created } = await seedDemoData(db);
  console.log(`Demo farm ${created ? "seeded" : "already present"}: ${demoFarmId}\n`);

  // ── Demo data reads ────────────────────────────────────────────────
  const kpis = await getFarmKpis(db, demoFarmId);
  check("KPIs: 6 animals", kpis.totalLivestock === 6, JSON.stringify(kpis));
  check("KPIs: 1 low-battery unit", kpis.lowBatteryUnits === 1, JSON.stringify(kpis));
  check("KPIs: 1 geofence breach", kpis.geofenceBreaches === 1, JSON.stringify(kpis));
  const live = await getLivePositions(db, demoFarmId);
  check("Live positions: 6 located animals", live.length === 6, `${live.length}`);
  const inView = await getLivePositions(db, demoFarmId, {
    bbox: { minLng: 10.14, minLat: 5.95, maxLng: 10.16, maxLat: 5.97 },
  });
  check("Viewport query returns only animals inside the box", inView.length === 5, `${inView.length}`);
  const track = await getTrack(db, demoFarmId, live[0]!.livestockId, {
    from: new Date(Date.now() - 3600_000),
    to: new Date(Date.now() + 60_000),
  });
  check("Track has 4 fixes, newest first", track.length === 4 && track[0]!.recordedAt > track[3]!.recordedAt);

  // ── Throwaway second tenant ────────────────────────────────────────
  const stamp = randomBytes(3).toString("hex");
  const farmB = await db.farm.create({ data: { name: "Smoke B", slug: `smoke-b-${stamp}` } });

  try {
    const sensorB = await db.sensor.create({
      data: { farmId: farmB.id, macAddress: `AA:BB:CC:${stamp.slice(0, 2)}:${stamp.slice(2, 4)}:${stamp.slice(4, 6)}`.toUpperCase() },
    });
    const animalB = await db.livestock.create({
      data: { farmId: farmB.id, tagNumber: "B-1", species: "GOAT", sensorId: sensorB.id },
    });
    const fenceB = await createGeofence(db, farmB.id, { name: "B square", boundary: SQUARE });

    // Isolation through the data layer.
    const demoSensor = live[0]!.sensorId;
    const stolen = await recordLocation(db, farmB.id, {
      sensorId: demoSensor, recordedAt: new Date(), lng: 0.5, lat: 0.5,
    });
    check("Farm B cannot write a fix for farm A's sensor", stolen.status === "unassigned", stolen.status);
    check("Farm A cannot see farm B's fences", (await listGeofences(db, demoFarmId)).every((g) => g.id !== fenceB.id));
    check("Farm A cannot update farm B's fence", (await updateGeofence(db, demoFarmId, fenceB.id, { name: "hijack" })) === null);
    check("Farm A cannot delete farm B's fence", (await deleteGeofence(db, demoFarmId, fenceB.id)) === false);
    check("Farm A cannot read farm B's track",
      (await getTrack(db, demoFarmId, animalB.id, { from: new Date(0), to: new Date() })).length === 0);

    // Isolation enforced by the database itself (composite foreign keys).
    const crossFarm = await rejects(() =>
      db.livestock.create({ data: { farmId: demoFarmId, tagNumber: "X-1", species: "GOAT", sensorId: sensorB.id } }));
    check("DB rejects an animal using another farm's sensor", crossFarm !== null, "no error");

    // 1-to-1 sensor/animal.
    const doubleUse = await rejects(() =>
      db.livestock.create({ data: { farmId: farmB.id, tagNumber: "B-2", species: "GOAT", sensorId: sensorB.id } }));
    check("DB rejects a second animal on the same sensor", doubleUse !== null, "no error");

    // CHECK constraints.
    check("DB rejects a malformed MAC address",
      (await rejects(() => db.sensor.create({ data: { farmId: farmB.id, macAddress: "not-a-mac" } }))) !== null);
    check("DB rejects battery above 100",
      (await rejects(() => db.sensor.update({ where: { id: sensorB.id }, data: { batteryLevel: 101 } }))) !== null);
    const bowTie = await rejects(() => createGeofence(db, farmB.id, { name: "bow", boundary: BOW_TIE }));
    check("Self-intersecting polygon is rejected with a friendly error", bowTie?.includes("not a valid polygon") === true, `${bowTie}`);
    const badLng = await rejects(() => recordLocation(db, farmB.id, { sensorId: sensorB.id, recordedAt: new Date(), lng: 200, lat: 0 }));
    check("Out-of-range longitude is rejected before SQL", badLng?.includes("Coordinates") === true, `${badLng}`);

    // Ingestion + breach detection.
    const t0 = new Date(Date.now() - 60_000);
    const inside = await recordLocation(db, farmB.id, { sensorId: sensorB.id, recordedAt: t0, lng: 0.5, lat: 0.5, batteryLevel: 80 });
    check("Fix inside a KEEP_IN fence: inserted, no breach", inside.status === "inserted" && inside.breaches.length === 0, JSON.stringify(inside));
    const again = await recordLocation(db, farmB.id, { sensorId: sensorB.id, recordedAt: t0, lng: 0.5, lat: 0.5 });
    check("Same fix again is a duplicate, not a second row", again.status === "duplicate", again.status);
    const outside = await recordLocation(db, farmB.id, { sensorId: sensorB.id, recordedAt: new Date(), lng: 2, lat: 2, batteryLevel: 10 });
    check("Fix outside a KEEP_IN fence reports the breach",
      outside.status === "inserted" && outside.breaches.length === 1 && outside.breaches[0]!.id === fenceB.id, JSON.stringify(outside));
    const after = await getFarmKpis(db, farmB.id);
    check("Sensor latest-state follows the newest fix (low battery, 1 breach)",
      after.lowBatteryUnits === 1 && after.geofenceBreaches === 1, JSON.stringify(after));
    check("findBreaches agrees with the fence rule",
      (await findBreaches(db, farmB.id, { lng: 0.5, lat: 0.5 })).length === 0);
    const older = await recordLocation(db, farmB.id, { sensorId: sensorB.id, recordedAt: new Date(Date.now() - 3600_000), lng: 0.2, lat: 0.2 });
    const latest = await getLivePositions(db, farmB.id);
    check("An older late-arriving fix is stored but does not move the sensor",
      older.status === "inserted" && latest[0]?.lng === 2, JSON.stringify(latest[0]));
  } finally {
    await db.locationHistory.deleteMany({ where: { farmId: farmB.id } });
    await db.livestock.deleteMany({ where: { farmId: farmB.id } });
    await db.sensor.deleteMany({ where: { farmId: farmB.id } });
    await db.$executeRaw`DELETE FROM "Geofence" WHERE "farmId" = ${farmB.id}::uuid`;
    await db.farm.delete({ where: { id: farmB.id } });
  }

  console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
  process.exitCode = failures === 0 ? 0 : 1;
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
