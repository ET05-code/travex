import type { PrismaClient } from "@prisma/client";
import { recordAudit } from "@/lib/audit/log";
import { normalizeEmail } from "@/lib/auth/identity";
import { hashPassword } from "@/lib/auth/password";
import { clearFailures } from "@/lib/auth/rate-limit";
import { ADMIN_RESET_LIFETIME_MIN, consumeAuthToken, issueAuthToken, peekAuthToken } from "@/lib/auth/tokens";
import { resetEmail, verifyEmailMessage, type Mailer } from "@/lib/mail";
import { takeToken, type BucketSpec } from "@/lib/ratelimit";
import { assertUuid } from "@/lib/spatial/geo";
import { canManageMember } from "@/lib/team/policy";
import type { TenantRole } from "@/lib/tenant";
import { passwordProblem } from "@/lib/validation/password";

export class RecoveryError extends Error {}

/** 3 emails an hour per address (and per user for verification). Stops the form being used to flood someone's inbox. */
export const EMAIL_LIMIT: BucketSpec = { capacity: 3, refillPerSecond: 3 / 3600 };

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export type ResetRequestOutcome = "not_configured" | "accepted";

/**
 * "I forgot my password". The answer never depends on whether the address has an account, whether it was rate
 * limited, or whether the email went out, so the form cannot be used to find out who is registered.
 */
export async function requestPasswordReset(
  db: PrismaClient,
  mailer: Mailer | null,
  baseUrl: string | null,
  emailInput: string,
  now = new Date(),
): Promise<ResetRequestOutcome> {
  if (!mailer || !baseUrl) return "not_configured";
  const email = normalizeEmail(emailInput);
  if (!EMAIL_SHAPE.test(email) || email.length > 254) return "accepted";

  const allowed = await takeToken(`reset:${email}`, EMAIL_LIMIT);
  if (!allowed.allowed) return "accepted";

  const user = await db.user.findUnique({ where: { email }, select: { id: true, farmId: true, email: true } });
  if (!user) return "accepted";

  try {
    const { token } = await issueAuthToken(db, { farmId: user.farmId, userId: user.id, purpose: "PASSWORD_RESET" }, now);
    const message = resetEmail(`${baseUrl}/reset-password/${token}`);
    await mailer.send({ to: email, ...message });
    await recordAudit(db, { farmId: user.farmId, actor: { id: user.id, label: email }, action: "auth.password_reset_requested", targetType: "user", targetId: user.id, summary: "Asked for a password reset email" });
  } catch (error) {
    console.error("password reset email failed:", error instanceof Error ? error.message : error);
  }
  return "accepted";
}

/** For when email is not set up: an owner or admin makes a one-time link for someone they manage and hands it over. */
export async function issueAdminReset(
  db: PrismaClient,
  actor: { id: string; farmId: string; role: TenantRole; label?: string },
  targetId: string,
  now = new Date(),
): Promise<{ token: string; expiresAt: Date; memberName: string }> {
  assertUuid(actor.farmId, "farmId");
  assertUuid(targetId, "targetId");
  if (targetId === actor.id) throw new RecoveryError("Change your own password from the sign-in page: use “Forgot password”.");
  const target = await db.user.findFirst({ where: { id: targetId, farmId: actor.farmId }, select: { id: true, role: true, fullName: true, email: true } });
  if (!target) throw new RecoveryError("That member was not found.");
  if (!canManageMember(actor.role, target.role.toLowerCase() as TenantRole)) throw new RecoveryError("You cannot reset that member's password.");
  const issued = await issueAuthToken(db, { farmId: actor.farmId, userId: target.id, purpose: "PASSWORD_RESET", lifetimeMinutes: ADMIN_RESET_LIFETIME_MIN }, now);
  await recordAudit(db, { farmId: actor.farmId, actor: { id: actor.id, label: actor.label ?? actor.id }, action: "auth.password_reset_issued", targetType: "user", targetId: target.id, summary: `Issued a password reset link for ${target.email ?? target.fullName}` });
  return { token: issued.token, expiresAt: issued.expiresAt, memberName: target.fullName };
}

export function isResetLinkUsable(db: PrismaClient, token: string, now = new Date()): Promise<boolean> {
  return peekAuthToken(db, "PASSWORD_RESET", token, now);
}

/**
 * Sets a new password with a valid link. The link is spent in the same transaction, every session of the user is
 * ended (whoever had the old password is signed out), and the sign-in lockout for the account is cleared.
 */
export async function resetPassword(db: PrismaClient, token: string, newPassword: string, now = new Date()): Promise<{ userId: string; farmId: string }> {
  const problem = passwordProblem(newPassword);
  if (problem) throw new RecoveryError(problem);
  // Cheap check before the deliberately slow hash, so made-up tokens cannot make the server burn CPU.
  if (!(await peekAuthToken(db, "PASSWORD_RESET", token, now))) throw new RecoveryError("This link is no longer valid. Request a new one.");
  const passwordHash = await hashPassword(newPassword);

  const done = await db.$transaction(async (tx) => {
    const spent = await consumeAuthToken(tx, "PASSWORD_RESET", token, now);
    if (!spent) throw new RecoveryError("This link is no longer valid. Request a new one.");
    const user = await tx.user.update({ where: { id: spent.userId }, data: { passwordHash }, select: { id: true, farmId: true, email: true, phone: true } });
    await tx.session.deleteMany({ where: { userId: user.id } });
    await recordAudit(tx, { farmId: user.farmId, actor: { id: user.id, label: user.email ?? user.phone ?? user.id }, action: "auth.password_changed", targetType: "user", targetId: user.id, summary: "Password changed with a reset link; all sessions ended" });
    return user;
  });
  for (const identifier of [done.email, done.phone]) if (identifier) await clearFailures(identifier);
  return { userId: done.id, farmId: done.farmId };
}

export type VerificationSendOutcome = "sent" | "not_configured" | "already_verified" | "no_email" | "rate_limited";

export async function sendVerificationEmail(db: PrismaClient, mailer: Mailer | null, baseUrl: string | null, userId: string, now = new Date()): Promise<VerificationSendOutcome> {
  assertUuid(userId, "userId");
  if (!mailer || !baseUrl) return "not_configured";
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, farmId: true, email: true, emailVerifiedAt: true } });
  if (!user?.email) return "no_email";
  if (user.emailVerifiedAt) return "already_verified";
  if (!(await takeToken(`verify:${user.id}`, EMAIL_LIMIT)).allowed) return "rate_limited";
  const { token } = await issueAuthToken(db, { farmId: user.farmId, userId: user.id, purpose: "EMAIL_VERIFY" }, now);
  await mailer.send({ to: user.email, ...verifyEmailMessage(`${baseUrl}/verify-email/${token}`) });
  return "sent";
}

export function isVerifyLinkUsable(db: PrismaClient, token: string, now = new Date()): Promise<boolean> {
  return peekAuthToken(db, "EMAIL_VERIFY", token, now);
}

/** Marks the address as the person's own. A link works once and only for the account it was made for. */
export async function verifyEmail(db: PrismaClient, token: string, now = new Date()): Promise<void> {
  await db.$transaction(async (tx) => {
    const spent = await consumeAuthToken(tx, "EMAIL_VERIFY", token, now);
    if (!spent) throw new RecoveryError("This link is no longer valid. Ask for a new one from Settings.");
    const user = await tx.user.update({ where: { id: spent.userId }, data: { emailVerifiedAt: now }, select: { id: true, farmId: true, email: true } });
    await recordAudit(tx, { farmId: user.farmId, actor: { id: user.id, label: user.email ?? user.id }, action: "auth.email_verified", targetType: "user", targetId: user.id, summary: "Confirmed their email address" });
  });
}
