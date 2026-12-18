import { randomBytes } from "node:crypto";
import type { Db } from "@/lib/spatial/geo";
import type { PrismaClient } from "@prisma/client";

/**
 * The app's own database role: enough to run the product, not enough to hurt the database.
 *
 * Why: the app role is what an attacker holds if they find an SQL-injection bug or steal the .env file. A superuser
 * can read the whole server, write files and switch off every protection in the schema. This role can only read and
 * write rows in Travex's tables. It cannot create or alter tables, create roles, or touch the audit log's history
 * (INSERT and SELECT only; the audit table's UPDATE/DELETE are withheld at the privilege level, so even the
 * `travex.audit_purge` switch in the trigger is useless to it).
 *
 * Migrations and `qgis:provision` keep running with an administrative URL.
 */
export const DEFAULT_APP_ROLE = "travex_app";
const ROLE_NAME = /^[a-z_][a-z0-9_]{2,40}$/;
/** Tables the app role must never get access to. */
const WITHHELD = new Set(["_prisma_migrations", "spatial_ref_sys"]);
/** Append-only tables: the app may add and read rows, nothing more. */
const APPEND_ONLY = new Set(["AuditEvent"]);

const quoteIdent = (name: string): string => `"${name.replace(/"/g, '""')}"`;
const quoteLiteral = (value: string): string => `'${value.replace(/'/g, "''")}'`;

export function generateAppPassword(): string {
  return randomBytes(24).toString("base64url");
}

export interface AppRoleResult {
  role: string;
  /** Present only when a password was set in this run. */
  password: string | null;
  created: boolean;
  tables: number;
}

/**
 * Creates or refreshes the role and its grants. Safe to run again, and meant to be: run it after every migration
 * that adds a table (the check below tells you when you forgot).
 */
export async function setupAppRole(
  admin: PrismaClient,
  options: { role?: string; rotatePassword?: boolean } = {},
): Promise<AppRoleResult> {
  const role = options.role ?? DEFAULT_APP_ROLE;
  if (!ROLE_NAME.test(role)) throw new Error("Role names are lower-case letters, digits and underscores (3 to 41 characters).");
  const r = quoteIdent(role);

  const exists = (await admin.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM pg_roles WHERE rolname = ${quoteLiteral(role)}`))[0]?.n === 1;
  const password = !exists || options.rotatePassword ? generateAppPassword() : null;
  const [{ db: database }] = await admin.$queryRawUnsafe<Array<{ db: string }>>("SELECT current_database()::text AS db");
  const tables = (await admin.$queryRawUnsafe<Array<{ t: string }>>(
    `SELECT tablename::text AS t FROM pg_tables WHERE schemaname = 'public' AND tableowner = current_user ORDER BY 1`,
  )).map((row) => row.t);

  const statements: string[] = [];
  const attributes = "NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 100";
  if (!exists) statements.push(`CREATE ROLE ${r} LOGIN PASSWORD ${quoteLiteral(password!)} ${attributes}`);
  else statements.push(`ALTER ROLE ${r} LOGIN ${attributes}${password ? ` PASSWORD ${quoteLiteral(password)}` : ""}`);
  statements.push(
    `GRANT CONNECT ON DATABASE ${quoteIdent(database)} TO ${r}`,
    `GRANT USAGE ON SCHEMA public TO ${r}`,
    // Start from nothing on our tables, then add back exactly what is needed.
    ...tables.map((t) => `REVOKE ALL ON TABLE public.${quoteIdent(t)} FROM ${r}`),
  );
  let granted = 0;
  for (const table of tables) {
    if (WITHHELD.has(table)) continue;
    granted += 1;
    statements.push(APPEND_ONLY.has(table)
      ? `GRANT SELECT, INSERT ON TABLE public.${quoteIdent(table)} TO ${r}`
      : `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.${quoteIdent(table)} TO ${r}`);
  }
  // PostGIS needs to read its catalogue of coordinate systems.
  statements.push(`GRANT SELECT ON TABLE public.spatial_ref_sys TO ${r}`);
  statements.push(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${r}`);

  for (const sql of statements) await admin.$executeRawUnsafe(sql);
  return { role, password, created: !exists, tables: granted };
}

export interface RoleFinding {
  level: "error" | "warning";
  message: string;
}

export interface RoleReport {
  user: string;
  findings: RoleFinding[];
}

/** Looks at the database role the app is using and says what is wrong with it. Pure reads. */
export async function inspectRole(db: Db): Promise<RoleReport> {
  const [me] = await db.$queryRawUnsafe<Array<{ name: string; super: boolean; createrole: boolean; createdb: boolean; bypassrls: boolean; replication: boolean }>>(
    `SELECT rolname::text AS name, rolsuper AS super, rolcreaterole AS createrole, rolcreatedb AS createdb, rolbypassrls AS bypassrls, rolreplication AS replication FROM pg_roles WHERE rolname = current_user`,
  );
  if (!me) throw new Error("Could not read the current database role.");
  const findings: RoleFinding[] = [];
  if (me.super) findings.push({ level: "error", message: `"${me.name}" is a superuser. Anyone who finds an SQL injection flaw or steals the .env file owns the whole database server. Run \`npm run db:app-role\` and use the role it creates.` });
  if (me.createrole) findings.push({ level: "error", message: `"${me.name}" can create roles.` });
  if (me.bypassrls) findings.push({ level: "warning", message: `"${me.name}" bypasses row-level security.` });
  if (me.createdb) findings.push({ level: "warning", message: `"${me.name}" can create databases.` });
  if (me.replication) findings.push({ level: "warning", message: `"${me.name}" has the replication attribute.` });

  const owned = await db.$queryRawUnsafe<Array<{ t: string }>>(`SELECT tablename::text AS t FROM pg_tables WHERE schemaname = 'public' AND tableowner = current_user AND tablename <> 'spatial_ref_sys' ORDER BY 1`);
  if (owned.length > 0 && !me.super) findings.push({ level: "warning", message: `"${me.name}" owns ${owned.length} table(s). An owner can alter them and switch off their triggers. Let an administrative role own the tables.` });

  const audit = await db.$queryRawUnsafe<Array<{ can_delete: boolean; can_update: boolean }>>(
    `SELECT has_table_privilege(current_user, 'public."AuditEvent"', 'DELETE') AS can_delete, has_table_privilege(current_user, 'public."AuditEvent"', 'UPDATE') AS can_update`,
  );
  if (audit[0]?.can_delete || audit[0]?.can_update) findings.push({ level: "warning", message: `"${me.name}" may edit or delete the audit log. Only an administrative role should.` });

  const missing = await db.$queryRawUnsafe<Array<{ t: string }>>(
    `SELECT tablename::text AS t FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'spatial_ref_sys')
       AND NOT (has_table_privilege(current_user, format('%I.%I', schemaname, tablename), 'SELECT') AND has_table_privilege(current_user, format('%I.%I', schemaname, tablename), 'INSERT')) ORDER BY 1`,
  );
  if (missing.length > 0) findings.push({ level: "error", message: `"${me.name}" lacks access to: ${missing.map((m) => m.t).join(", ")}. Run \`npm run db:app-role\` again after migrations.` });
  return { user: me.name, findings };
}
