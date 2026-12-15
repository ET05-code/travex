-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "postgis";

-- CreateEnum
CREATE TYPE "FarmPlan" AS ENUM ('STARTER', 'PROFESSIONAL', 'ENTERPRISE');

-- CreateEnum
CREATE TYPE "SensorStatus" AS ENUM ('ONLINE', 'OFFLINE', 'LOW_BATTERY', 'FAULT', 'DECOMMISSIONED');

-- CreateEnum
CREATE TYPE "Species" AS ENUM ('CATTLE', 'SHEEP', 'GOAT', 'PIG', 'HORSE', 'CAMEL', 'OTHER');

-- CreateEnum
CREATE TYPE "Sex" AS ENUM ('MALE', 'FEMALE', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "LivestockStatus" AS ENUM ('ACTIVE', 'SOLD', 'DECEASED');

-- CreateEnum
CREATE TYPE "GeofenceType" AS ENUM ('KEEP_IN', 'KEEP_OUT');

-- CreateTable
CREATE TABLE "Farm" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "country" CHAR(2) NOT NULL DEFAULT 'CM',
    "timezone" TEXT NOT NULL DEFAULT 'Africa/Douala',
    "plan" "FarmPlan" NOT NULL DEFAULT 'STARTER',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "Farm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sensor" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farmId" UUID NOT NULL,
    "macAddress" VARCHAR(17) NOT NULL,
    "model" TEXT,
    "firmwareVersion" TEXT,
    "status" "SensorStatus" NOT NULL DEFAULT 'OFFLINE',
    "batteryLevel" SMALLINT,
    "lastPingAt" TIMESTAMPTZ(3),
    "lastLocation" geometry(Point,4326),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "Sensor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Livestock" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farmId" UUID NOT NULL,
    "tagNumber" TEXT NOT NULL,
    "name" TEXT,
    "species" "Species" NOT NULL,
    "breed" TEXT,
    "sex" "Sex" NOT NULL DEFAULT 'UNKNOWN',
    "birthDate" DATE,
    "status" "LivestockStatus" NOT NULL DEFAULT 'ACTIVE',
    "sensorId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "Livestock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LocationHistory" (
    "id" BIGSERIAL NOT NULL,
    "farmId" UUID NOT NULL,
    "livestockId" UUID NOT NULL,
    "sensorId" UUID NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "location" geometry(Point,4326) NOT NULL,
    "accuracyMeters" DOUBLE PRECISION,
    "speedKmh" DOUBLE PRECISION,

CONSTRAINT "LocationHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Geofence" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farmId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "type" "GeofenceType" NOT NULL DEFAULT 'KEEP_IN',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "boundary" geometry(Polygon,4326) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "Geofence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Farm_slug_key" ON "Farm"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Sensor_macAddress_key" ON "Sensor"("macAddress");

-- CreateIndex
CREATE INDEX "Sensor_farmId_status_idx" ON "Sensor"("farmId", "status");

-- CreateIndex
CREATE INDEX "Sensor_farmId_lastPingAt_idx" ON "Sensor"("farmId", "lastPingAt");

-- CreateIndex
CREATE UNIQUE INDEX "Sensor_id_farmId_key" ON "Sensor"("id", "farmId");

-- CreateIndex
CREATE INDEX "Livestock_farmId_species_idx" ON "Livestock"("farmId", "species");

-- CreateIndex
CREATE INDEX "Livestock_farmId_status_idx" ON "Livestock"("farmId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Livestock_farmId_tagNumber_key" ON "Livestock"("farmId", "tagNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Livestock_sensorId_farmId_key" ON "Livestock"("sensorId", "farmId");

-- CreateIndex
CREATE UNIQUE INDEX "Livestock_id_farmId_key" ON "Livestock"("id", "farmId");

-- CreateIndex
CREATE INDEX "LocationHistory_farmId_livestockId_recordedAt_idx" ON "LocationHistory"("farmId", "livestockId", "recordedAt" DESC);

-- CreateIndex
CREATE INDEX "LocationHistory_farmId_recordedAt_idx" ON "LocationHistory"("farmId", "recordedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "LocationHistory_sensorId_recordedAt_key" ON "LocationHistory"("sensorId", "recordedAt");

-- CreateIndex
CREATE INDEX "Geofence_farmId_isActive_idx" ON "Geofence"("farmId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "Geofence_farmId_name_key" ON "Geofence"("farmId", "name");

-- AddForeignKey
ALTER TABLE "Sensor" ADD CONSTRAINT "Sensor_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Livestock" ADD CONSTRAINT "Livestock_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Livestock" ADD CONSTRAINT "Livestock_sensorId_farmId_fkey" FOREIGN KEY ("sensorId", "farmId") REFERENCES "Sensor"("id", "farmId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationHistory" ADD CONSTRAINT "LocationHistory_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationHistory" ADD CONSTRAINT "LocationHistory_livestockId_farmId_fkey" FOREIGN KEY ("livestockId", "farmId") REFERENCES "Livestock"("id", "farmId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationHistory" ADD CONSTRAINT "LocationHistory_sensorId_farmId_fkey" FOREIGN KEY ("sensorId", "farmId") REFERENCES "Sensor"("id", "farmId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Geofence" ADD CONSTRAINT "Geofence_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
