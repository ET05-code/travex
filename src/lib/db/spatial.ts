// src/lib/db/spatial.ts

import type { GeofenceType } from "@prisma/client";
import { prisma } from "./prisma";

export interface GeoPoint {
  /** Decimal degrees, -180..180 (PostGIS X). */
  longitude: number;
  /** Decimal degrees, -90..90 (PostGIS Y). */
  latitude: number;
}

export interface InsertLocationInput {
  farmId: string;
  livestockId: string;
  sensorId?: string | null;
  point: GeoPoint;
  recordedAt: Date;
  accuracyM?: number | null;
  speedMps?: number | null;
  headingDeg?: number | null;
}

export interface GeofenceHit {
  id: string;
  name: string;
  type: GeofenceType;
}

export interface LivestockOutsideFence {
  livestockId: string;
  recordedAt: Date;
  longitude: number;
  latitude: number;
}

function assertValidPoint({ longitude, latitude }: GeoPoint): void {
  if (
    !Number.isFinite(longitude) ||
    !Number.isFinite(latitude) ||
    longitude < -180 ||
    longitude > 180 ||
    latitude < -90 ||
    latitude > 90
  ) {
    throw new RangeError(`Invalid coordinates: lon=${longitude}, lat=${latitude}`);
  }
}

/**
 * Insert a GPS fix. `farmId` MUST come from the authenticated session or the
 * resolved sensor record, never from the device payload.
 */
export async function insertLocation(input: InsertLocationInput): Promise<void> {
  assertValidPoint(input.point);

  await prisma.$executeRaw`
    INSERT INTO "location_history"
      ("farm_id", "livestock_id", "sensor_id", "location",
       "accuracy_m", "speed_mps", "heading_deg", "recorded_at")
    VALUES (
      ${input.farmId}::uuid,
      ${input.livestockId}::uuid,
      ${input.sensorId ?? null}::uuid,
      ST_SetSRID(ST_MakePoint(${input.point.longitude}::float8, ${input.point.latitude}::float8), 4326),
      ${input.accuracyM ?? null}::float8,
      ${input.speedMps ?? null}::float8,
      ${input.headingDeg ?? null}::float8,
      ${input.recordedAt}::timestamptz
    )
  `;
}

/** Active geofences (within one farm) that contain the given point. */
export async function findContainingGeofences(
  farmId: string,
  point: GeoPoint,
): Promise<GeofenceHit[]> {
  assertValidPoint(point);

  return prisma.$queryRaw<GeofenceHit[]>`
    SELECT g."id", g."name", g."type"::text AS "type"
    FROM "geofences" g
    WHERE g."farm_id" = ${farmId}::uuid
      AND g."is_active" = true
      AND ST_Covers(
        g."boundary",
        ST_SetSRID(ST_MakePoint(${point.longitude}::float8, ${point.latitude}::float8), 4326)
      )
  `;
}

/**
 * Animals whose latest fix lies outside every active INCLUSION geofence.
 * Returns nothing if the farm has no active inclusion geofence.
 */
export async function findLivestockOutsideInclusionFences(
  farmId: string,
): Promise<LivestockOutsideFence[]> {
  return prisma.$queryRaw<LivestockOutsideFence[]>`
    WITH latest AS (
      SELECT DISTINCT ON (lh."livestock_id")
        lh."livestock_id", lh."location", lh."recorded_at"
      FROM "location_history" lh
      WHERE lh."farm_id" = ${farmId}::uuid
      ORDER BY lh."livestock_id", lh."recorded_at" DESC
    )
    SELECT
      l."livestock_id"      AS "livestockId",
      l."recorded_at"       AS "recordedAt",
      ST_X(l."location")    AS "longitude",
      ST_Y(l."location")    AS "latitude"
    FROM latest l
    WHERE EXISTS (
        SELECT 1 FROM "geofences" g
        WHERE g."farm_id" = ${farmId}::uuid
          AND g."is_active" = true
          AND g."type" = 'INCLUSION'
      )
      AND NOT EXISTS (
        SELECT 1 FROM "geofences" g
        WHERE g."farm_id" = ${farmId}::uuid
          AND g."is_active" = true
          AND g."type" = 'INCLUSION'
          AND ST_Covers(g."boundary", l."location")
      )
  `;
}
