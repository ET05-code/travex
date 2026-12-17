import { db } from "@/lib/db";
import { MemoryBuckets } from "@/lib/ratelimit/memory";
import { clearBucketPg, isEmptyPg, pruneBucketsPg, takeTokenPg } from "@/lib/ratelimit/postgres";
import type { BucketSpec, TakeResult } from "@/lib/ratelimit/types";

export type { BucketSpec, TakeResult } from "@/lib/ratelimit/types";

/**
 * Chooses where rate-limit state lives.
 *   RATE_LIMIT_STORE=postgres (default)  shared by all instances
 *   RATE_LIMIT_STORE=memory              per process; fine for one server or local work
 */
const globalForLimit = globalThis as unknown as { travexMemoryBuckets?: MemoryBuckets };
const memory = (globalForLimit.travexMemoryBuckets ??= new MemoryBuckets());

function isMemoryStore(): boolean {
  return process.env.RATE_LIMIT_STORE === "memory";
}

export async function takeToken(key: string, spec: BucketSpec): Promise<TakeResult> {
  if (isMemoryStore()) return memory.take(key, spec);
  const result = await takeTokenPg(db, key, spec);
  // Housekeeping on roughly 1 in 500 calls; never delays or fails the request.
  if (Math.random() < 0.002) void pruneBucketsPg(db).catch(() => undefined);
  return result;
}

export async function isBucketEmpty(key: string, spec: BucketSpec): Promise<boolean> {
  return isMemoryStore() ? memory.isEmpty(key, spec) : isEmptyPg(db, key, spec);
}

export async function clearBucket(key: string): Promise<void> {
  if (isMemoryStore()) memory.clear(key);
  else await clearBucketPg(db, key);
}
