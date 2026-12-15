-- Integrity rules that Prisma's schema language cannot express.
-- Prisma ignores CHECK constraints when diffing, so these never cause drift.

-- Sensor: an API key hash is a SHA-256 digest in lower-case hex, and a key always has a prefix and a date.
ALTER TABLE "Sensor"
  ADD CONSTRAINT "Sensor_apiKeyHash_format_chk"
    CHECK ("apiKeyHash" IS NULL OR "apiKeyHash" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "Sensor_apiKey_complete_chk"
    CHECK (("apiKeyHash" IS NULL) = ("apiKeyPrefix" IS NULL) AND ("apiKeyHash" IS NULL) = ("apiKeyCreatedAt" IS NULL));

-- GeofenceAlert: only resolved alerts have a resolution time; an alert has happened at least once.
ALTER TABLE "GeofenceAlert"
  ADD CONSTRAINT "GeofenceAlert_status_resolved_chk"
    CHECK (("status" = 'OPEN' AND "resolvedAt" IS NULL) OR ("status" = 'RESOLVED' AND "resolvedAt" IS NOT NULL)),
  ADD CONSTRAINT "GeofenceAlert_episodes_chk"
    CHECK ("episodes" >= 1);
