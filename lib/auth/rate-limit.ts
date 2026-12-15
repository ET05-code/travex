/**
 * Minimal sign-in throttle: at most MAX_FAILURES wrong attempts per identifier
 * in WINDOW_MS. State lives in this server process only, which is fine for
 * development and a single server. Behind several instances or serverless
 * functions, move it to a shared store (Redis, or a database table).
 */
const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 8;

const globalForLimiter = globalThis as unknown as {
  travexFailures?: Map<string, number[]>;
};
const failures = (globalForLimiter.travexFailures ??= new Map<string, number[]>());

function recent(key: string, now: number): number[] {
  const list = (failures.get(key) ?? []).filter((at) => now - at < WINDOW_MS);
  if (list.length > 0) failures.set(key, list);
  else failures.delete(key);
  return list;
}

export function isRateLimited(key: string): boolean {
  return recent(key, Date.now()).length >= MAX_FAILURES;
}

export function recordFailure(key: string): void {
  const now = Date.now();
  failures.set(key, [...recent(key, now), now]);
}

export function clearFailures(key: string): void {
  failures.delete(key);
}
