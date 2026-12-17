import { createHash, randomBytes } from "node:crypto";
import type { AuthTokenPurpose } from "@prisma/client";
import { assertUuid, type Db } from "@/lib/spatial/geo";

/** One-time links. Only a SHA-256 of the token is stored, so a copy of the database cannot be turned into working links. */
export const TOKEN_PREFIX: Record<AuthTokenPurpose, string> = { PASSWORD_RESET: "tvx_rst_", EMAIL_VERIFY: "tvx_ver_" };

/** Minutes. The database also refuses anything longer than 7 days. */
export const TOKEN_LIFETIME_MIN: Record<AuthTokenPurpose, number> = { PASSWORD_RESET: 60, EMAIL_VERIFY: 3 * 24 * 60 };
export const ADMIN_RESET_LIFETIME_MIN = 24 * 60;

export const hashAuthToken = (token: string): string => createHash("sha256").update(token).digest("hex");

export function looksLikeAuthToken(purpose: AuthTokenPurpose, value: string): boolean {
  return value.startsWith(TOKEN_PREFIX[purpose]) && /^[A-Za-z0-9_-]{43}$/.test(value.slice(TOKEN_PREFIX[purpose].length));
}

/** Creates a token for a user, replacing any earlier open one of the same kind, so only the newest link works. */
export async function issueAuthToken(
  db: Db,
  input: { farmId: string; userId: string; purpose: AuthTokenPurpose; lifetimeMinutes?: number },
  now = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  assertUuid(input.farmId, "farmId");
  assertUuid(input.userId, "userId");
  const token = `${TOKEN_PREFIX[input.purpose]}${randomBytes(32).toString("base64url")}`;
  const expiresAt = new Date(now.getTime() + (input.lifetimeMinutes ?? TOKEN_LIFETIME_MIN[input.purpose]) * 60_000);
  await db.authToken.updateMany({
    where: { userId: input.userId, purpose: input.purpose, usedAt: null },
    data: { usedAt: now },
  });
  await db.authToken.create({
    data: { farmId: input.farmId, userId: input.userId, purpose: input.purpose, tokenHash: hashAuthToken(token), expiresAt, createdAt: now },
  });
  return { token, expiresAt };
}

/** Looks at a token without spending it (for showing the form). */
export async function peekAuthToken(db: Db, purpose: AuthTokenPurpose, token: string, now = new Date()): Promise<boolean> {
  if (!looksLikeAuthToken(purpose, token)) return false;
  const row = await db.authToken.findUnique({ where: { tokenHash: hashAuthToken(token) }, select: { purpose: true, usedAt: true, expiresAt: true } });
  return row !== null && row.purpose === purpose && row.usedAt === null && row.expiresAt > now;
}

/**
 * Spends a token. The UPDATE is the check: of two simultaneous attempts exactly one changes a row, so a link can never
 * work twice. Run it inside the same transaction as whatever the token authorises.
 */
export async function consumeAuthToken(
  db: Db,
  purpose: AuthTokenPurpose,
  token: string,
  now = new Date(),
): Promise<{ userId: string; farmId: string } | null> {
  if (!looksLikeAuthToken(purpose, token)) return null;
  const tokenHash = hashAuthToken(token);
  const spent = await db.authToken.updateMany({ where: { tokenHash, purpose, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
  if (spent.count !== 1) return null;
  const row = await db.authToken.findUnique({ where: { tokenHash }, select: { userId: true, farmId: true } });
  return row;
}
