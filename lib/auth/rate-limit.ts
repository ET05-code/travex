import { clearBucket, isBucketEmpty, takeToken, type BucketSpec } from "@/lib/ratelimit";

/**
 * Sign-in throttle, shared across server instances.
 *
 * Each wrong attempt spends one token from a bucket of 8; it refills one token
 * about every two minutes (8 per 15 minutes). So 8 quick failures lock the
 * identifier out, and attempts free up gradually rather than all at once.
 * A successful sign-in clears the bucket.
 */
export const SIGN_IN_LIMIT: BucketSpec = { capacity: 8, refillPerSecond: 8 / (15 * 60) };

const bucketKey = (identifier: string): string => `signin:${identifier}`;

export function isRateLimited(identifier: string): Promise<boolean> {
  return isBucketEmpty(bucketKey(identifier), SIGN_IN_LIMIT);
}

export async function recordFailure(identifier: string): Promise<void> {
  await takeToken(bucketKey(identifier), SIGN_IN_LIMIT);
}

export function clearFailures(identifier: string): Promise<void> {
  return clearBucket(bucketKey(identifier));
}
