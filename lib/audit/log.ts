import type { Db } from "@/lib/spatial/geo";
import { assertUuid } from "@/lib/spatial/geo";

/**
 * The audit log: who did what, when, in which farm. Append-only (a database trigger enforces it).
 *
 * Rules that keep it trustworthy:
 *  - Summaries are written by code from known values. Never paste user input into them, and never a secret,
 *    key, token or password.
 *  - The actor comes from the session, never from the request.
 *  - `recordAudit` throws (use it inside the same transaction as the change it describes);
 *    `recordAuditSafe` never does (use it after a change in a server action, where failing to log must not
 *    undo or hide something that already happened).
 */
export const AUDIT_ACTIONS = [
  "auth.login",
  "auth.login_failed",
  "auth.password_reset_requested",
  "auth.password_reset_issued",
  "auth.password_changed",
  "auth.email_verified",
  "team.invite_created",
  "team.invite_revoked",
  "team.invite_accepted",
  "team.role_changed",
  "team.member_removed",
  "device.registered",
  "device.key_rotated",
  "device.assigned",
  "device.unassigned",
  "device.retired",
  "gateway.created",
  "gateway.revoked",
  "geofence.created",
  "geofence.toggled",
  "geofence.deleted",
  "qgis.provisioned",
  "qgis.revoked",
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export interface AuditInput {
  farmId: string;
  /** `id` is null for system actions (command-line tools, scheduled jobs). */
  actor: { id: string | null; label: string };
  action: AuditAction;
  targetType?: "user" | "invitation" | "device" | "gateway" | "geofence" | "farm";
  targetId?: string;
  summary: string;
}

export interface AuditEntry {
  id: string;
  actorLabel: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  summary: string;
  createdAt: Date;
}

/** One line, no control characters, bounded. */
export function cleanSummary(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
}

export async function recordAudit(db: Db, input: AuditInput): Promise<void> {
  assertUuid(input.farmId, "farmId");
  if (input.actor.id !== null) assertUuid(input.actor.id, "actorId");
  const summary = cleanSummary(input.summary);
  if (summary === "") throw new Error("Audit summary is empty");
  await db.auditEvent.create({
    data: {
      farmId: input.farmId,
      actorId: input.actor.id,
      actorLabel: cleanSummary(input.actor.label).slice(0, 254) || "unknown",
      action: input.action,
      targetType: input.targetType ?? null,
      targetId: input.targetId?.slice(0, 64) ?? null,
      summary,
    },
  });
}

export async function recordAuditSafe(db: Db, input: AuditInput): Promise<void> {
  try {
    await recordAudit(db, input);
  } catch (error) {
    // The action already happened; surface the gap to operators without breaking the user's request.
    console.error("audit log write failed:", input.action, error);
  }
}

export interface AuditQuery {
  limit?: number;
  /** Only events strictly older than this (the previous page's last `createdAt`). */
  before?: Date;
  /** Exact action name, or a prefix ending in ".": "team." */
  action?: string;
}

export async function listAudit(db: Db, farmId: string, query: AuditQuery = {}): Promise<AuditEntry[]> {
  assertUuid(farmId, "farmId");
  const limit = Math.min(Math.max(Math.trunc(query.limit ?? 100), 1), 500);
  const action = query.action;
  return db.auditEvent.findMany({
    where: {
      farmId,
      ...(query.before ? { createdAt: { lt: query.before } } : {}),
      ...(action ? (action.endsWith(".") ? { action: { startsWith: action } } : { action }) : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    select: { id: true, actorLabel: true, action: true, targetType: true, targetId: true, summary: true, createdAt: true },
  });
}
