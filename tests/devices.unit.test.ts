import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { generateDeviceKey, hashDeviceKey, looksLikeDeviceKey, readDeviceKey } from "../lib/devices/keys";
import { normalizeMac } from "../lib/devices/mac";
import { MAX_FIXES_PER_REQUEST, PayloadError, parseIngestBody } from "../lib/devices/payload";
import { OFFLINE_AFTER_MINUTES, formatAgo, isOnline } from "../lib/devices/status";
import { DEVICE_LIMIT } from "../lib/devices/throttle";
import { MemoryBuckets } from "../lib/ratelimit/memory";
import { classifyAnimal } from "../lib/map/types";

const NOW = new Date("2026-12-16T12:00:00.000Z");

describe("device keys", () => {
  it("generates unique, well-formed keys whose hash is stable", () => {
    const a = generateDeviceKey();
    const b = generateDeviceKey();
    assert.notEqual(a.key, b.key);
    assert.ok(looksLikeDeviceKey(a.key));
    assert.equal(a.hash, hashDeviceKey(a.key));
    assert.match(a.hash, /^[0-9a-f]{64}$/);
    assert.ok(a.key.startsWith(a.prefix));
    assert.ok(!a.key.includes(a.hash));
  });

  it("rejects things that are not keys", () => {
    for (const bad of ["", "tvx_live_short", "Bearer x", "tvx_live_" + "a".repeat(31), "tvx_test_" + "a".repeat(32)]) {
      assert.equal(looksLikeDeviceKey(bad), false, bad);
    }
  });

  it("reads Bearer and X-Device-Key headers", () => {
    assert.equal(readDeviceKey(new Headers({ authorization: "Bearer abc123" })), "abc123");
    assert.equal(readDeviceKey(new Headers({ authorization: "bearer  abc123 " })), "abc123");
    assert.equal(readDeviceKey(new Headers({ "x-device-key": " k1 " })), "k1");
    assert.equal(readDeviceKey(new Headers({ authorization: "Basic abc" })), null);
    assert.equal(readDeviceKey(new Headers()), null);
  });
});

describe("normalizeMac", () => {
  it("accepts common spellings", () => {
    for (const input of ["a4:c1:38:0f:22:9b", "A4-C1-38-0F-22-9B", "a4c1380f229b", "a4c1.380f.229b", " A4:C1:38:0F:22:9B "]) {
      assert.equal(normalizeMac(input), "A4:C1:38:0F:22:9B", input);
    }
  });
  it("rejects malformed input", () => {
    for (const input of ["", "A4:C1:38", "ZZ:C1:38:0F:22:9B", "A4:C1:38:0F:22:9B:00"]) {
      assert.equal(normalizeMac(input), null, input);
    }
  });
});

describe("parseIngestBody", () => {
  const base = { lat: 5.96, lng: 10.15, ts: NOW.toISOString(), battery: 81, acc: 6.5, speed: 3.2 };

  it("accepts a single fix, a {fixes} wrapper and a bare array", () => {
    assert.equal(parseIngestBody(base, NOW).fixes.length, 1);
    assert.equal(parseIngestBody({ fixes: [base, { ...base, ts: NOW.getTime() - 1000 }] }, NOW).fixes.length, 2);
    assert.equal(parseIngestBody([base], NOW).fixes.length, 1);
  });

  it("understands epoch seconds, epoch milliseconds and ISO strings", () => {
    const seconds = Math.floor(NOW.getTime() / 1000) - 60;
    const out = parseIngestBody([{ ...base, ts: seconds }, { ...base, ts: seconds * 1000 + 5 }, { ...base, ts: "2026-12-16T11:50:00Z" }], NOW);
    assert.equal(out.rejected.length, 0);
    assert.equal(out.fixes[0]?.fix.recordedAt.toISOString(), "2026-12-16T11:50:00.000Z");
  });

  it("accepts field aliases and numeric strings", () => {
    const out = parseIngestBody({ latitude: "5.96", longitude: "10.15", timestamp: NOW.toISOString(), batt: "55.4" }, NOW);
    assert.equal(out.fixes[0]?.fix.lat, 5.96);
    assert.equal(out.fixes[0]?.fix.batteryLevel, 55);
  });

  it("uses the server clock when the device sends no time, and says so", () => {
    const out = parseIngestBody({ lat: 5.96, lng: 10.15 }, NOW);
    assert.equal(out.fixes[0]?.fix.serverTimestamped, true);
    assert.equal(out.fixes[0]?.fix.recordedAt.getTime(), NOW.getTime());
  });

  it("sorts oldest first so the newest fix is applied last", () => {
    const out = parseIngestBody([{ ...base, ts: "2026-12-16T11:59:00Z" }, { ...base, ts: "2026-12-16T11:50:00Z" }], NOW);
    assert.deepEqual(out.fixes.map((f) => f.index), [1, 0]);
  });

  it("rejects bad fixes individually and keeps the good ones", () => {
    const out = parseIngestBody(
      [
        base,
        { ...base, lat: 91 },
        { ...base, lng: "x" },
        { lat: 0, lng: 0, ts: NOW.toISOString() },
        { ...base, ts: "2026-12-16T12:30:00Z" },
        { ...base, ts: "2026-01-01T00:00:00Z" },
        { ...base, battery: 101 },
        { ...base, speed: -1 },
        { ...base, acc: -3 },
        "nope",
      ],
      NOW,
    );
    assert.equal(out.fixes.length, 1);
    assert.deepEqual(out.rejected.map((r) => r.index), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("allows modest clock drift into the future", () => {
    assert.equal(parseIngestBody({ ...base, ts: "2026-12-16T12:03:00Z" }, NOW).fixes.length, 1);
  });

  it("refuses unusable requests outright", () => {
    assert.throws(() => parseIngestBody("hi", NOW), PayloadError);
    assert.throws(() => parseIngestBody(null, NOW), PayloadError);
    assert.throws(() => parseIngestBody([], NOW), PayloadError);
    assert.throws(() => parseIngestBody({ fixes: [] }, NOW), PayloadError);
    assert.throws(() => parseIngestBody(Array.from({ length: MAX_FIXES_PER_REQUEST + 1 }, () => base), NOW), PayloadError);
    assert.doesNotThrow(() => parseIngestBody(Array.from({ length: MAX_FIXES_PER_REQUEST }, () => base), NOW));
  });
});

describe("device status", () => {
  it("is online only inside the window", () => {
    assert.equal(isOnline(null, NOW), false);
    assert.equal(isOnline(new Date(NOW.getTime() - 60_000), NOW), true);
    assert.equal(isOnline(new Date(NOW.getTime() - (OFFLINE_AFTER_MINUTES + 1) * 60_000), NOW), false);
    assert.equal(isOnline("not a date", NOW), false);
  });
  it("formats ages", () => {
    assert.equal(formatAgo(null, NOW), "Never");
    assert.equal(formatAgo(new Date(NOW.getTime() - 12_000), NOW), "12 s ago");
    assert.equal(formatAgo(new Date(NOW.getTime() - 4 * 60_000), NOW), "4 min ago");
    assert.equal(formatAgo(new Date(NOW.getTime() - 3 * 3_600_000), NOW), "3 h ago");
    assert.equal(formatAgo(new Date(NOW.getTime() - 2 * 86_400_000), NOW), "2 d ago");
  });
});

describe("memory token bucket", () => {
  const spec = DEVICE_LIMIT;
  it("allows a burst, then asks the caller to wait, then recovers", () => {
    const buckets = new MemoryBuckets();
    const t0 = 1_000_000;
    for (let i = 0; i < 60; i += 1) assert.equal(buckets.take("d", spec, t0).allowed, true);
    const refused = buckets.take("d", spec, t0);
    assert.equal(refused.allowed, false);
    assert.ok(refused.retryAfterSeconds >= 1);
    assert.equal(buckets.take("d", spec, t0 + 2_000).allowed, true);
  });
  it("keeps keys independent", () => {
    const buckets = new MemoryBuckets();
    for (let i = 0; i < 60; i += 1) buckets.take("a", spec, 5_000_000);
    assert.equal(buckets.take("a", spec, 5_000_000).allowed, false);
    assert.equal(buckets.take("b", spec, 5_000_000).allowed, true);
  });
  it("peeks without spending a token and can be cleared", () => {
    const buckets = new MemoryBuckets();
    const tiny = { capacity: 2, refillPerSecond: 0.001 };
    assert.equal(buckets.isEmpty("k", tiny, 0), false);
    buckets.take("k", tiny, 0);
    assert.equal(buckets.isEmpty("k", tiny, 0), false);
    buckets.take("k", tiny, 0);
    assert.equal(buckets.isEmpty("k", tiny, 0), true);
    assert.equal(buckets.isEmpty("k", tiny, 0), true); // peeking twice changes nothing
    buckets.clear("k");
    assert.equal(buckets.isEmpty("k", tiny, 0), false);
  });
});

describe("classifyAnimal", () => {
  it("ranks breach above offline above low battery", () => {
    assert.equal(classifyAnimal({ online: true, breaching: true, batteryLevel: 5 }), "breach");
    assert.equal(classifyAnimal({ online: false, breaching: false, batteryLevel: 5 }), "offline");
    assert.equal(classifyAnimal({ online: true, breaching: false, batteryLevel: 20 }), "low_battery");
    assert.equal(classifyAnimal({ online: true, breaching: false, batteryLevel: 21 }), "ok");
    assert.equal(classifyAnimal({ online: true, breaching: false, batteryLevel: null }), "ok");
  });
});
