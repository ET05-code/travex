"use server";

import { randomBytes } from "node:crypto";
import { hashPassword } from "@/lib/auth/password";
import { normalizeEmail, toE164 } from "@/lib/auth/identity";
import { createSession } from "@/lib/auth/session";
import { sendVerificationEmail } from "@/lib/auth/recovery";
import { getAppUrl, getMailer } from "@/lib/mail/shared";
import { db } from "@/lib/db";
import { errorText } from "@/lib/spatial/geo";
import {
  parseRegisterInput,
  slugifyTenant,
  validateRegistration,
  type RegisterResult,
} from "@/lib/validation/register";

const MAX_SLUG_ATTEMPTS = 5;

/** "bamenda-ranch-co", then "bamenda-ranch-co-3fa9" if that is taken. */
async function pickFreeSlug(organisation: string): Promise<string> {
  const base = slugifyTenant(organisation);
  for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt += 1) {
    const candidate =
      attempt === 0 ? base : `${base.slice(0, 43)}-${randomBytes(2).toString("hex")}`;
    const taken = await db.farm.findUnique({ where: { slug: candidate } });
    if (!taken) return candidate;
  }
  throw new Error("Could not allocate a unique workspace address.");
}

/**
 * Creates a tenant (Farm), its owner account and a signed-in session.
 * Farm and user are created in ONE transaction, so there is never a farm
 * without an owner.
 */
export async function registerAction(input: unknown): Promise<RegisterResult> {
  const parsed = parseRegisterInput(input);
  if (!parsed) {
    return {
      ok: false,
      errors: {},
      formError: "We couldn't read that request. Please try again.",
    };
  }

  const errors = validateRegistration(parsed);
  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const email = parsed.method === "email" ? normalizeEmail(parsed.email) : null;
  const phone =
    parsed.method === "phone" ? toE164(parsed.phoneCountry, parsed.phoneNational) : null;
  if (parsed.method === "phone" && !phone) {
    return { ok: false, errors: { phone: "Enter a valid mobile number for the selected country." } };
  }

  // Friendly duplicate check. The unique indexes below remain the real guard
  // (two simultaneous sign-ups cannot both succeed).
  const existing = await db.user.findFirst({
    where: email ? { email } : { phone: phone ?? "" },
    select: { id: true },
  });
  if (existing) {
    return {
      ok: false,
      errors: email
        ? { email: "An account with this email already exists. Sign in instead." }
        : { phone: "An account with this number already exists. Sign in instead." },
    };
  }

  try {
    const passwordHash = await hashPassword(parsed.password);
    const slug = await pickFreeSlug(parsed.organisation);

    const user = await db.$transaction(async (tx) => {
      const farm = await tx.farm.create({
        data: {
          name: parsed.organisation.trim(),
          slug,
          country: parsed.method === "phone" ? parsed.phoneCountry : "CM",
        },
      });
      return tx.user.create({
        data: {
          farmId: farm.id,
          fullName: parsed.fullName.trim(),
          email,
          phone,
          passwordHash,
          role: "OWNER",
        },
      });
    });

    await createSession(user.id, user.farmId);
    // Best effort and only when email is set up: a failure here must never block a new account.
    if (email) void sendVerificationEmail(db, getMailer(), getAppUrl(), user.id).catch((e: unknown) => console.error("verification email failed:", e instanceof Error ? e.message : e));
    return { ok: true, tenantSlug: slug, redirectTo: "/dashboard" };
  } catch (error) {
    const text = errorText(error);
    if (text.includes("User_email_key")) {
      return { ok: false, errors: { email: "An account with this email already exists. Sign in instead." } };
    }
    if (text.includes("User_phone_key")) {
      return { ok: false, errors: { phone: "An account with this number already exists. Sign in instead." } };
    }
    console.error("registerAction failed:", error);
    return {
      ok: false,
      errors: {},
      formError: "We couldn't create your workspace. Please try again.",
    };
  }
}
