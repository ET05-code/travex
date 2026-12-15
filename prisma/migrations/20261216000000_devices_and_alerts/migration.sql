-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('OPEN', 'RESOLVED');

-- AlterTable
ALTER TABLE "Sensor" ADD COLUMN     "apiKeyCreatedAt" TIMESTAMPTZ(3),
ADD COLUMN     "apiKeyHash" VARCHAR(64),
ADD COLUMN     "apiKeyPrefix" VARCHAR(16);

-- CreateTable
CREATE TABLE "GeofenceAlert" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farmId" UUID NOT NULL,
    "geofenceId" UUID NOT NULL,
    "livestockId" UUID NOT NULL,
    "status" "AlertStatus" NOT NULL DEFAULT 'OPEN',
    "episodes" INTEGER NOT NULL DEFAULT 1,
    "openedAt" TIMESTAMPTZ(3) NOT NULL,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL,
    "resolvedAt" TIMESTAMPTZ(3),
    "location" geometry(Point,4326) NOT NULL,

    CONSTRAINT "GeofenceAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GeofenceAlert_farmId_status_lastSeenAt_idx" ON "GeofenceAlert"("farmId", "status", "lastSeenAt" DESC);

-- CreateIndex
CREATE INDEX "GeofenceAlert_geofenceId_idx" ON "GeofenceAlert"("geofenceId");

-- CreateIndex
CREATE UNIQUE INDEX "GeofenceAlert_livestockId_geofenceId_key" ON "GeofenceAlert"("livestockId", "geofenceId");

-- CreateIndex
CREATE UNIQUE INDEX "Geofence_id_farmId_key" ON "Geofence"("id", "farmId");

-- CreateIndex
CREATE UNIQUE INDEX "Sensor_apiKeyHash_key" ON "Sensor"("apiKeyHash");

-- AddForeignKey
ALTER TABLE "GeofenceAlert" ADD CONSTRAINT "GeofenceAlert_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeofenceAlert" ADD CONSTRAINT "GeofenceAlert_geofenceId_farmId_fkey" FOREIGN KEY ("geofenceId", "farmId") REFERENCES "Geofence"("id", "farmId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeofenceAlert" ADD CONSTRAINT "GeofenceAlert_livestockId_farmId_fkey" FOREIGN KEY ("livestockId", "farmId") REFERENCES "Livestock"("id", "farmId") ON DELETE CASCADE ON UPDATE CASCADE;
