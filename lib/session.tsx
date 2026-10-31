// lib/session.ts
export type TenantRole = "owner" | "admin" | "manager" | "viewer";
export type TenantPlan = "starter" | "professional" | "enterprise";

export interface TenantSession {
  user: {
    id: string;
    name: string;
    email: string;
    role: TenantRole;
    initials: string;
  };
  tenant: {
    id: string;
    slug: string;
    name: string;
    plan: TenantPlan;
  };
  /** Unread alerts for this user, scoped to the tenant. */
  unreadAlerts: number;
}

export const ROLE_LABELS: Record<TenantRole, string> = {
  owner: "Owner",
  admin: "Admin",
  manager: "Manager",
  viewer: "Viewer",
};

export const PLAN_LABELS: Record<TenantPlan, string> = {
  starter: "Starter",
  professional: "Professional",
  enterprise: "Enterprise",
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/**
 * Resolves the authenticated user and the tenant they are acting in.
 *
 * Phase 1 returns a fixture. Phase 2 replaces the body with a lookup of the
 * session cookie; every data-access function must then receive
 * `session.tenant.id` so queries are always tenant-scoped.
 */
export async function getTenantSession(): Promise<TenantSession> {
  const name = "Amina Tchoua";

  return {
    user: {
      id: "usr_01HXAMPLE",
      name,
      email: "amina@bamendaranch.example",
      role: "owner",
      initials: getInitials(name),
    },
    tenant: {
      id: "ten_01HXAMPLE",
      slug: "bamenda-ranch-co",
      name: "Bamenda Ranch Co.",
      plan: "professional",
    },
    unreadAlerts: 4,
  };
}
