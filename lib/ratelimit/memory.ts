import type { BucketSpec, TakeResult } from "@/lib/ratelimit/types";

/**
 * In-process token bucket. Correct for tests, local development and a single
 * server; with several instances each one counts separately, so production
 * uses the Postgres store (see lib/ratelimit/index.ts).
 */
interface Bucket {
  tokens: number;
  updatedAt: number;
}

export class MemoryBuckets {
  private readonly buckets = new Map<string, Bucket>();

  take(key: string, spec: BucketSpec, now: number = Date.now()): TakeResult {
    const bucket = this.refill(key, spec, now);
    if (bucket.tokens < 1) {
      return { allowed: false, retryAfterSeconds: Math.ceil((1 - bucket.tokens) / spec.refillPerSecond) };
    }
    bucket.tokens -= 1;
    this.prune(now);
    return { allowed: true, retryAfterSeconds: 0 };
  }

  /** True when a `take` would be refused right now (does not consume a token). */
  isEmpty(key: string, spec: BucketSpec, now: number = Date.now()): boolean {
    if (!this.buckets.has(key)) return false;
    return this.refill(key, spec, now).tokens < 1;
  }

  clear(key: string): void {
    this.buckets.delete(key);
  }

  private refill(key: string, spec: BucketSpec, now: number): Bucket {
    const bucket = this.buckets.get(key) ?? { tokens: spec.capacity, updatedAt: now };
    const elapsed = Math.max(0, now - bucket.updatedAt) / 1000;
    bucket.tokens = Math.min(spec.capacity, bucket.tokens + elapsed * spec.refillPerSecond);
    bucket.updatedAt = now;
    this.buckets.set(key, bucket);
    return bucket;
  }

  private prune(now: number): void {
    if (this.buckets.size <= 50_000) return;
    for (const [key, bucket] of this.buckets) {
      if (now - bucket.updatedAt > 3_600_000) this.buckets.delete(key);
    }
  }
}
