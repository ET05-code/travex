/**
 * Tenant/session types and labels. Deliberately free of server-only imports
 * (no next/headers, no database) so client components can import it.
 * The server-side lookup lives in lib/session.ts.
 */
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
  /** Animals currently outside (or inside, for keep-out) a fence on this farm. */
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

/** Roles allowed to change data (everyone else is read-only). */
export function canWrite(role: TenantRole): boolean {
  return role === "owner" || role === "admin" || role === "manager";
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}
