import { createHash, randomBytes } from "node:crypto";
import type { UserRole } from "@prisma/client";
import { hashPassword } from "@/lib/auth/password";
import { normalizeEmail } from "@/lib/auth/identity";
import type { PrismaClient } from "@prisma/client";
import { assertUuid, errorText, type Db } from "@/lib/spatial/geo";
import type { TenantRole } from "@/lib/tenant";
import { assignableRoles, canManageMember, isTeamRole } from "@/lib/team/policy";
import { recordAudit } from "@/lib/audit/log";
import { passwordProblem } from "@/lib/validation/password";

/**
 * Team management for one farm: invitations, role changes, removal.
 *
 * Every function takes the farm and the acting user from the SESSION (never from a form field) and checks the
 * policy in lib/team/policy.ts again here, so a hand-made request cannot do what the buttons would not allow.
 */
export class TeamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TeamError";
  }
}

export const INVITATION_LIFETIME_DAYS = 7;
export const MAX_PENDING_INVITATIONS = 50;
export const MAX_MEMBERS_PER_FARM = 200;
const EMAIL_SHAPE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export interface Actor {
  id: string;
  farmId: string;
  role: TenantRole;
  /** Shown in the audit log (the actor's email). Falls back to the id. */
  label?: string;
}

const who = (actor: Actor) => ({ id: actor.id, label: actor.label ?? actor.id });

export interface Member {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  role: TenantRole;
  createdAt: Date;
}

export interface PendingInvitation {
  id: string;
  email: string;
  role: TenantRole;
  expiresAt: Date;
  createdAt: Date;
}

const toRole = (role: UserRole): TenantRole => role.toLowerCase() as TenantRole;
const toDbRole = (role: TenantRole): UserRole => role.toUpperCase() as UserRole;

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export const INVITE_TOKEN_PREFIX = "tvx_inv_";

export function looksLikeInviteToken(value: string): boolean {
  return /^tvx_inv_[A-Za-z0-9_-]{43}$/.test(value);
}

export async function listMembers(db: Db, farmId: string): Promise<Member[]> {
  assertUuid(farmId, "farmId");
  const rows = await db.user.findMany({
    where: { farmId },
    // Explicit select: the password hash never leaves the database layer.
    select: { id: true, fullName: true, email: true, phone: true, role: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => ({ ...r, role: toRole(r.role) }));
}

export async function listPendingInvitations(db: Db, farmId: string, now = new Date()): Promise<PendingInvitation[]> {
  assertUuid(farmId, "farmId");
  const rows = await db.invitation.findMany({
    where: { farmId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
    orderBy: { createdAt: "desc" },
    select: { id: true, email: true, role: true, expiresAt: true, createdAt: true },
  });
  return rows.map((r) => ({ ...r, role: toRole(r.role) }));
}

/** Creates an invitation and returns the link token, which is shown once and never stored. */
export async function createInvitation(
  db: PrismaClient,
  actor: Actor,
  input: { email: string; role: string },
  now = new Date(),
): Promise<{ id: string; token: string; email: string; expiresAt: Date }> {
  assertUuid(actor.farmId, "farmId");
  const email = normalizeEmail(input.email);
  if (!EMAIL_SHAPE.test(email) || email.length > 254) throw new TeamError("Enter a valid email address.");
  const role = input.role;
  if (!isTeamRole(role) || !assignableRoles(actor.role).includes(role)) {
    throw new TeamError("You cannot invite someone with that role.");
  }

  const token = `${INVITE_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  const expiresAt = new Date(now.getTime() + INVITATION_LIFETIME_DAYS * 86_400_000);

  return db.$transaction(async (tx) => {
    // Serialise invitations for one farm so the counts below cannot be raced past.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`invite:${actor.farmId}`}, 0))`;

    if (await tx.user.findUnique({ where: { email }, select: { id: true } })) {
      // Accounts are unique across all farms, and a person works for one farm per account.
      throw new TeamError("That email already has a Travex account. They need to use a different email address.");
    }
    if ((await tx.user.count({ where: { farmId: actor.farmId } })) >= MAX_MEMBERS_PER_FARM) {
      throw new TeamError(`A farm can have at most ${MAX_MEMBERS_PER_FARM} members.`);
    }
    const pending = await tx.invitation.count({ where: { farmId: actor.farmId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } } });
    if (pending >= MAX_PENDING_INVITATIONS) throw new TeamError("Too many open invitations. Revoke some first.");

    // Re-inviting an address replaces its earlier open invitation, so only the newest link works.
    await tx.invitation.updateMany({
      where: { farmId: actor.farmId, email, acceptedAt: null, revokedAt: null },
      data: { revokedAt: now },
    });
    const row = await tx.invitation.create({
      data: { farmId: actor.farmId, email, role: toDbRole(role), tokenHash: hashInviteToken(token), invitedById: actor.id, expiresAt },
      select: { id: true },
    });
    await recordAudit(tx, { farmId: actor.farmId, actor: who(actor), action: "team.invite_created", targetType: "invitation", targetId: row.id, summary: `Invited ${email} as ${role}` });
    return { id: row.id, token, email, expiresAt };
  });
}

export async function revokeInvitation(db: Db, actor: Actor, invitationId: string): Promise<boolean> {
  assertUuid(actor.farmId, "farmId");
  assertUuid(invitationId, "invitationId");
  const invitation = await db.invitation.findFirst({
    where: { id: invitationId, farmId: actor.farmId, acceptedAt: null, revokedAt: null },
    select: { role: true },
  });
  if (!invitation) return false;
  if (!canManageMember(actor.role, toRole(invitation.role))) throw new TeamError("You cannot manage invitations for that role.");
  const result = await db.invitation.updateMany({
    where: { id: invitationId, farmId: actor.farmId, acceptedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (result.count > 0) {
    await recordAudit(db, { farmId: actor.farmId, actor: who(actor), action: "team.invite_revoked", targetType: "invitation", targetId: invitationId, summary: `Revoked an invitation for the ${toRole(invitation.role)} role` });
  }
  return result.count > 0;
}

export type InvitationLookup =
  | { ok: true; email: string; role: TenantRole; farmName: string; invitedBy: string | null }
  | { ok: false; reason: "invalid" | "expired" | "used" };

/** What the accept page shows. A bad, expired, used or revoked link all look the same to the visitor except "expired". */
export async function describeInvitation(db: Db, token: string, now = new Date()): Promise<InvitationLookup> {
  if (!looksLikeInviteToken(token)) return { ok: false, reason: "invalid" };
  const row = await db.invitation.findUnique({
    where: { tokenHash: hashInviteToken(token) },
    select: { email: true, role: true, expiresAt: true, acceptedAt: true, revokedAt: true, farm: { select: { name: true } }, invitedBy: { select: { fullName: true } } },
  });
  if (!row) return { ok: false, reason: "invalid" };
  if (row.acceptedAt || row.revokedAt) return { ok: false, reason: "used" };
  if (row.expiresAt <= now) return { ok: false, reason: "expired" };
  return { ok: true, email: row.email, role: toRole(row.role), farmName: row.farm.name, invitedBy: row.invitedBy?.fullName ?? null };
}

export interface AcceptInput {
  fullName: string;
  password: string;
}

/**
 * Turns an invitation into an account. One transaction: the invitation is claimed with a conditional UPDATE, so two
 * people (or two clicks) using the same link cannot both succeed, and a failure creating the user un-claims it.
 */
export async function acceptInvitation(
  db: PrismaClient,
  token: string,
  input: AcceptInput,
  now = new Date(),
): Promise<{ userId: string; farmId: string }> {
  const fullName = input.fullName.trim().replace(/\s+/g, " ");
  if (fullName.length < 2 || fullName.length > 100) throw new TeamError("Enter your full name (2 to 100 characters).");
  const problem = passwordProblem(input.password);
  if (problem) throw new TeamError(problem);
  if (!looksLikeInviteToken(token)) throw new TeamError("This invitation link is not valid.");

  const tokenHash = hashInviteToken(token);
  // Cheap check first: the password hash below is deliberately expensive, so a stranger posting made-up
  // tokens must not be able to make the server burn it.
  const open = await db.invitation.count({ where: { tokenHash, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } } });
  if (open !== 1) throw new TeamError("This invitation is no longer valid. Ask for a new one.");
  const passwordHash = await hashPassword(input.password); // slow on purpose; done before the transaction opens

  try {
    return await db.$transaction(async (tx) => {
      const claimed = await tx.invitation.updateMany({
        where: { tokenHash, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { acceptedAt: now },
      });
      if (claimed.count !== 1) throw new TeamError("This invitation is no longer valid. Ask for a new one.");
      const invitation = await tx.invitation.findUniqueOrThrow({
        where: { tokenHash },
        select: { farmId: true, email: true, role: true },
      });
      const user = await tx.user.create({
        data: { farmId: invitation.farmId, fullName, email: invitation.email, passwordHash, role: invitation.role },
        select: { id: true, farmId: true },
      });
      await recordAudit(tx, { farmId: user.farmId, actor: { id: user.id, label: invitation.email }, action: "team.invite_accepted", targetType: "user", targetId: user.id, summary: `${invitation.email} joined as ${toRole(invitation.role)}` });
      return { userId: user.id, farmId: user.farmId };
    });
  } catch (error) {
    if (error instanceof TeamError) throw error;
    if (errorText(error).includes("User_email_key")) throw new TeamError("That email already has a Travex account.");
    throw error;
  }
}

export async function changeMemberRole(db: PrismaClient, actor: Actor, targetId: string, newRole: string): Promise<void> {
  assertUuid(actor.farmId, "farmId");
  assertUuid(targetId, "targetId");
  if (targetId === actor.id) throw new TeamError("You cannot change your own role.");
  const role = newRole;
  if (!isTeamRole(role) || !assignableRoles(actor.role).includes(role)) throw new TeamError("You cannot give someone that role.");

  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`team:${actor.farmId}`}, 0))`;
    // Scoped to the actor's farm: another farm's member simply does not exist here.
    const target = await tx.user.findFirst({ where: { id: targetId, farmId: actor.farmId }, select: { role: true, email: true, fullName: true } });
    if (!target) throw new TeamError("That member was not found.");
    if (!canManageMember(actor.role, toRole(target.role))) throw new TeamError("You cannot change that member's role.");
    await tx.user.update({ where: { id: targetId }, data: { role: toDbRole(role) } });
    await recordAudit(tx, { farmId: actor.farmId, actor: who(actor), action: "team.role_changed", targetType: "user", targetId, summary: `Changed ${target.email ?? target.fullName} from ${toRole(target.role)} to ${role}` });
  });
}

export async function removeMember(db: PrismaClient, actor: Actor, targetId: string): Promise<void> {
  assertUuid(actor.farmId, "farmId");
  assertUuid(targetId, "targetId");
  if (targetId === actor.id) throw new TeamError("You cannot remove yourself.");

  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`team:${actor.farmId}`}, 0))`;
    const target = await tx.user.findFirst({ where: { id: targetId, farmId: actor.farmId }, select: { role: true, email: true, fullName: true } });
    if (!target) throw new TeamError("That member was not found.");
    if (!canManageMember(actor.role, toRole(target.role))) throw new TeamError("You cannot remove that member.");
    await recordAudit(tx, { farmId: actor.farmId, actor: who(actor), action: "team.member_removed", targetType: "user", targetId, summary: `Removed ${target.email ?? target.fullName} (${toRole(target.role)})` });
    // Their sessions go with them (ON DELETE CASCADE), so they are signed out everywhere at once.
    await tx.user.delete({ where: { id: targetId } });
  });
}
