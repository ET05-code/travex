import type { TenantRole } from "@/lib/tenant";

/**
 * Who may do what to whom, in one place. Pure functions so the whole table can be tested.
 *
 *   owner    created the workspace; can manage everyone else; cannot be changed or removed
 *   admin    can manage managers and viewers
 *   manager  edits data, manages no one
 *   viewer   read-only
 *
 * The rule behind it: you may only touch people ranked strictly below you, and you may only hand out roles
 * strictly below your own. The owner is the exception that proves it: an owner may appoint admins
 * (rank 3 -> 2), and nobody, including the owner, may create a second owner.
 */
const RANK: Record<TenantRole, number> = { owner: 3, admin: 2, manager: 1, viewer: 0 };

export const INVITABLE_ROLES: readonly TenantRole[] = ["admin", "manager", "viewer"];

export function canManageTeam(actor: TenantRole): boolean {
  return actor === "owner" || actor === "admin";
}

/** Roles this actor may grant (to invite someone, or to change a member to). */
export function assignableRoles(actor: TenantRole): TenantRole[] {
  if (!canManageTeam(actor)) return [];
  return INVITABLE_ROLES.filter((role) => RANK[role] < RANK[actor]);
}

/** May `actor` change or remove a member who currently has `target`? */
export function canManageMember(actor: TenantRole, target: TenantRole): boolean {
  return canManageTeam(actor) && RANK[target] < RANK[actor];
}

export function isTeamRole(value: unknown): value is TenantRole {
  return value === "owner" || value === "admin" || value === "manager" || value === "viewer";
}
