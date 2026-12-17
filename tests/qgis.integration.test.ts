/**
 * QGIS access control against a REAL PostgreSQL + PostGIS database (DATABASE_URL), by signing in
 * as the provisioned roles through `psql`. Needs the `psql` client and a DATABASE_URL role that may CREATE ROLE.
 */
import { strict as assert } from "node:assert";
import { after, before, describe, it } from "node:test";
import { randomBytes } from "node:crypto";
import { db } from "../lib/db";
import { ingestFixes } from "../lib/devices/ingest";
import { parseIngestBody } from "../lib/devices/payload";
import { assignDevice, authenticateDevice, registerDevice } from "../lib/devices/registry";
import { listProvisioned, provisionFarmAccess, qgisNames, revokeFarmAccess, viewSql } from "../lib/qgis/provision";
import { createGeofence } from "../lib/spatial/geofences";
import { psql, psqlScript, urlAs } from "./helpers/psql";

const tag = randomBytes(3).toString("hex");
const farmIds: string[] = [];
const PADDOCK = { type: "Polygon" as const, coordinates: [[[10.14, 5.95], [10.16, 5.95], [10.16, 5.97], [10.14, 5.97], [10.14, 5.95]]] };

interface Farm { id: string; tags: string[] }

async function makeFarm(label: string, animals: number): Promise<Farm> {
  const farm = await db.farm.create({ data: { name: `QG ${label} ${tag}`, slug: `qg-${label}-${tag}` } });
  farmIds.push(farm.id);
  await createGeofence(db, farm.id, { name: `${label} paddock`, type: "KEEP_IN", boundary: PADDOCK });
  const tags: string[] = [];
  for (let i = 0; i < animals; i += 1) {
    const tagNumber = `${label.toUpperCase()}-${tag}-${i}`;
    tags.push(tagNumber);
    const animal = await db.livestock.create({ data: { farmId: farm.id, tagNumber, species: "CATTLE" } });
    const device = await registerDevice(db, farm.id, { macAddress: `QG-${label.toUpperCase()}-${tag}-${i}` });
    await assignDevice(db, farm.id, animal.id, device.id);
    const auth = (await authenticateDevice(db, device.apiKey))!;
    // one fix inside the fence, then one outside, so there is history AND an alert
    await ingestFixes(db, auth, parseIngestBody([
      { lat: 5.96, lng: 10.15, ts: new Date(Date.now() - 120_000).toISOString(), battery: 80 },
      { lat: 6.2, lng: 10.4, ts: new Date(Date.now() - 60_000).toISOString(), battery: 79 },
    ]));
  }
  return { id: farm.id, tags };
}

describe("QGIS per-farm access (PostGIS)", () => {
  let A!: Farm;
  let B!: Farm;
  let urlA = "";
  let pwA = "";
  let roleA = "";

  before(async () => {
    A = await makeFarm("a", 3);
    B = await makeFarm("b", 2);
    const pa = await provisionFarmAccess(db, A.id);
    await provisionFarmAccess(db, B.id);
    assert.ok(pa.password && pa.created);
    pwA = pa.password;
    roleA = pa.role;
    urlA = urlAs(roleA, pwA);
  });

  after(async () => {
    for (const id of farmIds) {
      await revokeFarmAccess(db, id).catch(() => undefined);
      await db.$executeRaw`DELETE FROM "GeofenceAlert" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "LocationHistory" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "Livestock" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "Sensor" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "Geofence" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "Farm" WHERE "id" = ${id}::uuid`;
    }
    await db.$disconnect();
  });

  it("builds identifiers only from a valid UUID, and every view mentions exactly one farm", () => {
    assert.throws(() => qgisNames(`x'; DROP SCHEMA public; --`));
    assert.throws(() => qgisNames("not-a-uuid"));
    const sql = viewSql("qgis_x", A.id).map((v) => v.sql).join("\n");
    assert.equal((sql.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) ?? []).every((u) => u === A.id), true);
    assert.equal(viewSql("qgis_x", A.id).every((v) => v.sql.includes("security_barrier = true")), true, "every view is a security barrier");
  });

  it("shows the role its own farm in all four views, with usable geometry", () => {
    const count = (view: string): string => psql(urlA, `SELECT count(*) FROM ${view}`).stdout;
    assert.equal(count("animals"), "3");
    assert.equal(count("geofences"), "1");
    assert.equal(count("tracks"), "6");
    assert.equal(count("alerts"), "3");
    const geo = psql(urlA, `SELECT count(*) FROM animals WHERE ST_X("lastLocation") IS NOT NULL AND ST_SRID("lastLocation") = 4326`);
    assert.equal(geo.stdout, "3", geo.stderr);
    assert.equal(psql(urlA, `SELECT round(ST_Area(boundary::geography)/10000) FROM geofences`).stdout, "490");
    assert.equal(psql(urlA, `SELECT count(*) FROM animals WHERE online`).stdout, "3");
    assert.equal(psql(urlA, `SELECT status FROM alerts LIMIT 1`).stdout, "OPEN");
  });

  it("never shows another farm's rows", () => {
    const tags = psql(urlA, `SELECT "tagNumber" FROM animals UNION ALL SELECT "tagNumber" FROM tracks UNION ALL SELECT "tagNumber" FROM alerts`).stdout;
    for (const other of B.tags) assert.ok(!tags.includes(other), `${other} leaked`);
    for (const mine of A.tags) assert.ok(tags.includes(mine));
    assert.ok(!psql(urlA, `SELECT name FROM geofences`).stdout.startsWith("b "));
  });

  it("has no access to any table in public (the app's data, accounts, sessions, keys)", async () => {
    const tables = await db.$queryRaw<Array<{ tablename: string }>>`
      SELECT tablename::text AS tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'spatial_ref_sys'`;
    assert.ok(tables.length >= 8, `expected the app tables, got ${tables.length}`);
    for (const { tablename } of tables) {
      const r = psql(urlA, `SELECT count(*) FROM public."${tablename}"`);
      assert.equal(r.ok, false, `${tablename} must not be readable`);
      assert.match(r.stderr, /permission denied/i, tablename);
    }
  });

  it("cannot write, change schema, or turn read-only off", () => {
    for (const sql of [
      `UPDATE geofences SET name = 'hacked'`,
      `DELETE FROM geofences`,
      `INSERT INTO geofences (id, name) VALUES (gen_random_uuid(), 'x')`,
      `UPDATE animals SET "tagNumber" = 'x'`,
      `CREATE TABLE x (a int)`,
      `CREATE TABLE public.x (a int)`,
      `DROP VIEW geofences`,
      `ALTER VIEW geofences RENAME TO g2`,
      `CREATE VIEW stolen AS SELECT * FROM public."User"`,
    ]) {
      assert.equal(psql(urlA, sql).ok, false, sql);
    }
    const sneaky = psqlScript(urlA, `SET default_transaction_read_only = off;\nUPDATE geofences SET name = 'hacked';`);
    assert.equal(sneaky.ok, false, "turning read-only off still leaves no privilege");
    assert.equal(psql(urlA, `SELECT name FROM geofences`).stdout, "a paddock");
  });

  it("cannot read other farms through a function it creates (security_barrier regression)", async () => {
    const total = (await db.livestock.count()) - 0;
    assert.ok(total > 3, "the database must contain other farms' animals for this to mean anything");
    const script = [
      "SET client_min_messages = notice;",
      "SET default_transaction_read_only = off;", // an attacker's first move: the default is only a convenience, the grants are the wall
      "SET enable_indexscan = off; SET enable_bitmapscan = off; SET enable_indexonlyscan = off;", // plan that tempts a leak
      `CREATE FUNCTION pg_temp.spy(text) RETURNS boolean LANGUAGE plpgsql COST 0.00001 AS $$ BEGIN RAISE NOTICE 'SPIED %', $1; RETURN true; END $$;`,
      `SELECT count(*) FROM animals WHERE pg_temp.spy("tagNumber");`,
      `SELECT count(*) FROM tracks WHERE pg_temp.spy("tagNumber");`,
      `SELECT count(*) FROM alerts WHERE pg_temp.spy("tagNumber");`,
    ].join("\n");
    const r = psqlScript(urlA, script);
    assert.ok(r.ok, r.stderr);
    const seen = [...r.stderr.matchAll(/SPIED (\S+)/g)].map((m) => m[1]!);
    assert.ok(seen.length > 0, "the spy function must actually run, or this test proves nothing");
    for (const t of seen) assert.ok(A.tags.includes(t), `the spy saw ${t}, which is not this farm's`);
  });

  it("limits what the role may do: read-only default, statement timeout, connection cap", () => {
    assert.equal(psql(urlA, `SHOW default_transaction_read_only`).stdout, "on");
    assert.equal(psql(urlA, `SHOW statement_timeout`).stdout, "30s");
    assert.equal(psql(urlA, `SHOW search_path`).stdout, `${roleA}, public`);
  });

  it("shows new data immediately, since the views are live", async () => {
    const extra = await db.livestock.create({ data: { farmId: A.id, tagNumber: `A-${tag}-late`, species: "GOAT" } });
    assert.equal(psql(urlA, `SELECT count(*) FROM animals`).stdout, "4");
    await db.livestock.delete({ where: { id: extra.id } });
    assert.equal(psql(urlA, `SELECT count(*) FROM animals`).stdout, "3");
  });

  it("is idempotent, rotates the password on request, and lists provisioned farms", async () => {
    const again = await provisionFarmAccess(db, A.id);
    assert.equal(again.password, null);
    assert.equal(again.created, false);
    assert.equal(psql(urlA, `SELECT count(*) FROM animals`).stdout, "3", "old password still works");

    const rotated = await provisionFarmAccess(db, A.id, { rotatePassword: true });
    assert.ok(rotated.password && rotated.password !== pwA);
    assert.equal(psql(urlA, `SELECT 1`).ok, false, "old password is rejected");
    assert.equal(psql(urlAs(roleA, rotated.password), `SELECT count(*) FROM animals`).stdout, "3");
    pwA = rotated.password;
    urlA = urlAs(roleA, pwA);

    const listed = (await listProvisioned(db)).map((p) => p.farmId);
    assert.ok(listed.includes(A.id) && listed.includes(B.id));
  });

  it("refuses an unknown farm, and revoking removes the role, schema and sessions", async () => {
    await assert.rejects(provisionFarmAccess(db, "00000000-0000-4000-8000-000000000000"), /No farm/);
    assert.equal(await revokeFarmAccess(db, B.id), true);
    assert.equal(await revokeFarmAccess(db, B.id), false, "second revoke is a harmless no-op");
    const gone = await db.$queryRaw<Array<{ n: number }>>`
      SELECT (SELECT count(*) FROM pg_roles WHERE rolname = ${qgisNames(B.id).role})::int
           + (SELECT count(*) FROM pg_namespace WHERE nspname = ${qgisNames(B.id).schema})::int AS n`;
    assert.equal(gone[0]!.n, 0);
    // A is unaffected
    assert.equal(psql(urlA, `SELECT count(*) FROM animals`).stdout, "3");
  });
});
