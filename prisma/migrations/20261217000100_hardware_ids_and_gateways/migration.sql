-- CreateEnum
CREATE TYPE "GatewayKind" AS ENUM ('TRACCAR', 'CHIRPSTACK');

-- A hardware id may now be a MAC, a DevEUI or an IMEI/serial, so the column is wider ...
ALTER TABLE "Sensor" ALTER COLUMN "macAddress" TYPE VARCHAR(32);

-- ... and unique per farm instead of across all farms.
DROP INDEX "Sensor_macAddress_key";
CREATE UNIQUE INDEX "Sensor_farmId_macAddress_key" ON "Sensor"("farmId", "macAddress");

-- CreateTable
CREATE TABLE "GatewayKey" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farmId" UUID NOT NULL,
    "kind" "GatewayKind" NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "keyHash" VARCHAR(64) NOT NULL,
    "keyPrefix" VARCHAR(16) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "GatewayKey_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GatewayKey_keyHash_key" ON "GatewayKey"("keyHash");

-- CreateIndex
CREATE INDEX "GatewayKey_farmId_createdAt_idx" ON "GatewayKey"("farmId", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "GatewayKey" ADD CONSTRAINT "GatewayKey_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;
