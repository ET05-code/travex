/** Shared rate limiter against a REAL PostgreSQL database (DATABASE_URL). */
import { strict as assert } from "node:assert";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";
import { db } from "../lib/db";
import { clearFailures, isRateLimited, recordFailure } from "../lib/auth/rate-limit";
import { clearBucketPg, isEmptyPg, pruneBucketsPg, takeTokenPg } from "../lib/ratelimit/postgres";

const tag = randomBytes(4).toString("hex");
const keys: string[] = [];
const key = (label: string): string => {
  const k = `test:${label}:${tag}`;
  keys.push(k);
  return k;
};

describe("postgres token bucket", () => {
  after(async () => {
    await db.$executeRaw`DELETE FROM "RateLimitBucket" WHERE "key" LIKE ${`test:%:${tag}`} OR "key" LIKE ${`signin:%${tag}@example.com`}`;
    await db.$disconnect();
  });

  it("lets a burst through, then refuses with a retry time", async () => {
    const k = key("burst");
    const spec = { capacity: 3, refillPerSecond: 0.5 };
    for (let i = 0; i < 3; i += 1) assert.equal((await takeTokenPg(db, k, spec)).allowed, true, `request ${i + 1}`);
    const refused = await takeTokenPg(db, k, spec);
    assert.equal(refused.allowed, false);
    assert.ok(refused.retryAfterSeconds >= 1 && refused.retryAfterSeconds <= 2, `retry ${refused.retryAfterSeconds}`);
  });

  it("is atomic: 100 simultaneous requests spend exactly the capacity", async () => {
    const k = key("race");
    const spec = { capacity: 10, refillPerSecond: 0.0001 };
    const results = await Promise.all(Array.from({ length: 100 }, () => takeTokenPg(db, k, spec)));
    assert.equal(results.filter((r) => r.allowed).length, 10);
    assert.equal(results.filter((r) => !r.allowed).length, 90);
  });

  it("refills over time (using the database clock)", async () => {
    const k = key("refill");
    const spec = { capacity: 1, refillPerSecond: 20 }; // one token every 50 ms
    assert.equal((await takeTokenPg(db, k, spec)).allowed, true);
    assert.equal((await takeTokenPg(db, k, spec)).allowed, false);
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal((await takeTokenPg(db, k, spec)).allowed, true);
  });

  it("peeks without spending, and clears", async () => {
    const k = key("peek");
    const spec = { capacity: 2, refillPerSecond: 0.0001 };
    assert.equal(await isEmptyPg(db, k, spec), false, "unknown key is not empty");
    await takeTokenPg(db, k, spec);
    assert.equal(await isEmptyPg(db, k, spec), false);
    await takeTokenPg(db, k, spec);
    assert.equal(await isEmptyPg(db, k, spec), true);
    assert.equal(await isEmptyPg(db, k, spec), true, "peeking twice is harmless");
    await clearBucketPg(db, k);
    assert.equal(await isEmptyPg(db, k, spec), false);
    assert.equal((await takeTokenPg(db, k, spec)).allowed, true);
  });

  it("keeps keys independent and rejects nonsense limits", async () => {
    const a = key("ind-a");
    const b = key("ind-b");
    const spec = { capacity: 1, refillPerSecond: 0.0001 };
    await takeTokenPg(db, a, spec);
    assert.equal((await takeTokenPg(db, a, spec)).allowed, false);
    assert.equal((await takeTokenPg(db, b, spec)).allowed, true);
    await assert.rejects(() => takeTokenPg(db, key("bad"), { capacity: 0, refillPerSecond: 1 }));
    await assert.rejects(() => takeTokenPg(db, key("bad2"), { capacity: 5, refillPerSecond: 0 }));
  });

  it("prunes only buckets that have been idle for a day", async () => {
    const old = key("old");
    const fresh = key("fresh");
    const spec = { capacity: 5, refillPerSecond: 1 };
    await takeTokenPg(db, old, spec);
    await takeTokenPg(db, fresh, spec);
    await db.$executeRaw`UPDATE "RateLimitBucket" SET "updatedAt" = now() - interval '2 days' WHERE "key" = ${old}`;
    await pruneBucketsPg(db);
    const left = await db.$queryRaw<Array<{ key: string }>>`SELECT "key" FROM "RateLimitBucket" WHERE "key" IN (${old}, ${fresh})`;
    assert.deepEqual(left.map((r) => r.key), [fresh]);
  });

  it("sign-in throttle: 8 failures lock an identifier out, success clears it, others are unaffected", async () => {
    const who = `signin-${tag}@example.com`;
    const other = `other-${tag}@example.com`;
    keys.push(`signin:${who}`, `signin:${other}`);
    for (let i = 0; i < 7; i += 1) await recordFailure(who);
    assert.equal(await isRateLimited(who), false, "7 failures are still allowed");
    await recordFailure(who);
    assert.equal(await isRateLimited(who), true, "the 8th failure locks it");
    assert.equal(await isRateLimited(other), false);
    await clearFailures(who);
    assert.equal(await isRateLimited(who), false);
  });
});
