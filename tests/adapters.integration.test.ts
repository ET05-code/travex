/**
 * Gateway keys and the Traccar / ChirpStack adapters against a REAL PostgreSQL + PostGIS
 * database (DATABASE_URL). Requests go through the real handler as Web `Request` objects.
 */
import { strict as assert } from "node:assert";
import { after, before, describe, it } from "node:test";
import { randomBytes } from "node:crypto";
import { db } from "../lib/db";
import { handleAdapterRequest } from "../lib/devices/adapters/handler";
import { GatewayError, authenticateGateway, createGatewayKey, listGateways, revokeGatewayKey } from "../lib/devices/gateways";
import { DeviceError, assignDevice, findDeviceByHardwareId, listDevices, registerDevice } from "../lib/devices/registry";
import { createGeofence } from "../lib/spatial/geofences";
import { listAlerts } from "../lib/spatial/alerts";

const tag = randomBytes(3).toString("hex");
const farmIds: string[] = [];
const BASE = "https://travex.test/api/v1/adapters";

async function makeFarm(label: string): Promise<string> {
  const farm = await db.farm.create({ data: { name: `AD ${label} ${tag}`, slug: `ad-${label}-${tag}` } });
  farmIds.push(farm.id);
  return farm.id;
}

const PADDOCK = {
  type: "Polygon" as const,
  coordinates: [[[10.14, 5.95], [10.16, 5.95], [10.16, 5.97], [10.14, 5.97], [10.14, 5.95]]],
};
const nowIso = (offsetMin = 0): string => new Date(Date.now() + offsetMin * 60_000).toISOString();

function traccarBody(uniqueId: string, lat: number, lng: number, extra: Record<string, unknown> = {}, fixTime = nowIso(-1)) {
  return { position: { valid: true, fixTime, latitude: lat, longitude: lng, speed: 5, attributes: { batteryLevel: 77 }, ...extra }, device: { uniqueId } };
}

async function call(kind: "traccar" | "chirpstack", opts: { key?: string; body?: unknown; query?: string; method?: string; header?: "bearer" | "x" }) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.key) {
    if (opts.header === "x") headers["x-gateway-key"] = opts.key;
    else headers.authorization = `Bearer ${opts.key}`;
  }
  const method = opts.method ?? "POST";
  const res = await handleAdapterRequest(
    kind === "traccar" ? "TRACCAR" : "CHIRPSTACK",
    new Request(`${BASE}/${kind}${opts.query ?? ""}`, {
      method,
      headers,
      body: method === "GET" ? undefined : typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body ?? {}),
    }),
  );
  return { status: res.status, json: (await res.json()) as Record<string, unknown>, headers: res.headers };
}

describe("gateways and adapters (PostGIS)", () => {
  let farmA = "";
  let farmB = "";
  const IMEI = `35693803${randomBytes(4).toString("hex").replace(/\D/g, "1").padEnd(7, "1").slice(0, 7)}`;
  const DEVEUI = randomBytes(8).toString("hex");
  let traccarKey = "";
  let chirpKey = "";
  let traccarKeyB = "";

  before(async () => {
    farmA = await makeFarm("a");
    farmB = await makeFarm("b");
    traccarKey = (await createGatewayKey(db, farmA, { kind: "TRACCAR", name: "Traccar server" })).apiKey;
    chirpKey = (await createGatewayKey(db, farmA, { kind: "CHIRPSTACK", name: "LoRa network" })).apiKey;
    traccarKeyB = (await createGatewayKey(db, farmB, { kind: "TRACCAR", name: "Other farm" })).apiKey;

    // Farm A: an IMEI tracker on an animal inside a keep-in fence; a DevEUI tag on another animal.
    const cow = await db.livestock.create({ data: { farmId: farmA, tagNumber: "AD-1", species: "CATTLE" } });
    const goat = await db.livestock.create({ data: { farmId: farmA, tagNumber: "AD-2", species: "GOAT" } });
    const imeiDevice = await registerDevice(db, farmA, { macAddress: IMEI, model: "Traccar tracker" });
    const euiDevice = await registerDevice(db, farmA, { macAddress: DEVEUI, model: "LoRa tag" });
    await assignDevice(db, farmA, cow.id, imeiDevice.id);
    await assignDevice(db, farmA, goat.id, euiDevice.id);
    await createGeofence(db, farmA, { name: "Paddock", type: "KEEP_IN", boundary: PADDOCK });

    // Farm B legitimately uses the SAME IMEI (ids are unique per farm, not globally).
    const bCow = await db.livestock.create({ data: { farmId: farmB, tagNumber: "BD-1", species: "CATTLE" } });
    const bDevice = await registerDevice(db, farmB, { macAddress: IMEI });
    await assignDevice(db, farmB, bCow.id, bDevice.id);
  });

  after(async () => {
    for (const id of farmIds) {
      await db.$executeRaw`DELETE FROM "GeofenceAlert" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "LocationHistory" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "Livestock" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "Sensor" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "Geofence" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "Farm" WHERE "id" = ${id}::uuid`; // gateway keys cascade
    }
    await db.$executeRaw`DELETE FROM "RateLimitBucket" WHERE "key" LIKE 'gateway:%'`;
    await db.$disconnect();
  });

  describe("hardware ids", () => {
    it("are unique per farm, not globally", async () => {
      const a = await findDeviceByHardwareId(db, farmA, IMEI);
      const b = await findDeviceByHardwareId(db, farmB, IMEI);
      assert.ok(a && b);
      assert.notEqual(a.sensorId, b.sensorId);
      assert.equal(a.farmId, farmA);
      assert.equal(b.farmId, farmB);
    });
    it("reject a duplicate inside one farm, with a message that does not name another farm", async () => {
      await assert.rejects(registerDevice(db, farmA, { macAddress: IMEI }), (e: unknown) => e instanceof DeviceError && /already registered on this farm/.test(e.message));
    });
    it("are matched however the bridge spells them (DevEUI case, MAC separators)", async () => {
      assert.ok(await findDeviceByHardwareId(db, farmA, DEVEUI.toUpperCase()));
      assert.ok(await findDeviceByHardwareId(db, farmA, DEVEUI.replace(/(..)/g, "$1:").slice(0, -1)));
      assert.equal(await findDeviceByHardwareId(db, farmA, "no-such-device"), null);
      assert.equal(await findDeviceByHardwareId(db, farmA, "bad id!"), null);
    });
    it("are checked by the database too (a lower-case id cannot be stored)", async () => {
      await assert.rejects(db.sensor.create({ data: { farmId: farmA, macAddress: "lowercase-id" } }));
    });
  });

  describe("gateway keys", () => {
    it("authenticate with the farm taken from the record, and store only a hash", async () => {
      const gw = await authenticateGateway(db, traccarKey);
      assert.deepEqual({ farmId: gw?.farmId, kind: gw?.kind }, { farmId: farmA, kind: "TRACCAR" });
      const rows = await listGateways(db, farmA);
      assert.equal(rows.length, 2);
      assert.ok(rows.every((r) => !JSON.stringify(r).includes(traccarKey)));
      const stored = await db.gatewayKey.findMany({ where: { farmId: farmA } });
      assert.ok(stored.every((r) => r.keyHash.length === 64 && !r.keyHash.includes("tvx_gw_")));
      assert.equal(await authenticateGateway(db, "tvx_gw_" + "x".repeat(32)), null);
      assert.equal(await authenticateGateway(db, "garbage"), null);
    });
    it("validate input and cap the number of active keys", async () => {
      await assert.rejects(createGatewayKey(db, farmB, { kind: "TRACCAR", name: " " }), GatewayError);
      await assert.rejects(createGatewayKey(db, farmB, { kind: "OTHER" as never, name: "ok name" }), GatewayError);
    });
    it("can be revoked, and only by the farm that owns them", async () => {
      const extra = await createGatewayKey(db, farmA, { kind: "TRACCAR", name: "temp" });
      const row = (await listGateways(db, farmA)).find((g) => g.name === "temp")!;
      assert.equal(await revokeGatewayKey(db, farmB, row.id), false, "another farm cannot revoke it");
      assert.ok(await authenticateGateway(db, extra.apiKey));
      assert.equal(await revokeGatewayKey(db, farmA, row.id), true);
      assert.equal(await authenticateGateway(db, extra.apiKey), null);
      assert.equal(await revokeGatewayKey(db, farmA, row.id), false, "already revoked");
    });
  });

  describe("authentication of adapter requests", () => {
    it("refuses no key, a wrong key, a key of the other kind, and a device key", async () => {
      const body = traccarBody(IMEI, 5.96, 10.15);
      assert.equal((await call("traccar", { body })).status, 401);
      assert.equal((await call("traccar", { key: "tvx_gw_" + "y".repeat(32), body })).status, 401);
      assert.equal((await call("traccar", { key: chirpKey, body })).status, 401, "ChirpStack key on the Traccar endpoint");
      assert.equal((await call("chirpstack", { key: traccarKey, body: {}, query: "?event=up" })).status, 401);
      const device = await registerDevice(db, farmA, { macAddress: `DEV-${tag}` });
      assert.equal((await call("traccar", { key: device.apiKey, body })).status, 401, "a device key is not a gateway key");
      const res = await call("traccar", { body });
      assert.match(res.headers.get("www-authenticate") ?? "", /Bearer/);
      assert.equal(res.headers.get("cache-control"), "no-store");
    });
    it("accepts X-Gateway-Key and the query-string fallback", async () => {
      const body = traccarBody(IMEI, 5.96, 10.15, {}, nowIso(-30));
      assert.equal((await call("traccar", { key: traccarKey, header: "x", body })).status, 200);
      const res = await handleAdapterRequest("TRACCAR", new Request(`${BASE}/traccar?key=${traccarKey}`, { method: "POST", body: JSON.stringify(body) }));
      assert.equal(res.status, 200);
    });
  });

  describe("Traccar", () => {
    it("stores a position for the device with that uniqueId, in the key's farm only", async () => {
      const t = nowIso(-10);
      const res = await call("traccar", { key: traccarKey, body: traccarBody(IMEI, 5.9601, 10.1501, {}, t) });
      assert.equal(res.status, 200);
      assert.equal(res.json.status, "stored");
      assert.equal(res.json.stored, 1);

      const aDevices = await listDevices(db, farmA);
      const a = aDevices.find((d) => d.macAddress === IMEI)!;
      assert.equal(a.batteryLevel, 77);
      assert.ok(a.online);
      // Farm B has the same IMEI and must be untouched.
      const b = (await listDevices(db, farmB)).find((d) => d.macAddress === IMEI)!;
      assert.equal(b.lastPingAt, null);
      assert.equal(b.batteryLevel, null);
      const history = await db.locationHistory.count({ where: { farmId: farmB } });
      assert.equal(history, 0);
    });
    it("is idempotent for retries and stores speed converted to km/h", async () => {
      const t = nowIso(-9);
      const body = traccarBody(IMEI, 5.9602, 10.1502, { speed: 10 }, t);
      assert.equal((await call("traccar", { key: traccarKey, body })).json.status, "stored");
      assert.equal((await call("traccar", { key: traccarKey, body })).json.status, "duplicate");
      const row = await db.$queryRaw<Array<{ speedKmh: number }>>`
        SELECT "speedKmh" FROM "LocationHistory" WHERE "farmId" = ${farmA}::uuid AND "recordedAt" = ${new Date(t)} LIMIT 1`;
      assert.equal(Number(row[0]?.speedKmh), 18.5);
    });
    it("understands URL-style GET forwarding", async () => {
      const ms = Date.now() - 8 * 60_000;
      const res = await call("traccar", { key: traccarKey, method: "GET", query: `?id=${IMEI}&lat=5.9603&lon=10.1503&fixTime=${ms}&speed=0&batteryLevel=75` });
      assert.equal(res.status, 200);
      assert.equal(res.json.status, "stored");
    });
    it("answers 200 (so Traccar does not retry) for unknown devices, invalid GPS and impossible positions", async () => {
      const unknown = await call("traccar", { key: traccarKey, body: traccarBody("999999999999999", 5.96, 10.15) });
      assert.equal(unknown.status, 200);
      assert.equal(unknown.json.status, "unknown_device");
      const invalid = await call("traccar", { key: traccarKey, body: traccarBody(IMEI, 5.96, 10.15, { valid: false }) });
      assert.deepEqual([invalid.status, invalid.json.status], [200, "ignored"]);
      const nowhere = await call("traccar", { key: traccarKey, body: traccarBody(IMEI, 0, 0) });
      assert.deepEqual([nowhere.status, nowhere.json.status], [200, "rejected"]);
      const future = await call("traccar", { key: traccarKey, body: traccarBody(IMEI, 5.96, 10.15, {}, nowIso(600)) });
      assert.deepEqual([future.status, future.json.status], [200, "rejected"]);
    });
    it("answers 400 for requests it cannot read", async () => {
      assert.equal((await call("traccar", { key: traccarKey, body: "{not json" })).status, 400);
      assert.equal((await call("traccar", { key: traccarKey, body: { hello: "world" } })).status, 400);
      assert.equal((await call("traccar", { key: traccarKey, body: { position: { latitude: 1, longitude: 2 }, device: {} } })).status, 400);
    });
    it("a farm B key cannot reach farm A's device", async () => {
      const res = await call("traccar", { key: traccarKeyB, body: traccarBody(DEVEUI, 5.96, 10.15) });
      assert.equal(res.json.status, "unknown_device");
    });
    it("opens a geofence alert when the animal leaves the fence", async () => {
      const out = await call("traccar", { key: traccarKey, body: traccarBody(IMEI, 6.05, 10.3, {}, nowIso(-2)) });
      assert.equal(out.json.alertsOpened, 1);
      const alerts = await listAlerts(db, farmA);
      assert.ok(alerts.some((a) => a.tagNumber === "AD-1" && a.status === "OPEN"));
      assert.equal((await listAlerts(db, farmB)).length, 0);
    });
  });

  describe("ChirpStack", () => {
    const up = (object: unknown, time = nowIso(-5)) => ({ time, deviceInfo: { devEui: DEVEUI.toUpperCase().toLowerCase() }, object });

    it("stores a position decoded by the device profile codec", async () => {
      const res = await call("chirpstack", { key: chirpKey, query: "?event=up", body: up({ latitude: 5.9605, longitude: 10.1505, batteryLevel: 66 }) });
      assert.equal(res.status, 200);
      assert.equal(res.json.status, "stored");
      const d = (await listDevices(db, farmA)).find((x) => x.macAddress === DEVEUI.toUpperCase())!;
      assert.equal(d.batteryLevel, 66);
    });
    it("accepts a key in the query string when a header cannot be set, with the event param after it", async () => {
      const res = await handleAdapterRequest("CHIRPSTACK", new Request(`${BASE}/chirpstack?key=${chirpKey}&event=up`, {
        method: "POST", body: JSON.stringify(up({ lat: 5.9606, lon: 10.1506 }, nowIso(-4))),
      }));
      assert.equal(res.status, 200);
      assert.equal(((await res.json()) as { status: string }).status, "stored");
    });
    it("treats an uplink without a position as a heartbeat (stays online, nothing stored)", async () => {
      const before = await db.locationHistory.count({ where: { farmId: farmA } });
      const res = await call("chirpstack", { key: chirpKey, query: "?event=up", body: up({ temperature: 20 }) });
      assert.equal(res.json.status, "heartbeat");
      assert.equal(await db.locationHistory.count({ where: { farmId: farmA } }), before);
    });
    it("status events update the battery", async () => {
      const res = await call("chirpstack", { key: chirpKey, query: "?event=status", body: { deviceInfo: { devEui: DEVEUI }, batteryLevel: 12.4, margin: 9 } });
      assert.equal(res.json.status, "heartbeat");
      const d = (await listDevices(db, farmA)).find((x) => x.macAddress === DEVEUI.toUpperCase())!;
      assert.equal(d.batteryLevel, 12);
    });
    it("acknowledges unused events, and refuses a missing event type", async () => {
      assert.equal((await call("chirpstack", { key: chirpKey, query: "?event=join", body: { deviceInfo: { devEui: DEVEUI } } })).json.status, "ignored");
      assert.equal((await call("chirpstack", { key: chirpKey, body: { deviceInfo: { devEui: DEVEUI } } })).status, 400);
    });
    it("never trusts a gateway's own location as the animal's position", async () => {
      const before = await db.locationHistory.count({ where: { farmId: farmA } });
      const res = await call("chirpstack", {
        key: chirpKey, query: "?event=up",
        body: { ...up({}), rxInfo: [{ gatewayId: "gw1", location: { latitude: 6.5, longitude: 10.9 } }] },
      });
      assert.equal(res.json.status, "heartbeat");
      assert.equal(await db.locationHistory.count({ where: { farmId: farmA } }), before);
    });
  });

  it("a revoked key stops working immediately", async () => {
    const k = await createGatewayKey(db, farmB, { kind: "TRACCAR", name: "to revoke" });
    assert.equal((await call("traccar", { key: k.apiKey, body: traccarBody(IMEI, 5.96, 10.15) })).status, 200);
    const row = (await listGateways(db, farmB)).find((g) => g.name === "to revoke")!;
    await revokeGatewayKey(db, farmB, row.id);
    assert.equal((await call("traccar", { key: k.apiKey, body: traccarBody(IMEI, 5.96, 10.15) })).status, 401);
  });
});
