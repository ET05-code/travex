import { takeToken, type BucketSpec } from "@/lib/ratelimit";

/** One device may burst 60 requests, then 1 per second. Batch fixes into one request instead. */
export const DEVICE_LIMIT: BucketSpec = { capacity: 60, refillPerSecond: 1 };

/** Returns 0 when the request may proceed, otherwise whole seconds to wait. */
export async function takeDeviceToken(deviceId: string): Promise<number> {
  const result = await takeToken(`device:${deviceId}`, DEVICE_LIMIT);
  return result.allowed ? 0 : result.retryAfterSeconds;
}
