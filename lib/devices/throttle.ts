/**
 * Per-device token bucket: stops one misbehaving tracker from hammering the
 * database. State lives in this server process, which is right for development
 * and a single server; behind several instances move it to Redis.
 */
const CAPACITY = 60; // requests
const REFILL_PER_SECOND = 1; // sustained 1 request/s per device

interface Bucket {
  tokens: number;
  updatedAt: number;
}

const globalForThrottle = globalThis as unknown as { travexDeviceBuckets?: Map<string, Bucket> };
const buckets = (globalForThrottle.travexDeviceBuckets ??= new Map<string, Bucket>());

/** Returns 0 when the request may proceed, otherwise seconds to wait. */
export function takeDeviceToken(deviceId: string, now: number = Date.now()): number {
  const bucket = buckets.get(deviceId) ?? { tokens: CAPACITY, updatedAt: now };
  const elapsed = (now - bucket.updatedAt) / 1000;
  bucket.tokens = Math.min(CAPACITY, bucket.tokens + elapsed * REFILL_PER_SECOND);
  bucket.updatedAt = now;

  if (bucket.tokens < 1) {
    buckets.set(deviceId, bucket);
    return Math.ceil((1 - bucket.tokens) / REFILL_PER_SECOND);
  }
  bucket.tokens -= 1;
  buckets.set(deviceId, bucket);

  // Keep the map from growing forever on a long-lived process.
  if (buckets.size > 50_000) {
    for (const [id, b] of buckets) if (now - b.updatedAt > 3_600_000) buckets.delete(id);
  }
  return 0;
}
