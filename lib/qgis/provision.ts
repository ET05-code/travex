import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { assertUuid } from "@/lib/spatial/geo";
import { OFFLINE_AFTER_MINUTES } from "@/lib/devices/status";

/**
 * Read-only PostgreSQL access for QGIS, one role and one schema of views PER FARM.
 *
 * QGIS (Desktop or Server) connects to the database directly and so bypasses the app's tenant
 * checks. The only safe boundary is the database itself:
 *
 *   - the role owns nothing and has no privilege on any base table;
 *   - it can SELECT only from views in its own schema, each hard-coded to ONE farm id (a literal,
 *     never a session variable the client could change);
 *   - the views are `security_barrier`, so a function the role creates cannot see other farms'
 *     rows before the farm filter runs (tested: without this it reads every tenant);
 *   - the role is read-only by default, limited in connections and statement time.
 *
 * Runs with an administrative connection (CREATEROLE): never use the app's runtime role for this.
 */
export interface Provisioned {
  role: string;
  schema: string;
  /** Present only when a password was just created or rotated; it cannot be recovered later. */
  password: string | null;
  created: boolean;
}

/** `qgis_` + the farm id without dashes: unique, 37 characters, safe as an identifier. */
export function qgisNames(farmId: string): { role: string; schema: string } {
  assertUuid(farmId, "farmId");
  const name = `qgis_${farmId.replace(/-/g, "").toLowerCase()}`;
  return { role: name, schema: name };
}

export function generatePassword(): string {
  return randomBytes(24).toString("base64url");
}

const quoteIdent = (name: string): string => `"${name.replace(/"/g, '""')}"`;
const quoteLiteral = (value: string): string => `'${value.replace(/'/g, "''")}'`;

/** The views QGIS may read, for one farm. Column lists are explicit: new columns are not exposed by accident. */
export function viewSql(schema: string, farmId: string): Array<{ name: string; sql: string }> {
  assertUuid(farmId, "farmId");
  const s = quoteIdent(schema);
  const farm = `${quoteLiteral(farmId)}::uuid`;
  const barrier = "WITH (security_barrier = true)";
  return [
    {
      name: "geofences",
      sql: `CREATE VIEW ${s}.geofences ${barrier} AS
        SELECT g."id", g."name", g."type"::text AS "type", g."isActive", g."boundary"
        FROM public."Geofence" g WHERE g."farmId" = ${farm}`,
    },
    {
      name: "animals",
      sql: `CREATE VIEW ${s}.animals ${barrier} AS
        SELECT l."id", l."tagNumber", l."name", l."species"::text AS "species", l."breed", l."sex"::text AS "sex",
               l."status"::text AS "status", s."macAddress" AS "deviceId", s."batteryLevel", s."lastPingAt",
               (s."lastPingAt" IS NOT NULL AND s."lastPingAt" > now() - make_interval(mins => ${OFFLINE_AFTER_MINUTES})) AS "online",
               s."lastLocation"
        FROM public."Livestock" l
        LEFT JOIN public."Sensor" s ON s."id" = l."sensorId" AND s."farmId" = l."farmId"
        WHERE l."farmId" = ${farm}`,
    },
    {
      name: "tracks",
      sql: `CREATE VIEW ${s}.tracks ${barrier} AS
        SELECT h."id", l."tagNumber", h."recordedAt", h."accuracyMeters", h."speedKmh", h."location"
        FROM public."LocationHistory" h
        JOIN public."Livestock" l ON l."id" = h."livestockId" AND l."farmId" = h."farmId"
        WHERE h."farmId" = ${farm}`,
    },
    {
      name: "alerts",
      sql: `CREATE VIEW ${s}.alerts ${barrier} AS
        SELECT a."id", l."tagNumber", g."name" AS "geofence", g."type"::text AS "geofenceType",
               a."status"::text AS "status", a."episodes", a."openedAt", a."lastSeenAt", a."resolvedAt", a."location"
        FROM public."GeofenceAlert" a
        JOIN public."Livestock" l ON l."id" = a."livestockId" AND l."farmId" = a."farmId"
        JOIN public."Geofence" g ON g."id" = a."geofenceId" AND g."farmId" = a."farmId"
        WHERE a."farmId" = ${farm}`,
    },
  ];
}

/**
 * Creates (or refreshes) the farm's role, schema and views. Safe to run again:
 * views are rebuilt, grants re-applied, and the password is only changed when asked.
 */
export async function provisionFarmAccess(
  db: PrismaClient,
  farmId: string,
  options: { rotatePassword?: boolean } = {},
): Promise<Provisioned> {
  const { role, schema } = qgisNames(farmId);
  const farm = await db.farm.findUnique({ where: { id: farmId }, select: { id: true } });
  if (!farm) throw new Error("No farm with that id.");

  const exists = (await db.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT count(*)::int AS n FROM pg_roles WHERE rolname = ${quoteLiteral(role)}`,
  ))[0]?.n === 1;

  const password = !exists || options.rotatePassword ? generatePassword() : null;
  const r = quoteIdent(role);
  const s = quoteIdent(schema);

  const statements: string[] = [];
  if (!exists) {
    statements.push(
      `CREATE ROLE ${r} LOGIN PASSWORD ${quoteLiteral(password!)} NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 8`,
    );
  } else if (password) {
    statements.push(`ALTER ROLE ${r} PASSWORD ${quoteLiteral(password)}`);
  }
  statements.push(
    `DROP SCHEMA IF EXISTS ${s} CASCADE`,
    `CREATE SCHEMA ${s}`,
    ...viewSql(schema, farmId).map((v) => v.sql),
    `GRANT USAGE ON SCHEMA ${s} TO ${r}`,
    `GRANT SELECT ON ALL TABLES IN SCHEMA ${s} TO ${r}`,
    // public stays visible only so PostGIS functions and the geometry type resolve; no table there is granted.
    `GRANT USAGE ON SCHEMA public TO ${r}`,
    `ALTER ROLE ${r} SET search_path = ${s}, public`,
    `ALTER ROLE ${r} SET default_transaction_read_only = on`,
    `ALTER ROLE ${r} SET statement_timeout = '30s'`,
    `ALTER ROLE ${r} SET idle_in_transaction_session_timeout = '60s'`,
  );
  await db.$transaction(async (tx) => {
    for (const statement of statements) await tx.$executeRawUnsafe(statement);
    await tx.$executeRawUnsafe(
      `DO $do$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), ${quoteLiteral(role)}); END $do$`,
    );
  });
  return { role, schema, password, created: !exists };
}

/** Removes the farm's role, schema and views, and ends its open sessions. */
export async function revokeFarmAccess(db: PrismaClient, farmId: string): Promise<boolean> {
  const { role, schema } = qgisNames(farmId);
  const exists = (await db.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT count(*)::int AS n FROM pg_roles WHERE rolname = ${quoteLiteral(role)}`,
  ))[0]?.n === 1;
  if (!exists) {
    await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS ${quoteIdent(schema)} CASCADE`);
    return false;
  }
  await db.$executeRawUnsafe(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = ${quoteLiteral(role)}`,
  );
  await db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`DROP SCHEMA IF EXISTS ${quoteIdent(schema)} CASCADE`);
    await tx.$executeRawUnsafe(`DROP OWNED BY ${quoteIdent(role)}`);
    await tx.$executeRawUnsafe(`DROP ROLE ${quoteIdent(role)}`);
  });
  return true;
}

export async function listProvisioned(db: PrismaClient): Promise<Array<{ role: string; farmId: string }>> {
  const rows = await db.$queryRawUnsafe<Array<{ rolname: string }>>(
    `SELECT rolname::text AS rolname FROM pg_roles WHERE rolname ~ '^qgis_[0-9a-f]{32}$' ORDER BY rolname`,
  );
  return rows.map((r) => {
    const hex = r.rolname.slice(5);
    return { role: r.rolname, farmId: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` };
  });
}
