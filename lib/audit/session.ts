import { db } from "@/lib/db";
import { recordAuditSafe, type AuditAction, type AuditInput } from "@/lib/audit/log";
import type { TenantSession } from "@/lib/tenant";

/** Logs an action for the signed-in user of a server action. Never throws. */
export async function auditFor(
  session: TenantSession,
  action: AuditAction,
  details: { summary: string; targetType?: AuditInput["targetType"]; targetId?: string },
): Promise<void> {
  await recordAuditSafe(db, {
    farmId: session.tenant.id,
    actor: { id: session.user.id, label: session.user.email },
    action,
    ...details,
  });
}
