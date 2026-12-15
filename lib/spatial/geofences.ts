import { Prisma, type GeofenceType } from "@prisma/client";
import {
  assertLngLat,
  assertUuid,
  parsePolygon,
  SpatialInputError,
  violatesConstraint,
  type Db,
  type GeoJSONPolygon,
  type LngLat,
} from "@/lib/spatial/geo";

/**
 * Geofences live in a table with a required PostGIS column, so Prisma Client
 * cannot create or update them. These functions are the supported write path.
 *
 * Tenant rule: every function takes `farmId` and puts it in the WHERE clause
 * (or the INSERT). Callers pass `session.tenant.id`, never an id from the
 * request body.
 */

export interface Geofence {
  id: string;
  farmId: string;
  name: string;
  description: string | null;
  type: GeofenceType;
  isActive: boolean;
  boundary: GeoJSONPolygon;
  /** Surface area on the WGS 84 ellipsoid, in hectares. */
  areaHectares: number;
  createdAt: Date;
  updatedAt: Date;
}

interface GeofenceRow {
  id: string;
  farmId: string;
  name: string;
  description: string | null;
  type: GeofenceType;
  isActive: boolean;
  boundaryJson: string;
  areaHectares: number;
  createdAt: Date;
  updatedAt: Date;
}

const GEOFENCE_COLUMNS = Prisma.sql`
  "id", "farmId", "name", "description", "type", "isActive",
  ST_AsGeoJSON("boundary", 7)::text AS "boundaryJson",
  (ST_Area("boundary"::geography) / 10000.0)::float8 AS "areaHectares",
  "createdAt", "updatedAt"`;

function toGeofence(row: GeofenceRow): Geofence {
  const { boundaryJson, ...rest } = row;
  return { ...rest, boundary: parsePolygon(JSON.parse(boundaryJson)) };
}

function boundaryExpression(boundary: GeoJSONPolygon): Prisma.Sql {
  return Prisma.sql`ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(boundary)}::text), 4326)`;
}

function translateWriteError(error: unknown): never {
  if (violatesConstraint(error, "Geofence_boundary_valid_chk")) {
    throw new SpatialInputError(
      "The boundary is not a valid polygon (it may cross itself or be empty).",
    );
  }
  if (violatesConstraint(error, "Geofence_farmId_name_key")) {
    throw new SpatialInputError("A geofence with this name already exists on this farm.");
  }
  throw error;
}

export interface CreateGeofenceInput {
  name: string;
  description?: string | null;
  type?: GeofenceType;
  isActive?: boolean;
  boundary: unknown;
}

export async function createGeofence(
  db: Db,
  farmId: string,
  input: CreateGeofenceInput,
): Promise<Geofence> {
  assertUuid(farmId, "farmId");
  const name = input.name.trim();
  if (name.length === 0) throw new SpatialInputError("Geofence name is required.");
  const boundary = parsePolygon(input.boundary);

  try {
    const rows = await db.$queryRaw<GeofenceRow[]>`
      INSERT INTO "Geofence" ("farmId", "name", "description", "type", "isActive", "boundary")
      VALUES (
        ${farmId}::uuid,
        ${name},
        ${input.description ?? null},
        ${input.type ?? "KEEP_IN"}::"GeofenceType",
        ${input.isActive ?? true},
        ${boundaryExpression(boundary)}
      )
      RETURNING ${GEOFENCE_COLUMNS}`;
    const row = rows[0];
    if (!row) throw new Error("Geofence insert returned no row.");
    return toGeofence(row);
  } catch (error) {
    return translateWriteError(error);
  }
}

export async function listGeofences(
  db: Db,
  farmId: string,
  options: { activeOnly?: boolean } = {},
): Promise<Geofence[]> {
  assertUuid(farmId, "farmId");
  const rows = await db.$queryRaw<GeofenceRow[]>`
    SELECT ${GEOFENCE_COLUMNS}
    FROM "Geofence"
    WHERE "farmId" = ${farmId}::uuid
      ${options.activeOnly ? Prisma.sql`AND "isActive"` : Prisma.empty}
    ORDER BY "name"`;
  return rows.map(toGeofence);
}

export interface UpdateGeofenceInput {
  name?: string;
  description?: string | null;
  type?: GeofenceType;
  isActive?: boolean;
  boundary?: unknown;
}

/** Returns the updated fence, or null when it does not exist on THIS farm. */
export async function updateGeofence(
  db: Db,
  farmId: string,
  geofenceId: string,
  patch: UpdateGeofenceInput,
): Promise<Geofence | null> {
  assertUuid(farmId, "farmId");
  assertUuid(geofenceId, "geofenceId");

  // Raw SQL bypasses Prisma's @updatedAt, so the timestamp is set here.
  const sets: Prisma.Sql[] = [Prisma.sql`"updatedAt" = now()`];
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (name.length === 0) throw new SpatialInputError("Geofence name is required.");
    sets.push(Prisma.sql`"name" = ${name}`);
  }
  if (patch.description !== undefined) {
    sets.push(Prisma.sql`"description" = ${patch.description}`);
  }
  if (patch.type !== undefined) {
    sets.push(Prisma.sql`"type" = ${patch.type}::"GeofenceType"`);
  }
  if (patch.isActive !== undefined) {
    sets.push(Prisma.sql`"isActive" = ${patch.isActive}`);
  }
  if (patch.boundary !== undefined) {
    sets.push(Prisma.sql`"boundary" = ${boundaryExpression(parsePolygon(patch.boundary))}`);
  }

  try {
    const rows = await db.$queryRaw<GeofenceRow[]>`
      UPDATE "Geofence"
      SET ${Prisma.join(sets)}
      WHERE "id" = ${geofenceId}::uuid AND "farmId" = ${farmId}::uuid
      RETURNING ${GEOFENCE_COLUMNS}`;
    const row = rows[0];
    return row ? toGeofence(row) : null;
  } catch (error) {
    return translateWriteError(error);
  }
}

/** Returns true when a fence was deleted from THIS farm. */
export async function deleteGeofence(
  db: Db,
  farmId: string,
  geofenceId: string,
): Promise<boolean> {
  assertUuid(farmId, "farmId");
  assertUuid(geofenceId, "geofenceId");
  const deleted = await db.$executeRaw`
    DELETE FROM "Geofence"
    WHERE "id" = ${geofenceId}::uuid AND "farmId" = ${farmId}::uuid`;
  return deleted > 0;
}

export interface FenceHit {
  id: string;
  name: string;
  type: GeofenceType;
}

/**
 * Active fences whose boundary contains the point (boundary counts as inside).
 * `ST_Covers(boundary, point)` is index-assisted by the GiST index on
 * "Geofence"."boundary".
 */
export async function findGeofencesContaining(
  db: Db,
  farmId: string,
  point: LngLat,
): Promise<FenceHit[]> {
  assertUuid(farmId, "farmId");
  assertLngLat(point);
  return db.$queryRaw<FenceHit[]>`
    SELECT "id", "name", "type"
    FROM "Geofence"
    WHERE "farmId" = ${farmId}::uuid
      AND "isActive"
      AND ST_Covers("boundary", ST_SetSRID(ST_MakePoint(${point.lng}::float8, ${point.lat}::float8), 4326))
    ORDER BY "name"`;
}

/**
 * Active fences the point currently BREACHES:
 *  - KEEP_IN  fences the point is outside of
 *  - KEEP_OUT fences the point is inside of
 */
export async function findBreaches(
  db: Db,
  farmId: string,
  point: LngLat,
): Promise<FenceHit[]> {
  assertUuid(farmId, "farmId");
  assertLngLat(point);
  return db.$queryRaw<FenceHit[]>`
    WITH pt AS (
      SELECT ST_SetSRID(ST_MakePoint(${point.lng}::float8, ${point.lat}::float8), 4326) AS geom
    )
    SELECT g."id", g."name", g."type"
    FROM "Geofence" g, pt
    WHERE g."farmId" = ${farmId}::uuid
      AND g."isActive"
      AND (
        (g."type" = 'KEEP_IN'  AND NOT ST_Covers(g."boundary", pt.geom)) OR
        (g."type" = 'KEEP_OUT' AND ST_Covers(g."boundary", pt.geom))
      )
    ORDER BY g."name"`;
}
