-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "postgis";

-- CreateEnum
CREATE TYPE "SensorStatus" AS ENUM ('PROVISIONED', 'ACTIVE', 'OFFLINE', 'MAINTENANCE', 'DECOMMISSIONED');

-- CreateEnum
CREATE TYPE "Species" AS ENUM ('CATTLE', 'SHEEP', 'GOAT', 'PIG', 'HORSE', 'OTHER');

-- CreateEnum
CREATE TYPE "LivestockStatus" AS ENUM ('ACTIVE', 'QUARANTINED', 'SOLD', 'DECEASED');

-- CreateEnum
CREATE TYPE "GeofenceType" AS ENUM ('INCLUSION', 'EXCLUSION');

-- CreateTable
CREATE TABLE "farms" (
    "id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'Africa/Douala',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "farms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sensors" (
    "id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "mac_address" VARCHAR(17) NOT NULL,
    "firmware_version" VARCHAR(32),
    "battery_level" SMALLINT,
    "status" "SensorStatus" NOT NULL DEFAULT 'PROVISIONED',
    "last_ping_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sensors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "livestock" (
    "id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "sensor_id" UUID,
    "tag_number" VARCHAR(50) NOT NULL,
    "name" VARCHAR(120),
    "species" "Species" NOT NULL,
    "breed" VARCHAR(120),
    "date_of_birth" DATE,
    "status" "LivestockStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "livestock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "location_history" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "livestock_id" UUID NOT NULL,
    "sensor_id" UUID,
    "location" geometry(Point, 4326) NOT NULL,
    "accuracy_m" DOUBLE PRECISION,
    "speed_mps" DOUBLE PRECISION,
    "heading_deg" DOUBLE PRECISION,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "location_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "geofences" (
    "id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "type" "GeofenceType" NOT NULL DEFAULT 'INCLUSION',
    "boundary" geometry(Polygon, 4326) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "geofences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "farms_slug_key" ON "farms"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "sensors_mac_address_key" ON "sensors"("mac_address");

-- CreateIndex
CREATE INDEX "sensors_farm_id_status_idx" ON "sensors"("farm_id", "status");

-- CreateIndex
CREATE INDEX "sensors_farm_id_last_ping_at_idx" ON "sensors"("farm_id", "last_ping_at");

-- CreateIndex
CREATE UNIQUE INDEX "livestock_sensor_id_key" ON "livestock"("sensor_id");

-- CreateIndex
CREATE INDEX "livestock_farm_id_status_idx" ON "livestock"("farm_id", "status");

-- CreateIndex
CREATE INDEX "livestock_farm_id_species_idx" ON "livestock"("farm_id", "species");

-- CreateIndex
CREATE UNIQUE INDEX "livestock_farm_id_tag_number_key" ON "livestock"("farm_id", "tag_number");

-- CreateIndex
CREATE UNIQUE INDEX "livestock_id_farm_id_key" ON "livestock"("id", "farm_id");

-- CreateIndex
CREATE INDEX "location_history_farm_id_livestock_id_recorded_at_idx" ON "location_history"("farm_id", "livestock_id", "recorded_at" DESC);

-- CreateIndex
CREATE INDEX "location_history_farm_id_recorded_at_idx" ON "location_history"("farm_id", "recorded_at" DESC);

-- CreateIndex
CREATE INDEX "geofences_farm_id_is_active_idx" ON "geofences"("farm_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "geofences_farm_id_name_key" ON "geofences"("farm_id", "name");

-- AddForeignKey
ALTER TABLE "sensors" ADD CONSTRAINT "sensors_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "livestock" ADD CONSTRAINT "livestock_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "livestock" ADD CONSTRAINT "livestock_sensor_id_fkey" FOREIGN KEY ("sensor_id") REFERENCES "sensors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "location_history" ADD CONSTRAINT "location_history_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "location_history" ADD CONSTRAINT "location_history_livestock_id_farm_id_fkey" FOREIGN KEY ("livestock_id", "farm_id") REFERENCES "livestock"("id", "farm_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "location_history" ADD CONSTRAINT "location_history_sensor_id_fkey" FOREIGN KEY ("sensor_id") REFERENCES "sensors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "geofences" ADD CONSTRAINT "geofences_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
