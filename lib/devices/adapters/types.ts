/** What an adapter understood from one request forwarded by a bridge. */
export type AdapterParse =
  /** A position, translated to the generic fix shape that `parseIngestBody` validates. */
  | { kind: "fix"; hardwareId: string; fix: Record<string, unknown> }
  /** A sign of life without a position (e.g. ChirpStack uplink with no GPS, or a status event). */
  | { kind: "heartbeat"; hardwareId: string; batteryLevel: number | null }
  /** Understood, but nothing to store (join events, invalid GPS, ...). Answered with 200 so bridges do not retry. */
  | { kind: "ignored"; reason: string };

/** The request is not something this adapter can read at all (HTTP 400). */
export class AdapterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdapterError";
  }
}

export type Json = Record<string, unknown>;

export function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function firstDefined(source: Json, names: readonly string[]): unknown {
  for (const name of names) {
    if (source[name] !== undefined && source[name] !== null && source[name] !== "") return source[name];
  }
  return undefined;
}

export function asNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Battery readings outside 0-100 (millivolts, garbage) are dropped rather than failing the whole fix. */
export function batteryPercent(value: unknown): number | null {
  const n = asNumber(value);
  return n !== null && n >= 0 && n <= 100 ? Math.round(n) : null;
}

export const KNOTS_TO_KMH = 1.852;
