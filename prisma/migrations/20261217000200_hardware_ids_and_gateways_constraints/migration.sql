-- Not expressible in schema.prisma, so kept in a separate migration (Prisma ignores CHECKs when diffing).

-- Stored hardware ids are upper case: a MAC, a 16-hex DevEUI, or an IMEI/serial of 4-32 safe characters.
-- (Every previously valid MAC still satisfies this.)
ALTER TABLE "Sensor" DROP CONSTRAINT "Sensor_macAddress_format_chk";
ALTER TABLE "Sensor"
  ADD CONSTRAINT "Sensor_macAddress_format_chk"
    CHECK ("macAddress" ~ '^[A-Z0-9][A-Z0-9._:-]{3,31}$');

ALTER TABLE "GatewayKey"
  ADD CONSTRAINT "GatewayKey_keyHash_format_chk" CHECK ("keyHash" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "GatewayKey_name_not_blank_chk" CHECK (btrim("name") <> ''),
  ADD CONSTRAINT "GatewayKey_revoked_after_created_chk" CHECK ("revokedAt" IS NULL OR "revokedAt" >= "createdAt");
