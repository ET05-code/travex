/**
 * Operator tool: gives QGIS read-only access to ONE farm's data.
 *
 *   npm run qgis:provision -- create  <farm-id | owner-email>   [--rotate-password]
 *   npm run qgis:provision -- revoke  <farm-id | owner-email>
 *   npm run qgis:provision -- list
 *
 * Needs a database connection that may CREATE ROLE. Set QGIS_ADMIN_DATABASE_URL to an
 * administrative URL; the app's runtime DATABASE_URL should NOT have that power.
 * The password is printed once. See docs/MAPS-AND-QGIS.md.
 */
import { PrismaClient } from "@prisma/client";
import { db as defaultDb } from "../lib/db";
import { recordAuditSafe } from "../lib/audit/log";
import { listProvisioned, provisionFarmAccess, revokeFarmAccess } from "../lib/qgis/provision";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function adminClient(): PrismaClient {
  const url = process.env.QGIS_ADMIN_DATABASE_URL;
  // Without a dedicated URL the normal connection is used (fine for a local, superuser database).
  return url ? new PrismaClient({ datasourceUrl: url }) : defaultDb;
}

async function resolveFarm(db: PrismaClient, ref: string): Promise<string> {
  if (UUID.test(ref)) return ref.toLowerCase();
  const user = await db.user.findUnique({ where: { email: ref.trim().toLowerCase() }, select: { farmId: true } });
  if (!user) throw new Error(`No farm or account matches "${ref}".`);
  return user.farmId;
}

async function main(): Promise<void> {
  const [command, ref, ...flags] = process.argv.slice(2);
  const db = adminClient();
  try {
    if (command === "list") {
      const rows = await listProvisioned(db);
      console.log(rows.length === 0 ? "No farms have QGIS access." : rows.map((r) => `${r.farmId}  ${r.role}`).join("\n"));
    } else if (command === "create" && ref) {
      const farmId = await resolveFarm(db, ref);
      const result = await provisionFarmAccess(db, farmId, { rotatePassword: flags.includes("--rotate-password") });
      await recordAuditSafe(db, { farmId, actor: { id: null, label: "system (qgis:provision)" }, action: "qgis.provisioned", targetType: "farm", targetId: farmId, summary: result.password ? "Issued read-only QGIS access (new password)" : "Confirmed read-only QGIS access" });
      console.log(`Farm:    ${farmId}\nRole:    ${result.role}\nSchema:  ${result.schema} (views: geofences, animals, tracks, alerts)`);
      console.log(result.password ? `Password: ${result.password}\n(shown once, store it in a password manager or a pg_service file)` : "Password: unchanged (use --rotate-password to issue a new one)");
    } else if (command === "revoke" && ref) {
      const farmId = await resolveFarm(db, ref);
      const revoked = await revokeFarmAccess(db, farmId);
      if (revoked) await recordAuditSafe(db, { farmId, actor: { id: null, label: "system (qgis:provision)" }, action: "qgis.revoked", targetType: "farm", targetId: farmId, summary: "Revoked QGIS access" });
      console.log((revoked) ? `Revoked QGIS access for ${farmId}.` : `${farmId} had no QGIS role.`);
    } else {
      console.error("Usage: qgis-provision create|revoke <farm-id|email>  |  list");
      process.exitCode = 2;
    }
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
