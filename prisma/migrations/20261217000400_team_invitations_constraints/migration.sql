-- Rules Prisma cannot express. Kept in a separate migration, as with the other tables.

-- Nobody can be invited as OWNER: a farm has the owner who created it.
ALTER TABLE "Invitation"
  ADD CONSTRAINT "Invitation_role_not_owner_chk" CHECK ("role" <> 'OWNER');

-- The token is a SHA-256 in lower-case hex.
ALTER TABLE "Invitation"
  ADD CONSTRAINT "Invitation_tokenHash_format_chk" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$');

-- Addresses are stored lower-cased and trimmed, and look like an address.
ALTER TABLE "Invitation"
  ADD CONSTRAINT "Invitation_email_format_chk"
  CHECK ("email" = lower(btrim("email")) AND "email" ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');

-- An invitation ends exactly one way, and expires after it was created.
ALTER TABLE "Invitation"
  ADD CONSTRAINT "Invitation_single_outcome_chk" CHECK ("acceptedAt" IS NULL OR "revokedAt" IS NULL);
ALTER TABLE "Invitation"
  ADD CONSTRAINT "Invitation_expiry_after_creation_chk" CHECK ("expiresAt" > "createdAt");
