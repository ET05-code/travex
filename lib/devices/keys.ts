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

export function generateDeviceKey(): GeneratedKey {
  const key = `${KEY_PREFIX}${randomBytes(24).toString("base64url")}`;
  return { key, prefix: key.slice(0, KEY_PREFIX.length + 4), hash: hashDeviceKey(key) };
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
