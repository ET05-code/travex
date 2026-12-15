-- Integrity rules for accounts that Prisma's schema language cannot express.
-- Prisma ignores CHECK constraints when diffing, so these never cause drift.

-- User: every account can sign in somehow, email is stored normalised, phone is E.164.
ALTER TABLE "User"
  ADD CONSTRAINT "User_contact_required_chk"
    CHECK ("email" IS NOT NULL OR "phone" IS NOT NULL),
  ADD CONSTRAINT "User_email_format_chk"
    CHECK ("email" IS NULL OR ("email" = lower("email") AND "email" ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]{2,}$')),
  ADD CONSTRAINT "User_phone_e164_chk"
    CHECK ("phone" IS NULL OR "phone" ~ '^[+][1-9][0-9]{6,14}$');

-- Session: a session must expire after it was created.
ALTER TABLE "Session"
  ADD CONSTRAINT "Session_expiry_chk"
    CHECK ("expiresAt" > "createdAt");
