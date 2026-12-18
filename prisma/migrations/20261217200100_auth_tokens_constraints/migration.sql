-- Rules Prisma cannot express. (Prisma's drift check ignores CHECK constraints.)

ALTER TABLE "AuthToken" ADD CONSTRAINT "AuthToken_hash_shape_chk" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "AuthToken" ADD CONSTRAINT "AuthToken_lifetime_chk" CHECK ("expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + interval '7 days');
ALTER TABLE "AuthToken" ADD CONSTRAINT "AuthToken_used_after_created_chk" CHECK ("usedAt" IS NULL OR "usedAt" >= "createdAt");
