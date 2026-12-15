import { randomBytes, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from "node:crypto";

/**
 * Password hashing with scrypt from Node's standard library: no native add-on
 * to compile (argon2 and bcrypt need one, which breaks installs on Windows).
 *
 * The parameters are stored inside every hash (`scrypt$N$r$p$salt$hash`), so
 * they can be raised later and old hashes still verify.
 */
const COST = 32_768; // N: CPU/memory cost, about 32 MiB per hash
const BLOCK_SIZE = 8; // r
const PARALLELISM = 1; // p
const KEY_LENGTH = 64;
const MAX_COST = 1 << 20; // refuse absurd values read back from a tampered row

function derive(
  password: string,
  salt: Buffer,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, KEY_LENGTH, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

function memoryLimit(cost: number, blockSize: number): number {
  // scrypt needs about 128 * N * r bytes; allow headroom over Node's 32 MiB default.
  return 128 * cost * blockSize * 2;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, {
    N: COST,
    r: BLOCK_SIZE,
    p: PARALLELISM,
    maxmem: memoryLimit(COST, BLOCK_SIZE),
  });
  return [
    "scrypt",
    COST,
    BLOCK_SIZE,
    PARALLELISM,
    salt.toString("base64"),
    key.toString("base64"),
  ].join("$");
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const [scheme, n, r, p, saltB64, keyB64] = stored.split("$");
  if (scheme !== "scrypt" || !n || !r || !p || !saltB64 || !keyB64) return false;

  const cost = Number(n);
  const blockSize = Number(r);
  const parallelism = Number(p);
  if (
    !Number.isInteger(cost) ||
    !Number.isInteger(blockSize) ||
    !Number.isInteger(parallelism) ||
    cost < 2 ||
    cost > MAX_COST ||
    blockSize < 1 ||
    blockSize > 32 ||
    parallelism < 1 ||
    parallelism > 8
  ) {
    return false;
  }

  const expected = Buffer.from(keyB64, "base64");
  const actual = await derive(password, Buffer.from(saltB64, "base64"), {
    N: cost,
    r: blockSize,
    p: parallelism,
    maxmem: memoryLimit(cost, blockSize),
  });
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

let dummyHash: Promise<string> | undefined;

/**
 * A real hash of a throwaway password. Sign-in verifies against it when the
 * account does not exist, so "unknown user" and "wrong password" take the same
 * time and cannot be told apart.
 */
export function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(16).toString("hex"));
  return dummyHash;
}
