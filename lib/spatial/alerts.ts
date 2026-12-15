import type { GeofenceType } from "@prisma/client";
import { assertUuid, type Db, type LngLat } from "@/lib/spatial/geo";

/**
 * Persistent geofence alerts: one row per (animal, fence) pair, opened when
 * the animal's latest position breaks the fence rule and resolved when it
 * returns. The unique key on (livestockId, geofenceId) guarantees at most one
 * OPEN alert per pair, however many fixes arrive.
 */

export interface AlertSyncResult {
  /** Alerts that opened (or re-opened) because of this fix. */
  opened: number;
  /** Alerts that closed because the animal is back in compliance. */
  resolved: number;
}

/**
 * Brings one animal's alerts in line with its LATEST position.
 * `breachedFenceIds` are the active fences that position currently breaks
 * (see findBreaches). Call it only for the newest fix, so a late, buffered
 * fix from hours ago cannot resolve or reopen anything.
 */
export async function syncAlerts(
  db: Db,
  farmId: string,
  livestockId: string,
  at: Date,
  point: LngLat,
  breachedFenceIds: readonly string[],
): Promise<AlertSyncResult> {
  assertUuid(farmId, "farmId");
  assertUuid(livestockId, "livestockId");
  const ids = [...breachedFenceIds];
  ids.forEach((id) => assertUuid(id, "geofenceId"));

  const rows = await db.$queryRaw<Array<{ opened: number; resolved: number }>>`
    WITH breached AS (
      SELECT b.id::uuid AS id FROM unnest(${ids}::text[]) AS b(id)
    ),
    newly AS (
      SELECT count(*)::int AS n
      FROM breached b
      LEFT JOIN "GeofenceAlert" a
        ON a."livestockId" = ${livestockId}::uuid AND a."geofenceId" = b.id
      WHERE a."id" IS NULL OR a."status" = 'RESOLVED'
    ),
    upserted AS (
      INSERT INTO "GeofenceAlert"
        ("farmId", "geofenceId", "livestockId", "status", "episodes", "openedAt", "lastSeenAt", "resolvedAt", "location")
      SELECT ${farmId}::uuid, b.id, ${livestockId}::uuid, 'OPEN'::"AlertStatus", 1,
             ${at}::timestamptz, ${at}::timestamptz, NULL,
             ST_SetSRID(ST_MakePoint(${point.lng}::float8, ${point.lat}::float8), 4326)
      FROM breached b
      ON CONFLICT ("livestockId", "geofenceId") DO UPDATE SET
        "status"     = 'OPEN',
        "episodes"   = CASE WHEN "GeofenceAlert"."status" = 'RESOLVED'
                            THEN "GeofenceAlert"."episodes" + 1 ELSE "GeofenceAlert"."episodes" END,
        "openedAt"   = CASE WHEN "GeofenceAlert"."status" = 'RESOLVED'
                            THEN EXCLUDED."openedAt" ELSE "GeofenceAlert"."openedAt" END,
        "lastSeenAt" = EXCLUDED."lastSeenAt",
        "resolvedAt" = NULL,
        "location"   = EXCLUDED."location"
      RETURNING "id"
    ),
    closed AS (
      UPDATE "GeofenceAlert" a
      SET "status" = 'RESOLVED', "resolvedAt" = ${at}::timestamptz
      WHERE a."farmId" = ${farmId}::uuid
        AND a."livestockId" = ${livestockId}::uuid
        AND a."status" = 'OPEN'
        AND NOT (a."geofenceId" = ANY (SELECT id FROM breached))
      RETURNING a."id"
    )
    SELECT (SELECT n FROM newly) AS "opened",
           (SELECT count(*) FROM closed)::int AS "resolved"`;

  const row = rows[0];
  return { opened: row?.opened ?? 0, resolved: row?.resolved ?? 0 };
}

export interface AlertRow {
  id: string;
  status: "OPEN" | "RESOLVED";
  episodes: number;
  openedAt: Date;
  lastSeenAt: Date;
  resolvedAt: Date | null;
  geofenceId: string;
  geofenceName: string;
  geofenceType: GeofenceType;
  livestockId: string;
  tagNumber: string;
  animalName: string | null;
  lng: number;
  lat: number;
}

/** Newest-first alert feed for one farm. */
export async function listAlerts(
  db: Db,
  farmId: string,
  options: { status?: "OPEN" | "RESOLVED"; limit?: number } = {},
): Promise<AlertRow[]> {
  assertUuid(farmId, "farmId");
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 100), 1), 500);
  const status = options.status ?? null;

  return db.$queryRaw<AlertRow[]>`
    SELECT a."id", a."status"::text AS "status", a."episodes", a."openedAt", a."lastSeenAt", a."resolvedAt",
           g."id" AS "geofenceId", g."name" AS "geofenceName", g."type" AS "geofenceType",
           l."id" AS "livestockId", l."tagNumber", l."name" AS "animalName",
           ST_X(a."location") AS "lng", ST_Y(a."location") AS "lat"
    FROM "GeofenceAlert" a
    JOIN "Geofence" g ON g."id" = a."geofenceId" AND g."farmId" = a."farmId"
    JOIN "Livestock" l ON l."id" = a."livestockId" AND l."farmId" = a."farmId"
    WHERE a."farmId" = ${farmId}::uuid
      AND (${status}::text IS NULL OR a."status"::text = ${status}::text)
    ORDER BY a."lastSeenAt" DESC
    LIMIT ${limit}`;
}

/**
 * Re-evaluates EVERY located animal on the farm against the current fences.
 * Call it after a fence is created, edited, activated or deactivated: without
 * it, an animal that is already outside a brand-new keep-in fence would show
 * no alert until its tracker next reported.
 */
export async function reconcileAlerts(db: Db, farmId: string): Promise<AlertSyncResult> {
  assertUuid(farmId, "farmId");
  const rows = await db.$queryRaw<Array<{ opened: number; resolved: number }>>`
    WITH current AS (
      SELECT l."id" AS livestock_id, g."id" AS geofence_id, s."lastLocation" AS loc,
             COALESCE(s."lastPingAt", now()) AS at
      FROM "Livestock" l
      JOIN "Sensor" s ON s."id" = l."sensorId" AND s."farmId" = l."farmId"
      JOIN "Geofence" g ON g."farmId" = l."farmId" AND g."isActive"
      WHERE l."farmId" = ${farmId}::uuid
        AND l."status" = 'ACTIVE'
        AND s."lastLocation" IS NOT NULL
        AND (
          (g."type" = 'KEEP_IN'  AND NOT ST_Covers(g."boundary", s."lastLocation")) OR
          (g."type" = 'KEEP_OUT' AND ST_Covers(g."boundary", s."lastLocation"))
        )
    ),
    newly AS (
      SELECT count(*)::int AS n
      FROM current c
      LEFT JOIN "GeofenceAlert" a ON a."livestockId" = c.livestock_id AND a."geofenceId" = c.geofence_id
      WHERE a."id" IS NULL OR a."status" = 'RESOLVED'
    ),
    upserted AS (
      INSERT INTO "GeofenceAlert"
        ("farmId", "geofenceId", "livestockId", "status", "episodes", "openedAt", "lastSeenAt", "resolvedAt", "location")
      SELECT ${farmId}::uuid, c.geofence_id, c.livestock_id, 'OPEN'::"AlertStatus", 1, c.at, c.at, NULL, c.loc
      FROM current c
      ON CONFLICT ("livestockId", "geofenceId") DO UPDATE SET
        "status"     = 'OPEN',
        "episodes"   = CASE WHEN "GeofenceAlert"."status" = 'RESOLVED'
                            THEN "GeofenceAlert"."episodes" + 1 ELSE "GeofenceAlert"."episodes" END,
        "openedAt"   = CASE WHEN "GeofenceAlert"."status" = 'RESOLVED'
                            THEN EXCLUDED."openedAt" ELSE "GeofenceAlert"."openedAt" END,
        "lastSeenAt" = EXCLUDED."lastSeenAt",
        "resolvedAt" = NULL,
        "location"   = EXCLUDED."location"
      RETURNING "id"
    ),
    closed AS (
      UPDATE "GeofenceAlert" a
      SET "status" = 'RESOLVED', "resolvedAt" = now()
      WHERE a."farmId" = ${farmId}::uuid
        AND a."status" = 'OPEN'
        AND NOT EXISTS (
          SELECT 1 FROM current c
          WHERE c.livestock_id = a."livestockId" AND c.geofence_id = a."geofenceId"
        )
      RETURNING a."id"
    )
    SELECT (SELECT n FROM newly) AS "opened", (SELECT count(*) FROM closed)::int AS "resolved"`;
  const row = rows[0];
  return { opened: row?.opened ?? 0, resolved: row?.resolved ?? 0 };
}
