// app/(auth)/register/actions.ts
"use server";

import {
  parseRegisterInput,
  slugifyTenant,
  validateRegistration,
  type RegisterResult,
}X from "@/lib/validation/register";

/**
 * Creates a new tenant workspace and its owner account.
 *
 * Phase 1 only validates and returns the destination. Phase 2 replaces the
 * TODO block with the real persistence layer.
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

  const tenantSlug = slugifyTenant(parsed.organisation);

  // TODO (Phase 2), inside one database transaction:
  //  1. Reject if the email / E.164 phone already exists (uniform error
  //     message to avoid account enumeration).
  //  2. INSERT tenant { slug: tenantSlug, name: parsed.organisation }.
  //  3. INSERT user { tenant_id, role: "owner", password_hash (argon2id) }.
  //  4. Send the verification email, or SMS OTP for phone sign-ups.
  //  5. Issue a session cookie scoped to the tenant.
  // Also add rate limiting and bot protection in front of this action.

  return { ok: true, tenantSlug, redirectTo: "/dashboard" };
}
