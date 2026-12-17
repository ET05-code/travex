/** The practice dataset generator, on a deliberately tiny tier in its own farm-number range. */
import { strict as assert } from "node:assert";
import { after, before, describe, it } from "node:test";
import { verifyPassword } from "../lib/auth/password";
import { db } from "../lib/db";
import { authenticateDevice } from "../lib/devices/registry";
import { PRACTICE_PASSWORD, assertLocalDatabase, assertSpec, createDataset, practiceEmail, practiceKey, practiceTag, purgeDataset } from "../lib/load/dataset";

const FIRST = 970;
const range = { from: FIRST, to: FIRST + 1 };

describe("practice dataset", () => {
  before(async () => { await purgeDataset(db, range); });
  after(async () => { await purgeDataset(db, range); await db.$disconnect(); });

  it("refuses non-local databases and production", () => {
    assert.throws(() => assertLocalDatabase("postgresql://u:p@db.example.com:5432/x"), /predictable/);
    assert.throws(() => assertLocalDatabase(undefined), /unknown host/);
    assert.throws(() => assertLocalDatabase("postgresql://u:p@localhost/x", "production"), /production/);
    assertLocalDatabase("postgresql://u:p@localhost:5433/x");
    assertLocalDatabase("postgresql://u:p@127.0.0.1:5433/x");
  });

  it("rejects sizes that would be absurd", () => {
    for (const bad of [{ farms: 0 }, { animalsPerFarm: 100_000 }, { days: 0 }, { intervalMinutes: 0 }, { firstFarm: 999, farms: 5 }]) {
      assert.throws(() => assertSpec({ farms: 1, animalsPerFarm: 5, days: 1, intervalMinutes: 15, fencesPerFarm: 2, ...bad }), /out of range/);
    }
  });

  it("builds farms, animals, fences, history and working device keys, and removes them again", async () => {
    const report = await createDataset(db, { farms: 2, animalsPerFarm: 12, days: 1, intervalMinutes: 30, fencesPerFarm: 3, firstFarm: FIRST });
    assert.deepEqual({ farms: report.farms, animals: report.animals, fixes: report.fixes, fences: report.fences }, { farms: 2, animals: 24, fixes: 24 * 48, fences: 6 });

    for (const f of [FIRST, FIRST + 1]) {
      const farm = await db.farm.findUniqueOrThrow({ where: { slug: `practice-${f}` } });
      const owner = await db.user.findUniqueOrThrow({ where: { email: practiceEmail(f) } });
      assert.equal(owner.farmId, farm.id);
      assert.equal(await verifyPassword(PRACTICE_PASSWORD, owner.passwordHash), true);
      assert.equal(await db.livestock.count({ where: { farmId: farm.id } }), 12);
      assert.equal(await db.geofence.count({ where: { farmId: farm.id } }), 3);
      assert.equal(await db.locationHistory.count({ where: { farmId: farm.id } }), 12 * 48);
      const device = await authenticateDevice(db, practiceKey(f, 5));
      assert.equal(device?.farmId, farm.id, "a generated device key authenticates, to its own farm");
      const animal = await db.livestock.findFirstOrThrow({ where: { farmId: farm.id, sensorId: device!.sensorId } });
      assert.equal(animal.tagNumber, practiceTag(f, 5));
    }
    const [{ n }] = await db.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM "Sensor" s JOIN "Farm" f ON f.id = s."farmId" WHERE f.slug LIKE ${"practice-97%"} AND s."lastLocation" IS NOT NULL AND s."lastPingAt" IS NOT NULL`;
    assert.equal(n, 24, "every device has a latest position for the map");

    await assert.rejects(createDataset(db, { farms: 1, animalsPerFarm: 1, days: 1, intervalMinutes: 15, fencesPerFarm: 1, firstFarm: FIRST }), /already exists/);
    assert.equal(await purgeDataset(db, range), 2);
    assert.equal(await db.farm.count({ where: { slug: { in: [`practice-${FIRST}`, `practice-${FIRST + 1}`] } } }), 0);
  });
});
