"use server";

import type { Prisma } from "@prisma/client";
import { normalizeEmail, toE164 } from "@/lib/auth/identity";
import { getDummyHash, verifyPassword } from "@/lib/auth/password";
import { clearFailures, isRateLimited, recordFailure } from "@/lib/auth/rate-limit";
import { createSession } from "@/lib/auth/session";
import { recordAuditSafe } from "@/lib/audit/log";
import { db } from "@/lib/db";
import {
  parseLoginInput,
  validateLogin,
  type LoginResult,
} from "@/lib/validation/login";

const GENERIC_FAILURE = "Incorrect email, phone number or password.";

/**
 * Signs a user in. Every failure returns the same message and takes about the
 * same time, so the response never reveals whether an account exists.
 */
export async function loginAction(input: unknown): Promise<LoginResult> {
  const parsed = parseLoginInput(input);
  if (!parsed) {
    return {
      ok: false,
      errors: {},
      formError: "We couldn't read that request. Please try again.",
    };
  }

  const errors = validateLogin(parsed);
  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const identifier =
    parsed.method === "email"
      ? normalizeEmail(parsed.email)
      : toE164(parsed.phoneCountry, parsed.phoneNational);
  if (!identifier) {
    return { ok: false, errors: {}, formError: GENERIC_FAILURE };
  }

  if (await isRateLimited(identifier)) {
    return {
      ok: false,
      errors: {},
      formError: "Too many attempts. Please wait a few minutes and try again.",
    };
  }

  const where: Prisma.UserWhereUniqueInput =
    parsed.method === "email" ? { email: identifier } : { phone: identifier };
  const user = await db.user.findUnique({ where });

  // Always run one hash comparison, even for unknown accounts.
  const passwordOk = await verifyPassword(
    parsed.password,
    user?.passwordHash ?? (await getDummyHash()),
  );
  if (!user || !passwordOk) {
    await recordFailure(identifier);
    // Only for real accounts: an unknown address has no farm to record it under.
    if (user) await recordAuditSafe(db, { farmId: user.farmId, actor: { id: user.id, label: user.email ?? identifier }, action: "auth.login_failed", targetType: "user", targetId: user.id, summary: "Failed sign-in (wrong password)" });
    return { ok: false, errors: {}, formError: GENERIC_FAILURE };
  }

  await clearFailures(identifier);
  await createSession(user.id, user.farmId);
  await recordAuditSafe(db, { farmId: user.farmId, actor: { id: user.id, label: user.email ?? identifier }, action: "auth.login", targetType: "user", targetId: user.id, summary: "Signed in" });
  return { ok: true, redirectTo: "/dashboard" };
}
