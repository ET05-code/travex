import { Prisma } from "@prisma/client";
import type { BucketSpec, TakeResult } from "@/lib/ratelimit/types";
import type { Db } from "@/lib/spatial/geo";

/**
 * Token bucket kept in PostgreSQL so every server instance shares one count.
 *
 * One statement does the whole job atomically: INSERT ... ON CONFLICT DO UPDATE
 * takes the row lock, so two simultaneous requests can never both spend the
 * last token. All time arithmetic uses the database clock.
 */
function refilled(spec: BucketSpec): Prisma.Sql {
  return Prisma.sql`LEAST(${spec.capacity}::float8,
    b."tokens" + GREATEST(0, EXTRACT(EPOCH FROM (clock_timestamp() - b."updatedAt"))) * ${spec.refillPerSecond}::float8)`;
}

function assertSpec(spec: BucketSpec): void {
  if (!(spec.capacity >= 1) || !(spec.refillPerSecond > 0)) {
    throw new Error("Rate limit capacity must be at least 1 and the refill rate positive.");
  }
}

export async function takeTokenPg(db: Db, key: string, spec: BucketSpec): Promise<TakeResult> {
  assertSpec(spec);
  const rows = await db.$queryRaw<Array<{ tokens: number; allowed: boolean }>>`
    INSERT INTO "RateLimitBucket" AS b ("key", "tokens", "allowed", "updatedAt")
    VALUES (${key}, ${spec.capacity - 1}::float8, true, clock_timestamp())
    ON CONFLICT ("key") DO UPDATE SET
      "tokens" = CASE WHEN ${refilled(spec)} >= 1 THEN ${refilled(spec)} - 1 ELSE ${refilled(spec)} END,
      "allowed" = (${refilled(spec)} >= 1),
      "updatedAt" = clock_timestamp()
    RETURNING "tokens", "allowed"`;
  const row = rows[0];
  if (!row) throw new Error("Rate limiter returned no row.");
  if (row.allowed) return { allowed: true, retryAfterSeconds: 0 };
  return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((1 - row.tokens) / spec.refillPerSecond)) };
}

/** True when a take would be refused right now. Does not consume a token. */
export async function isEmptyPg(db: Db, key: string, spec: BucketSpec): Promise<boolean> {
  assertSpec(spec);
  const rows = await db.$queryRaw<Array<{ empty: boolean }>>`
    SELECT (${refilled(spec)} < 1) AS empty FROM "RateLimitBucket" b WHERE b."key" = ${key}`;
  return rows[0]?.empty ?? false;
}

export async function clearBucketPg(db: Db, key: string): Promise<void> {
  await db.$executeRaw`DELETE FROM "RateLimitBucket" WHERE "key" = ${key}`;
}

/** Removes buckets untouched for a day: they have long since refilled to full. Returns rows removed. */
export async function pruneBucketsPg(db: Db): Promise<number> {
  return db.$executeRaw`DELETE FROM "RateLimitBucket" WHERE "updatedAt" < clock_timestamp() - interval '1 day'`;
}
