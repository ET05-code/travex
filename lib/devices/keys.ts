import { createHash, randomBytes } from "node:crypto";

/**
 * Device API keys.
 *
 * A key looks like `tvx_live_<32 url-safe characters>` (192 random bits). Only
 * its SHA-256 hash is stored, so a leaked database cannot impersonate a
 * tracker. SHA-256 (not scrypt) is right here: the key is long and random,
 * not a human-chosen password, and every ingest request must be verified fast.
 */
export const KEY_PREFIX = "tvx_live_";
const KEY_PATTERN = /^tvx_live_[A-Za-z0-9_-]{32}$/;

export interface GeneratedKey {
  /** Shown to the person exactly once. */
  key: string;
  /** Safe to display, e.g. `tvx_live_Ab3k`. */
  prefix: string;
  /** What the database stores. */
  hash: string;
}

export function hashDeviceKey(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

function generateWithPrefix(prefix: string): GeneratedKey {
  const key = `${prefix}${randomBytes(24).toString("base64url")}`;
  return { key, prefix: key.slice(0, prefix.length + 4), hash: hashDeviceKey(key) };
}

export function generateDeviceKey(): GeneratedKey {
  return generateWithPrefix(KEY_PREFIX);
}

/**
 * Gateway keys (`tvx_gw_…`) authenticate a bridge such as Traccar or ChirpStack that
 * forwards data for many devices of ONE farm. They are hashed exactly like device keys.
 */
export const GATEWAY_KEY_PREFIX = "tvx_gw_";
const GATEWAY_KEY_PATTERN = /^tvx_gw_[A-Za-z0-9_-]{32}$/;

export function generateGatewayKey(): GeneratedKey {
  return generateWithPrefix(GATEWAY_KEY_PREFIX);
}

export function looksLikeGatewayKey(value: string): boolean {
  return GATEWAY_KEY_PATTERN.test(value);
}

/**
 * Reads a gateway key from `Authorization: Bearer`, `X-Gateway-Key`, or, only for
 * systems that cannot set headers, a `key` query parameter. URLs end up in access
 * logs, so the header forms are preferred.
 */
export function readGatewayKey(headers: Pick<Headers, "get">, url?: URL): string | null {
  const authorization = headers.get("authorization");
  if (authorization) {
    const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
    if (match?.[1]) return match[1];
  }
  const header = headers.get("x-gateway-key")?.trim();
  if (header) return header;
  const fromQuery = url?.searchParams.get("key")?.trim();
  return fromQuery ? fromQuery : null;
}

export function looksLikeDeviceKey(value: string): boolean {
  return KEY_PATTERN.test(value);
}

/** Extracts the key from `Authorization: Bearer <key>` or `X-Device-Key`. */
export function readDeviceKey(headers: Pick<Headers, "get">): string | null {
  const authorization = headers.get("authorization");
  if (authorization) {
    const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
    if (match?.[1]) return match[1];
  }
  const header = headers.get("x-device-key")?.trim();
  return header ? header : null;
}
