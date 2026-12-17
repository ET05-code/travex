import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { parseChirpstackEvent } from "../lib/devices/adapters/chirpstack";
import { parseTraccarJson, parseTraccarQuery } from "../lib/devices/adapters/traccar";
import { AdapterError } from "../lib/devices/adapters/types";
import { generateGatewayKey, generateDeviceKey, hashDeviceKey, looksLikeDeviceKey, looksLikeGatewayKey, readGatewayKey } from "../lib/devices/keys";
import { normalizeHardwareId } from "../lib/devices/mac";
import { parseIngestBody } from "../lib/devices/payload";

const NOW = new Date("2026-12-17T10:00:00.000Z");

describe("normalizeHardwareId", () => {
  it("turns any MAC spelling into colon form", () => {
    for (const input of ["a4:c1:38:0f:22:9b", "A4-C1-38-0F-22-9B", "a4c1380f229b", " a4c1.380f.229b "]) {
      assert.equal(normalizeHardwareId(input), "A4:C1:38:0F:22:9B", input);
    }
  });
  it("keeps a DevEUI as 16 upper-case hex digits, however it is written", () => {
    for (const input of ["0102030405060708", "01:02:03:04:05:06:07:08", "01-02-03-04-05-06-07-08"]) {
      assert.equal(normalizeHardwareId(input), "0102030405060708", input);
    }
    assert.equal(normalizeHardwareId("70b3d57ed0012345"), "70B3D57ED0012345".toUpperCase());
  });
  it("accepts IMEIs and serials, upper-cased", () => {
    assert.equal(normalizeHardwareId("356938035643809"), "356938035643809");
    assert.equal(normalizeHardwareId("collar-007"), "COLLAR-007");
  });
  it("rejects empty, too short, too long and unsafe values", () => {
    for (const input of ["", "   ", "ab", "x".repeat(33), "bad id!", "a;drop table", "-leading"]) {
      assert.equal(normalizeHardwareId(input), null, JSON.stringify(input));
    }
  });
  it("is idempotent, so an adapter and the registration form agree", () => {
    for (const input of ["a4c1380f229b", "70b3d57ed0012345", "356938035643809", "collar-007"]) {
      const once = normalizeHardwareId(input)!;
      assert.equal(normalizeHardwareId(once), once, input);
    }
  });
});

describe("gateway keys", () => {
  it("are well formed, distinct from device keys, and hashed like them", () => {
    const g = generateGatewayKey();
    assert.match(g.key, /^tvx_gw_[A-Za-z0-9_-]{32}$/);
    assert.equal(looksLikeGatewayKey(g.key), true);
    assert.equal(looksLikeDeviceKey(g.key), false);
    assert.equal(looksLikeGatewayKey(generateDeviceKey().key), false);
    assert.equal(g.hash, hashDeviceKey(g.key));
    assert.ok(g.key.startsWith(g.prefix) && g.prefix.length === "tvx_gw_".length + 4);
  });
  it("can be read from Bearer, X-Gateway-Key, or (last resort) the query string", () => {
    const k = generateGatewayKey().key;
    assert.equal(readGatewayKey(new Headers({ authorization: `Bearer ${k}` })), k);
    assert.equal(readGatewayKey(new Headers({ "x-gateway-key": k })), k);
    assert.equal(readGatewayKey(new Headers(), new URL(`https://x.test/a?event=up&key=${k}`)), k);
    assert.equal(readGatewayKey(new Headers(), new URL("https://x.test/a?event=up")), null);
    assert.equal(readGatewayKey(new Headers({ authorization: `Basic abc` })), null);
  });
});

describe("Traccar adapter", () => {
  const body = {
    position: {
      id: 1, deviceId: 10, valid: true, fixTime: "2026-12-17T09:59:00.000+00:00",
      latitude: 5.9631, longitude: 10.1498, speed: 10, accuracy: 7.5, attributes: { batteryLevel: 64, battery: 3.9 },
    },
    device: { id: 10, uniqueId: "356938035643809", name: "Cow 1" },
  };

  it("maps a position, converting knots to km/h and reading batteryLevel (not the volts attribute)", () => {
    const out = parseTraccarJson(body);
    assert.equal(out.kind, "fix");
    if (out.kind !== "fix") return;
    assert.equal(out.hardwareId, "356938035643809");
    assert.deepEqual(out.fix, { lat: 5.9631, lng: 10.1498, ts: "2026-12-17T09:59:00.000+00:00", speed: 18.5, acc: 7.5, battery: 64 });
    // and the generic parser accepts it as-is
    const parsed = parseIngestBody(out.fix, NOW);
    assert.equal(parsed.fixes.length, 1);
    assert.equal(parsed.fixes[0]!.fix.speedKmh, 18.5);
  });
  it("ignores invalid GPS and event-only bodies instead of storing garbage", () => {
    assert.equal(parseTraccarJson({ ...body, position: { ...body.position, valid: false } }).kind, "ignored");
    assert.equal(parseTraccarJson({ event: { type: "deviceOnline" }, device: body.device }).kind, "ignored");
  });
  it("rejects bodies it cannot read", () => {
    assert.throws(() => parseTraccarJson("nope"), AdapterError);
    assert.throws(() => parseTraccarJson({ position: body.position }), /uniqueId/);
    assert.throws(() => parseTraccarJson({ device: body.device }), /position forwarding/);
  });
  it("drops an impossible battery value but still keeps the fix", () => {
    const out = parseTraccarJson({ ...body, position: { ...body.position, attributes: { batteryLevel: 4100 } } });
    assert.ok(out.kind === "fix" && !("battery" in out.fix));
  });
  it("understands URL-style forwarding", () => {
    const q = new URLSearchParams("id=356938035643809&lat=5.96&lon=10.15&fixTime=1797501540000&speed=5&accuracy=9&batteryLevel=50");
    const out = parseTraccarQuery(q);
    assert.ok(out.kind === "fix");
    if (out.kind !== "fix") return;
    assert.equal(out.hardwareId, "356938035643809");
    assert.equal(out.fix.speed, 9.3);
    assert.equal(parseIngestBody(out.fix, NOW).fixes.length, 1);
    assert.throws(() => parseTraccarQuery(new URLSearchParams("lat=1&lon=2")), AdapterError);
  });
});

describe("ChirpStack adapter", () => {
  const info = { deviceInfo: { devEui: "70b3d57ed0012345", deviceName: "tag-1" } };
  const time = "2026-12-17T09:58:30.929184085+00:00"; // ChirpStack sends nanoseconds

  it("reads a position from the decoded codec object", () => {
    const out = parseChirpstackEvent("up", { ...info, time, object: { latitude: 5.9, longitude: 10.1, batteryLevel: 71, accuracy: 12 } });
    assert.ok(out.kind === "fix");
    if (out.kind !== "fix") return;
    assert.equal(out.hardwareId, "70b3d57ed0012345");
    assert.deepEqual(out.fix, { lat: 5.9, lng: 10.1, ts: time, acc: 12, battery: 71 });
    const parsed = parseIngestBody(out.fix, NOW);
    assert.equal(parsed.fixes.length, 1, JSON.stringify(parsed.rejected));
    assert.equal(parsed.fixes[0]!.fix.recordedAt.toISOString(), "2026-12-17T09:58:30.929Z");
  });
  it("finds coordinates nested under gps/location and under alias names", () => {
    const nested = parseChirpstackEvent("up", { ...info, time, object: { gps: { lat: 1.5, lon: 2.5 }, batt: 40 } });
    assert.ok(nested.kind === "fix");
    if (nested.kind === "fix") assert.deepEqual([nested.fix.lat, nested.fix.lng, nested.fix.battery], [1.5, 2.5, 40]);
  });
  it("treats an uplink without a position as a sign of life, never using gateway coordinates", () => {
    const out = parseChirpstackEvent("up", {
      ...info, time, object: { temperature: 21 },
      rxInfo: [{ gatewayId: "gw", location: { latitude: 50, longitude: 8 } }],
    });
    assert.deepEqual(out, { kind: "heartbeat", hardwareId: "70b3d57ed0012345", batteryLevel: null });
    assert.deepEqual(parseChirpstackEvent("up", { ...info, time }), { kind: "heartbeat", hardwareId: "70b3d57ed0012345", batteryLevel: null });
  });
  it("handles status and location events", () => {
    assert.deepEqual(parseChirpstackEvent("status", { ...info, batteryLevel: 88.3, margin: 10 }), { kind: "heartbeat", hardwareId: "70b3d57ed0012345", batteryLevel: 88 });
    assert.deepEqual(parseChirpstackEvent("status", { ...info, batteryLevel: 0, batteryLevelUnavailable: true }), { kind: "heartbeat", hardwareId: "70b3d57ed0012345", batteryLevel: null });
    const loc = parseChirpstackEvent("location", { ...info, time, location: { latitude: 37.34, longitude: -8.83, accuracy: 30 } });
    assert.ok(loc.kind === "fix" && loc.fix.acc === 30);
  });
  it("acknowledges event types it does not use and rejects malformed requests", () => {
    for (const ev of ["join", "ack", "txack", "log", "integration"]) assert.equal(parseChirpstackEvent(ev, info).kind, "ignored", ev);
    assert.throws(() => parseChirpstackEvent(null, info), /event/);
    assert.throws(() => parseChirpstackEvent("up", { object: {} }), /devEui/);
    assert.throws(() => parseChirpstackEvent("up", []), AdapterError);
    assert.throws(() => parseChirpstackEvent("location", { ...info }), /location/);
  });
  it("lets the generic parser reject nonsense coordinates (kept out of the database)", () => {
    const out = parseChirpstackEvent("up", { ...info, time, object: { latitude: 0, longitude: 0 } });
    assert.ok(out.kind === "fix");
    if (out.kind === "fix") assert.equal(parseIngestBody(out.fix, NOW).fixes.length, 0);
  });
});
