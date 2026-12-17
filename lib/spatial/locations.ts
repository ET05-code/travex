import { Prisma, type LivestockStatus, type SensorStatus, type Species } from "@prisma/client";
import {
  assertBoundingBox,
  assertLngLat,
  assertUuid,
  SpatialInputError,
  type BoundingBox,
  type Db,
} from "@/lib/spatial/geo";
import { findBreaches, type FenceHit } from "@/lib/spatial/geofences";
import { syncAlerts } from "@/lib/spatial/alerts";
import { OFFLINE_AFTER_MINUTES } from "@/lib/devices/status";

/** Battery percentage at or below which a unit counts as "low battery". */
export const LOW_BATTERY_THRESHOLD = 20;

export interface GpsFix {
  /** UUID of the reporting sensor. */
  sensorId: string;
  /** Device clock. Together with sensorId it makes ingestion idempotent. */
  recordedAt: Date;
  lng: number;
  lat: number;
  accuracyMeters?: number | null;
  speedKmh?: number | null;
  /** Battery percentage reported alongside the fix, if any. */
  batteryLevel?: number | null;
}

export type IngestStatus =
  /** Stored. */
  | "inserted"
  /** Same sensor + timestamp already stored; nothing changed. */
  | "duplicate"
  /** The sensor exists on this farm but no animal wears it, so the fix was dropped. */
  | "unassigned";

export interface IngestResult {
  status: IngestStatus;
  /** Fences this position breaches. Empty unless the fix was stored. */
  breaches: FenceHit[];
  /** Alerts opened or re-opened by this fix (only the newest fix of a sensor changes alerts). */
  alertsOpened: number;
  /** Alerts closed because the animal is back inside its rules. */
  alertsResolved: number;
}

function assertOptionalNonNegative(value: number | null | undefined, label: string): void {
  if (value != null && !(Number.isFinite(value) && value >= 0)) {
    throw new SpatialInputError(`${label} must be a non-negative number.`);
  }
}

/**
 * Stores one GPS fix and refreshes the sensor's "latest" columns in a SINGLE
 * statement (data-modifying CTEs), so either both happen or neither does.
 *
 * A sensor that no animal wears still reports in: its "latest" columns are
 * refreshed (so the Devices page shows it alive) but the fix itself is not stored.
 *
 * Tenant safety: the animal is looked up by (sensorId, farmId). A sensor id
 * that belongs to another farm matches nothing, so nothing is written, and the
 * composite foreign keys in the schema would reject it anyway.
 */
export async function recordLocation(
  db: Db,
  farmId: string,
  fix: GpsFix,
): Promise<IngestResult> {
  assertUuid(farmId, "farmId");
  assertUuid(fix.sensorId, "sensorId");
  assertLngLat({ lng: fix.lng, lat: fix.lat });
  if (Number.isNaN(fix.recordedAt.getTime())) {
    throw new SpatialInputError("recordedAt must be a valid date.");
  }
  assertOptionalNonNegative(fix.accuracyMeters, "accuracyMeters");
  assertOptionalNonNegative(fix.speedKmh, "speedKmh");
  if (
    fix.batteryLevel != null &&
    !(Number.isInteger(fix.batteryLevel) && fix.batteryLevel >= 0 && fix.batteryLevel <= 100)
  ) {
    throw new SpatialInputError("batteryLevel must be an integer from 0 to 100.");
  }

  const rows = await db.$queryRaw<Array<{ assigned: number; inserted: number; latest: number; livestockId: string | null }>>`
    WITH fix AS (
      SELECT ST_SetSRID(ST_MakePoint(${fix.lng}::float8, ${fix.lat}::float8), 4326) AS geom
    ),
    target AS (
      SELECT l."id" AS livestock_id
      FROM "Livestock" l
      WHERE l."sensorId" = ${fix.sensorId}::uuid AND l."farmId" = ${farmId}::uuid
    ),
    ins AS (
      INSERT INTO "LocationHistory"
        ("farmId", "livestockId", "sensorId", "recordedAt", "location", "accuracyMeters", "speedKmh")
      SELECT ${farmId}::uuid, target.livestock_id, ${fix.sensorId}::uuid,
             ${fix.recordedAt}::timestamptz, fix.geom,
             ${fix.accuracyMeters ?? null}::float8, ${fix.speedKmh ?? null}::float8
      FROM target, fix
      ON CONFLICT ("sensorId", "recordedAt") DO NOTHING
      RETURNING "id"
    ),
    upd AS (
      UPDATE "Sensor" s
      SET "lastLocation" = (SELECT geom FROM fix),
          "lastPingAt"   = ${fix.recordedAt}::timestamptz,
          "batteryLevel" = COALESCE(${fix.batteryLevel ?? null}::smallint, s."batteryLevel"),
          "status" = CASE
            WHEN s."status" IN ('FAULT', 'DECOMMISSIONED') THEN s."status"
            WHEN COALESCE(${fix.batteryLevel ?? null}::smallint, s."batteryLevel") <= ${LOW_BATTERY_THRESHOLD}
              THEN 'LOW_BATTERY'::"SensorStatus"
            ELSE 'ONLINE'::"SensorStatus"
          END,
          "updatedAt" = now()
      WHERE s."id" = ${fix.sensorId}::uuid
        AND s."farmId" = ${farmId}::uuid
        AND (s."lastPingAt" IS NULL OR s."lastPingAt" < ${fix.recordedAt}::timestamptz)
      RETURNING s."id"
    )
    SELECT (SELECT count(*) FROM target)::int AS assigned,
           (SELECT count(*) FROM ins)::int    AS inserted,
           (SELECT count(*) FROM upd)::int    AS latest,
           (SELECT livestock_id FROM target)  AS "livestockId"`;

  const none = { breaches: [], alertsOpened: 0, alertsResolved: 0 };
  const outcome = rows[0];
  if (!outcome || outcome.assigned === 0) return { status: "unassigned", ...none };
  if (outcome.inserted === 0) return { status: "duplicate", ...none };

  const point = { lng: fix.lng, lat: fix.lat };
  const breaches = await findBreaches(db, farmId, point);

  // Alerts follow the animal's LATEST position. A buffered fix that is older
  // than what we already know must not close or reopen anything.
  let alertsOpened = 0;
  let alertsResolved = 0;
  if (outcome.latest > 0 && outcome.livestockId) {
    const synced = await syncAlerts(
      db,
      farmId,
      outcome.livestockId,
      fix.recordedAt,
      point,
      breaches.map((fence) => fence.id),
    );
    alertsOpened = synced.opened;
    alertsResolved = synced.resolved;
  }
  return { status: "inserted", breaches, alertsOpened, alertsResolved };
}

export interface BatchResult {
  /** Fixes stored (new rows). */
  inserted: number;
  /** Fixes whose (sensor, time) was already stored. */
  duplicates: number;
  /** True when no animal wears the sensor, so nothing was stored. */
  unassigned: boolean;
  /** Net alert changes after applying the newest fix. */
  alertsOpened: number;
  alertsResolved: number;
}

/**
 * Stores many fixes of ONE sensor in a single statement, instead of three or four round trips per fix.
 * Same rules as `recordLocation`: the animal is found by (sensorId, farmId); duplicates are ignored; the sensor's
 * "latest" columns move only forward in time; alerts follow the newest position and are evaluated once, for it.
 * The alert counts are the net change after the whole batch (open-then-resolve inside one batch shows as nothing).
 */
export async function recordLocationBatch(
  db: Db,
  farmId: string,
  sensorId: string,
  fixes: ReadonlyArray<Omit<GpsFix, "sensorId">>,
): Promise<BatchResult> {
  assertUuid(farmId, "farmId");
  assertUuid(sensorId, "sensorId");
  if (fixes.length === 0) return { inserted: 0, duplicates: 0, unassigned: false, alertsOpened: 0, alertsResolved: 0 };
  if (fixes.length > 5000) throw new SpatialInputError("At most 5000 fixes per batch.");
  for (const fix of fixes) {
    assertLngLat({ lng: fix.lng, lat: fix.lat });
    if (Number.isNaN(fix.recordedAt.getTime())) throw new SpatialInputError("recordedAt must be a valid date.");
    assertOptionalNonNegative(fix.accuracyMeters, "accuracyMeters");
    assertOptionalNonNegative(fix.speedKmh, "speedKmh");
    if (fix.batteryLevel != null && !(Number.isInteger(fix.batteryLevel) && fix.batteryLevel >= 0 && fix.batteryLevel <= 100)) {
      throw new SpatialInputError("batteryLevel must be an integer from 0 to 100.");
    }
  }
  // Optional numbers travel as -1 ("none") because every legitimate value is >= 0.
  const lngs = fixes.map((f) => f.lng);
  const lats = fixes.map((f) => f.lat);
  const times = fixes.map((f) => f.recordedAt.toISOString());
  const accs = fixes.map((f) => f.accuracyMeters ?? -1);
  const speeds = fixes.map((f) => f.speedKmh ?? -1);
  const batteries = fixes.map((f) => f.batteryLevel ?? -1);

  const rows = await db.$queryRaw<Array<{ assigned: number; inserted: number; latest: number; livestockId: string | null; lng: number; lat: number; ts: Date }>>`
    WITH input AS (
      SELECT t.lng, t.lat, t.at_text::timestamptz AS ts, NULLIF(t.acc, -1) AS acc, NULLIF(t.spd, -1) AS spd, NULLIF(t.bat, -1)::smallint AS bat, t.ord
      FROM unnest(${lngs}::float8[], ${lats}::float8[], ${times}::text[], ${accs}::float8[], ${speeds}::float8[], ${batteries}::int[])
           WITH ORDINALITY AS t(lng, lat, at_text, acc, spd, bat, ord)
    ),
    newest AS (
      SELECT i.lng, i.lat, i.ts FROM input i ORDER BY i.ts DESC, i.ord DESC LIMIT 1
    ),
    target AS (
      SELECT l."id" AS livestock_id FROM "Livestock" l
      WHERE l."sensorId" = ${sensorId}::uuid AND l."farmId" = ${farmId}::uuid
    ),
    ins AS (
      INSERT INTO "LocationHistory" ("farmId", "livestockId", "sensorId", "recordedAt", "location", "accuracyMeters", "speedKmh")
      SELECT ${farmId}::uuid, target.livestock_id, ${sensorId}::uuid, i.ts,
             ST_SetSRID(ST_MakePoint(i.lng, i.lat), 4326), i.acc, i.spd
      FROM input i, target
      ON CONFLICT ("sensorId", "recordedAt") DO NOTHING
      RETURNING "id"
    ),
    upd AS (
      UPDATE "Sensor" s
      SET "lastLocation" = ST_SetSRID(ST_MakePoint(n.lng, n.lat), 4326),
          "lastPingAt" = n.ts,
          "batteryLevel" = COALESCE(
            (SELECT i.bat FROM input i WHERE i.bat IS NOT NULL AND (s."lastPingAt" IS NULL OR i.ts > s."lastPingAt")
             ORDER BY i.ts DESC, i.ord DESC LIMIT 1),
            s."batteryLevel"),
          "status" = CASE
            WHEN s."status" IN ('FAULT', 'DECOMMISSIONED') THEN s."status"
            WHEN COALESCE(
                   (SELECT i.bat FROM input i WHERE i.bat IS NOT NULL AND (s."lastPingAt" IS NULL OR i.ts > s."lastPingAt")
                    ORDER BY i.ts DESC, i.ord DESC LIMIT 1),
                   s."batteryLevel") <= ${LOW_BATTERY_THRESHOLD}
              THEN 'LOW_BATTERY'::"SensorStatus"
            ELSE 'ONLINE'::"SensorStatus"
          END,
          "updatedAt" = now()
      FROM newest n
      WHERE s."id" = ${sensorId}::uuid AND s."farmId" = ${farmId}::uuid
        AND (s."lastPingAt" IS NULL OR s."lastPingAt" < n.ts)
      RETURNING s."id"
    )
    SELECT (SELECT count(*) FROM target)::int AS assigned,
           (SELECT count(*) FROM ins)::int AS inserted,
           (SELECT count(*) FROM upd)::int AS latest,
           (SELECT livestock_id FROM target) AS "livestockId",
           (SELECT lng FROM newest) AS lng, (SELECT lat FROM newest) AS lat, (SELECT ts FROM newest) AS ts`;

  const outcome = rows[0];
  if (!outcome || outcome.assigned === 0) return { inserted: 0, duplicates: 0, unassigned: true, alertsOpened: 0, alertsResolved: 0 };
  const result: BatchResult = { inserted: outcome.inserted, duplicates: fixes.length - outcome.inserted, unassigned: false, alertsOpened: 0, alertsResolved: 0 };
  if (outcome.inserted > 0 && outcome.latest > 0 && outcome.livestockId) {
    const point = { lng: outcome.lng, lat: outcome.lat };
    const breaches = await findBreaches(db, farmId, point);
    const synced = await syncAlerts(db, farmId, outcome.livestockId, outcome.ts, point, breaches.map((fence) => fence.id));
    result.alertsOpened = synced.opened;
    result.alertsResolved = synced.resolved;
  }
  return result;
}

export interface TrackPoint {
  /** BigInt serialised as a string so it survives JSON. */
  id: string;
  recordedAt: Date;
  lng: number;
  lat: number;
  accuracyMeters: number | null;
  speedKmh: number | null;
}

/**
 * Movement history of one animal, newest first. Uses the
 * ("farmId", "livestockId", "recordedAt" DESC) index.
 */
export async function getTrack(
  db: Db,
  farmId: string,
  livestockId: string,
  window: { from: Date; to: Date; limit?: number },
): Promise<TrackPoint[]> {
  assertUuid(farmId, "farmId");
  assertUuid(livestockId, "livestockId");
  const limit = Math.min(Math.max(Math.trunc(window.limit ?? 1000), 1), 10_000);

  return db.$queryRaw<TrackPoint[]>`
    SELECT "id"::text AS "id", "recordedAt",
           ST_X("location") AS "lng", ST_Y("location") AS "lat",
           "accuracyMeters", "speedKmh"
    FROM "LocationHistory"
    WHERE "farmId" = ${farmId}::uuid
      AND "livestockId" = ${livestockId}::uuid
      AND "recordedAt" >= ${window.from}::timestamptz
      AND "recordedAt" <= ${window.to}::timestamptz
    ORDER BY "recordedAt" DESC
    LIMIT ${limit}`;
}

export interface LivePosition {
  livestockId: string;
  tagNumber: string;
  name: string | null;
  species: Species;
  sensorId: string;
  sensorStatus: SensorStatus;
  batteryLevel: number | null;
  lastPingAt: Date | null;
  /** Reported within the last OFFLINE_AFTER_MINUTES. */
  online: boolean;
  lng: number;
  lat: number;
}

/**
 * Latest known position of every active animal that has a located sensor:
 * the data behind the command map. Reads the denormalised "lastLocation", so
 * it never scans LocationHistory. With a bounding box (the map viewport) the
 * `&&` operator is answered by the GiST index on "Sensor"."lastLocation".
 */
export async function getLivePositions(
  db: Db,
  farmId: string,
  options: { bbox?: BoundingBox; limit?: number } = {},
): Promise<LivePosition[]> {
  assertUuid(farmId, "farmId");
  const bbox = options.bbox;
  if (bbox) assertBoundingBox(bbox);
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 5000), 1), 20_000);

  const bboxFilter = bbox
    ? Prisma.sql`AND s."lastLocation" && ST_MakeEnvelope(${bbox.minLng}::float8, ${bbox.minLat}::float8, ${bbox.maxLng}::float8, ${bbox.maxLat}::float8, 4326)`
    : Prisma.empty;

  return db.$queryRaw<LivePosition[]>`
    SELECT l."id" AS "livestockId", l."tagNumber", l."name", l."species",
           s."id" AS "sensorId", s."status" AS "sensorStatus",
           s."batteryLevel", s."lastPingAt",
           COALESCE(s."lastPingAt" > now() - make_interval(mins => ${OFFLINE_AFTER_MINUTES}::int), false) AS "online",
           ST_X(s."lastLocation") AS "lng", ST_Y(s."lastLocation") AS "lat"
    FROM "Sensor" s
    JOIN "Livestock" l ON l."sensorId" = s."id" AND l."farmId" = s."farmId"
    WHERE s."farmId" = ${farmId}::uuid
      AND s."lastLocation" IS NOT NULL
      AND l."status" = 'ACTIVE'
      ${bboxFilter}
    ORDER BY l."tagNumber"
    LIMIT ${limit}`;
}

export interface FarmKpis {
  totalLivestock: number;
  sensorsTotal: number;
  sensorsOnline: number;
  lowBatteryUnits: number;
  geofenceBreaches: number;
}

/** The four numbers on the dashboard KPI cards, for one farm. */
export async function getFarmKpis(db: Db, farmId: string): Promise<FarmKpis> {
  assertUuid(farmId, "farmId");
  const rows = await db.$queryRaw<FarmKpis[]>`
    SELECT
      (SELECT count(*) FROM "Livestock"
         WHERE "farmId" = ${farmId}::uuid AND "status" = 'ACTIVE')::int AS "totalLivestock",
      (SELECT count(*) FROM "Sensor"
         WHERE "farmId" = ${farmId}::uuid AND "status" <> 'DECOMMISSIONED')::int AS "sensorsTotal",
      (SELECT count(*) FROM "Sensor"
         WHERE "farmId" = ${farmId}::uuid AND "status" IN ('ONLINE', 'LOW_BATTERY')
           AND "lastPingAt" > now() - make_interval(mins => ${OFFLINE_AFTER_MINUTES}::int))::int AS "sensorsOnline",
      (SELECT count(*) FROM "Sensor"
         WHERE "farmId" = ${farmId}::uuid AND "status" <> 'DECOMMISSIONED'
           AND "batteryLevel" <= ${LOW_BATTERY_THRESHOLD})::int AS "lowBatteryUnits",
      (SELECT count(DISTINCT l."id")
         FROM "Sensor" s
         JOIN "Livestock" l ON l."sensorId" = s."id" AND l."farmId" = s."farmId"
         JOIN "Geofence" g ON g."farmId" = s."farmId" AND g."isActive"
        WHERE s."farmId" = ${farmId}::uuid
          AND l."status" = 'ACTIVE'
          AND s."lastLocation" IS NOT NULL
          AND (
            (g."type" = 'KEEP_IN'  AND NOT ST_Covers(g."boundary", s."lastLocation")) OR
            (g."type" = 'KEEP_OUT' AND ST_Covers(g."boundary", s."lastLocation"))
          ))::int AS "geofenceBreaches"`;
  const kpis = rows[0];
  if (!kpis) throw new Error("KPI query returned no row.");
  return kpis;
}

export interface HerdRow {
  livestockId: string;
  tagNumber: string;
  name: string | null;
  species: Species;
  breed: string | null;
  livestockStatus: LivestockStatus;
  sensorId: string | null;
  macAddress: string | null;
  sensorStatus: SensorStatus | null;
  batteryLevel: number | null;
  lastPingAt: Date | null;
  /** Reported within the last OFFLINE_AFTER_MINUTES. */
  online: boolean;
  /** Null until the sensor reports its first fix. */
  lng: number | null;
  lat: number | null;
  /** True when the latest position breaks an active fence rule. */
  breaching: boolean;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/**
 * Every animal on the farm with its sensor and latest position. Feeds both the
 * command map and the Livestock Directory. Animals without a device or a fix
 * are included (lng/lat null) so the directory shows the whole herd.
 */
export async function getHerd(
  db: Db,
  farmId: string,
  options: { search?: string; limit?: number } = {},
): Promise<HerdRow[]> {
  assertUuid(farmId, "farmId");
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 2000), 1), 10_000);
  const term = options.search?.trim().slice(0, 80);
  const pattern = term ? `%${escapeLike(term)}%` : null;

  const searchFilter = pattern
    ? Prisma.sql`AND (l."tagNumber" ILIKE ${pattern} OR l."name" ILIKE ${pattern} OR s."macAddress" ILIKE ${pattern})`
    : Prisma.empty;

  return db.$queryRaw<HerdRow[]>`
    SELECT l."id" AS "livestockId", l."tagNumber", l."name", l."species", l."breed",
           l."status" AS "livestockStatus",
           s."id" AS "sensorId", s."macAddress", s."status" AS "sensorStatus",
           s."batteryLevel", s."lastPingAt",
           COALESCE(s."lastPingAt" > now() - make_interval(mins => ${OFFLINE_AFTER_MINUTES}::int), false) AS "online",
           ST_X(s."lastLocation") AS "lng", ST_Y(s."lastLocation") AS "lat",
           COALESCE((
             SELECT true
             FROM "Geofence" g
             WHERE g."farmId" = l."farmId"
               AND g."isActive"
               AND s."lastLocation" IS NOT NULL
               AND (
                 (g."type" = 'KEEP_IN'  AND NOT ST_Covers(g."boundary", s."lastLocation")) OR
                 (g."type" = 'KEEP_OUT' AND ST_Covers(g."boundary", s."lastLocation"))
               )
             LIMIT 1
           ), false) AS "breaching"
    FROM "Livestock" l
    LEFT JOIN "Sensor" s ON s."id" = l."sensorId" AND s."farmId" = l."farmId"
    WHERE l."farmId" = ${farmId}::uuid
      ${searchFilter}
    ORDER BY l."tagNumber"
    LIMIT ${limit}`;
}
