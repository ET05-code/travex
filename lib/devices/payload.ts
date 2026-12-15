/**
 * Parses and validates what a tracker sends. Pure: no database, no clock
 * except the `now` argument, so every rule is unit-tested.
 *
 * Accepted shapes (all equivalent):
 *   { "lat": 5.96, "lng": 10.15, "ts": 1790000000, "battery": 81 }
 *   { "fixes": [ {…}, {…} ] }
 *   [ {…}, {…} ]
 *
 * The device never says which farm or animal it belongs to: its API key
 * decides that on the server, which is what keeps tenants apart.
 */

export const MAX_FIXES_PER_REQUEST = 500;
/** A fix may be at most this far ahead of the server clock (cheap RTC drift). */
export const MAX_FUTURE_MS = 5 * 60_000;
/** Buffered fixes older than this are refused. */
export const MAX_AGE_MS = 30 * 86_400_000;

export interface ParsedFix {
  recordedAt: Date;
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  speedKmh: number | null;
  batteryLevel: number | null;
  /** True when the device sent no timestamp and the server clock was used. */
  serverTimestamped: boolean;
}

export interface RejectedFix {
  index: number;
  reason: string;
}

export interface ParsedPayload {
  fixes: Array<{ index: number; fix: ParsedFix }>;
  rejected: RejectedFix[];
}

/** The request as a whole is unusable (HTTP 400). */
export class PayloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PayloadError";
  }
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pick(source: Json, names: readonly string[]): unknown {
  for (const name of names) {
    if (source[name] !== undefined && source[name] !== null) return source[name];
  }
  return undefined;
}

function toNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") return Number(value);
  return Number.NaN;
}

/** Epoch seconds, epoch milliseconds, or an ISO-8601 string. */
function toDate(value: unknown): Date {
  if (typeof value === "number" || (typeof value === "string" && /^\d+(\.\d+)?$/.test(value.trim()))) {
    const n = Number(value);
    return new Date(n < 1e11 ? Math.round(n * 1000) : Math.round(n));
  }
  if (typeof value === "string") return new Date(value);
  return new Date(Number.NaN);
}

function parseFix(raw: unknown, now: Date): ParsedFix | string {
  if (!isObject(raw)) return "Each fix must be a JSON object.";

  const lat = toNumber(pick(raw, ["lat", "latitude"]));
  const lng = toNumber(pick(raw, ["lng", "lon", "long", "longitude"]));
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return "lat and lng are required numbers.";
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return "lat or lng is out of range.";
  // Many modules report 0,0 while they have no satellite lock.
  if (lat === 0 && lng === 0) return "Position 0,0 is treated as 'no GPS fix'.";

  const rawTime = pick(raw, ["ts", "timestamp", "time", "recordedAt"]);
  let recordedAt = now;
  let serverTimestamped = true;
  if (rawTime !== undefined) {
    recordedAt = toDate(rawTime);
    serverTimestamped = false;
    if (Number.isNaN(recordedAt.getTime())) return "ts is not a valid time.";
    if (recordedAt.getTime() - now.getTime() > MAX_FUTURE_MS) return "ts is in the future.";
    if (now.getTime() - recordedAt.getTime() > MAX_AGE_MS) return "ts is more than 30 days old.";
  }

  const rawAccuracy = pick(raw, ["acc", "accuracy", "accuracyMeters"]);
  const accuracy = rawAccuracy === undefined ? null : toNumber(rawAccuracy);
  if (accuracy !== null && !(Number.isFinite(accuracy) && accuracy >= 0)) {
    return "acc must be a non-negative number of metres.";
  }

  const rawSpeed = pick(raw, ["speed", "speedKmh", "speed_kmh"]);
  const speed = rawSpeed === undefined ? null : toNumber(rawSpeed);
  if (speed !== null && !(Number.isFinite(speed) && speed >= 0 && speed < 400)) {
    return "speed must be between 0 and 400 km/h.";
  }

  const rawBattery = pick(raw, ["battery", "batt", "batteryLevel"]);
  let battery: number | null = null;
  if (rawBattery !== undefined) {
    const n = toNumber(rawBattery);
    if (!Number.isFinite(n) || n < 0 || n > 100) return "battery must be a percentage from 0 to 100.";
    battery = Math.round(n);
  }

  return {
    recordedAt,
    lat,
    lng,
    accuracyMeters: accuracy,
    speedKmh: speed,
    batteryLevel: battery,
    serverTimestamped,
  };
}

export function parseIngestBody(body: unknown, now: Date = new Date()): ParsedPayload {
  let items: unknown[];
  if (Array.isArray(body)) items = body;
  else if (isObject(body) && Array.isArray(body.fixes)) items = body.fixes;
  else if (isObject(body)) items = [body];
  else throw new PayloadError("Body must be a JSON object, or an array of fixes.");

  if (items.length === 0) throw new PayloadError("No fixes were sent.");
  if (items.length > MAX_FIXES_PER_REQUEST) {
    throw new PayloadError(`Send at most ${MAX_FIXES_PER_REQUEST} fixes per request.`);
  }

  const fixes: ParsedPayload["fixes"] = [];
  const rejected: RejectedFix[] = [];
  items.forEach((raw, index) => {
    const result = parseFix(raw, now);
    if (typeof result === "string") rejected.push({ index, reason: result });
    else fixes.push({ index, fix: result });
  });

  // Oldest first, so the newest fix is applied last and wins "latest position".
  fixes.sort((a, b) => a.fix.recordedAt.getTime() - b.fix.recordedAt.getTime());
  return { fixes, rejected };
}
