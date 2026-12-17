/** Team management against a real PostgreSQL: invitations, roles, isolation between farms. */
import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { verifyPassword } from "../lib/auth/password";
import { db } from "../lib/db";
import {
  TeamError, acceptInvitation, changeMemberRole, createInvitation, describeInvitation, hashInviteToken,
  listMembers, listPendingInvitations, removeMember, revokeInvitation, type Actor,
} from "../lib/team/members";

const tag = randomBytes(3).toString("hex");
const farmIds: string[] = [];
const email = (label: string): string => `${label}-${tag}@example.com`;

async function makeFarm(label: string): Promise<{ farmId: string; owner: Actor }> {
  const farm = await db.farm.create({ data: { name: `TM ${label} ${tag}`, slug: `tm-${label}-${tag}` } });
  farmIds.push(farm.id);
  const owner = await db.user.create({ data: { farmId: farm.id, fullName: `${label} owner`, email: email(`${label}-owner`), passwordHash: "x", role: "OWNER" } });
  return { farmId: farm.id, owner: { id: owner.id, farmId: farm.id, role: "owner" } };
}

async function join(actor: Actor, label: string, role: "admin" | "manager" | "viewer"): Promise<Actor> {
  const inv = await createInvitation(db, actor, { email: email(label), role });
  const { userId } = await acceptInvitation(db, inv.token, { fullName: `${label} person`, password: "Travex-test-9" });
  return { id: userId, farmId: actor.farmId, role };
}

async function refused(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  await assert.rejects(promise, (error: unknown) => error instanceof TeamError && pattern.test(error.message));
}

describe("team management (PostgreSQL)", () => {
  let A!: { farmId: string; owner: Actor };
  let B!: { farmId: string; owner: Actor };

  before(async () => {
    A = await makeFarm("a");
    B = await makeFarm("b");
  });

  after(async () => {
    for (const id of farmIds) {
      await db.$executeRaw`DELETE FROM "Invitation" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "Session" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "User" WHERE "farmId" = ${id}::uuid`;
      await db.$executeRaw`DELETE FROM "Farm" WHERE "id" = ${id}::uuid`;
    }
    await db.$disconnect();
  });

  it("an invitation becomes an account with the invited email and role, and a real password hash", async () => {
    const inv = await createInvitation(db, A.owner, { email: ` ${email("Ada").toUpperCase()} `, role: "manager" });
    assert.equal(inv.email, email("ada"));
    assert.match(inv.token, /^tvx_inv_[A-Za-z0-9_-]{43}$/);

    const stored = await db.invitation.findFirstOrThrow({ where: { id: inv.id } });
    assert.equal(stored.tokenHash, hashInviteToken(inv.token), "only the hash is stored");
    assert.equal(JSON.stringify(stored).includes(inv.token), false);

    const info = await describeInvitation(db, inv.token);
    assert.deepEqual(info.ok && { email: info.email, role: info.role, farm: info.farmName }, { email: email("ada"), role: "manager", farm: `TM a ${tag}` });

    const { userId, farmId } = await acceptInvitation(db, inv.token, { fullName: "  Ada   Fon ", password: "Travex-test-9" });
    assert.equal(farmId, A.farmId);
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    assert.equal(user.role, "MANAGER");
    assert.equal(user.email, email("ada"));
    assert.equal(user.fullName, "Ada Fon");
    assert.notEqual(user.passwordHash, "Travex-test-9");
    assert.equal(await verifyPassword("Travex-test-9", user.passwordHash), true);
  });

  it("a link works once; afterwards it reads as used", async () => {
    const inv = await createInvitation(db, A.owner, { email: email("once"), role: "viewer" });
    await acceptInvitation(db, inv.token, { fullName: "Once Only", password: "Travex-test-9" });
    await refused(acceptInvitation(db, inv.token, { fullName: "Again", password: "Travex-test-9" }), /no longer valid/);
    assert.deepEqual(await describeInvitation(db, inv.token), { ok: false, reason: "used" });
  });

  it("two simultaneous accepts of one link create exactly one account", async () => {
    const inv = await createInvitation(db, A.owner, { email: email("race"), role: "viewer" });
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) => acceptInvitation(db, inv.token, { fullName: `Racer ${i}`, password: "Travex-test-9" })),
    );
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(await db.user.count({ where: { email: email("race") } }), 1);
  });

  it("expired and revoked links stop working", async () => {
    const old = await createInvitation(db, A.owner, { email: email("old"), role: "viewer" });
    // The database insists an invitation expires after it was created, so age both together.
    await db.$executeRaw`UPDATE "Invitation" SET "createdAt" = now() - interval '9 days', "expiresAt" = now() - interval '2 days' WHERE "id" = ${old.id}::uuid`;
    assert.deepEqual(await describeInvitation(db, old.token), { ok: false, reason: "expired" });
    await refused(acceptInvitation(db, old.token, { fullName: "Too Late", password: "Travex-test-9" }), /no longer valid/);

    const fresh = await createInvitation(db, A.owner, { email: email("rev"), role: "viewer" });
    assert.equal(await revokeInvitation(db, A.owner, fresh.id), true);
    assert.equal(await revokeInvitation(db, A.owner, fresh.id), false, "already revoked");
    await refused(acceptInvitation(db, fresh.token, { fullName: "Revoked", password: "Travex-test-9" }), /no longer valid/);
    assert.equal(await db.user.count({ where: { email: email("rev") } }), 0);
  });

  it("re-inviting an address replaces the earlier link", async () => {
    const first = await createInvitation(db, A.owner, { email: email("twice"), role: "viewer" });
    const second = await createInvitation(db, A.owner, { email: email("twice"), role: "manager" });
    await refused(acceptInvitation(db, first.token, { fullName: "First Link", password: "Travex-test-9" }), /no longer valid/);
    const { userId } = await acceptInvitation(db, second.token, { fullName: "Second Link", password: "Travex-test-9" });
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: userId } })).role, "MANAGER");
  });

  it("refuses bad input and addresses that already have an account anywhere", async () => {
    await refused(createInvitation(db, A.owner, { email: "not-an-email", role: "viewer" }), /valid email/);
    await refused(createInvitation(db, A.owner, { email: email("a-owner"), role: "viewer" }), /already has a Travex account/);
    await refused(createInvitation(db, A.owner, { email: email("b-owner"), role: "viewer" }), /already has a Travex account/); // another farm's owner

    const inv = await createInvitation(db, A.owner, { email: email("weak"), role: "viewer" });
    await refused(acceptInvitation(db, inv.token, { fullName: "Weak Pass", password: "short" }), /at least 8/);
    await refused(acceptInvitation(db, inv.token, { fullName: "X", password: "Travex-test-9" }), /full name/);
    await refused(acceptInvitation(db, "tvx_inv_nope", { fullName: "Bad Token", password: "Travex-test-9" }), /not valid/);
    assert.equal((await describeInvitation(db, inv.token)).ok, true, "failed attempts do not burn the link");
  });

  it("owner can never be invited, by the API or by the database", async () => {
    await refused(createInvitation(db, A.owner, { email: email("boss"), role: "owner" }), /cannot invite/);
    await assert.rejects(
      db.invitation.create({ data: { farmId: A.farmId, email: email("direct"), role: "OWNER", tokenHash: "a".repeat(64), expiresAt: new Date(Date.now() + 1e6) } }),
      /Invitation_role_not_owner_chk/,
    );
  });

  it("who may invite whom", async () => {
    const admin = await join(A.owner, "adm", "admin");
    const manager = await join(A.owner, "mgr", "manager");
    const viewer = await join(A.owner, "vwr", "viewer");
    await createInvitation(db, A.owner, { email: email("by-owner-admin"), role: "admin" });
    await createInvitation(db, admin, { email: email("by-admin-mgr"), role: "manager" });
    await refused(createInvitation(db, admin, { email: email("by-admin-admin"), role: "admin" }), /cannot invite/);
    await refused(createInvitation(db, manager, { email: email("by-mgr"), role: "viewer" }), /cannot invite/);
    await refused(createInvitation(db, viewer, { email: email("by-vwr"), role: "viewer" }), /cannot invite/);
  });

  it("role changes follow the policy, never touch yourself, and ignore other farms' members", async () => {
    const admin = await join(A.owner, "adm2", "admin");
    const admin2 = await join(A.owner, "adm3", "admin");
    const manager = await join(A.owner, "mgr2", "manager");
    const viewer = await join(A.owner, "vwr2", "viewer");

    await changeMemberRole(db, admin, viewer.id, "manager");
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: viewer.id } })).role, "MANAGER");
    await changeMemberRole(db, A.owner, admin2.id, "viewer");

    await refused(changeMemberRole(db, admin, admin.id, "viewer"), /own role/);
    await refused(changeMemberRole(db, admin, A.owner.id, "viewer"), /cannot change/);
    const peer = await join(A.owner, "adm6", "admin");
    await refused(changeMemberRole(db, admin, peer.id, "manager"), /cannot change/);
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: peer.id } })).role, "ADMIN");
    await refused(changeMemberRole(db, admin, manager.id, "admin"), /cannot give/);
    await refused(changeMemberRole(db, A.owner, manager.id, "owner"), /cannot give/);
    await refused(changeMemberRole(db, manager, viewer.id, "viewer"), /cannot give/);
    await refused(changeMemberRole(db, A.owner, B.owner.id, "viewer"), /not found/);
    await refused(changeMemberRole(db, A.owner, manager.id, "superuser"), /cannot give/);
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: B.owner.id } })).role, "OWNER");
  });

  it("removing a member deletes them and their sessions; the owner and other farms are untouchable", async () => {
    const admin = await join(A.owner, "adm4", "admin");
    const manager = await join(A.owner, "mgr4", "manager");
    await db.session.create({ data: { userId: manager.id, farmId: A.farmId, tokenHash: hashInviteToken(`s-${tag}`), expiresAt: new Date(Date.now() + 1e8) } });

    await refused(removeMember(db, admin, admin.id), /yourself/);
    await refused(removeMember(db, admin, A.owner.id), /cannot remove/);
    await refused(removeMember(db, manager, admin.id), /cannot remove/);
    await refused(removeMember(db, A.owner, B.owner.id), /not found/);

    await removeMember(db, admin, manager.id);
    assert.equal(await db.user.count({ where: { id: manager.id } }), 0);
    assert.equal(await db.session.count({ where: { userId: manager.id } }), 0, "signed out everywhere");
    assert.equal(await db.user.count({ where: { id: B.owner.id } }), 1);
    await refused(removeMember(db, admin, manager.id), /not found/);
  });

  it("lists are scoped to the farm and show no password hashes", async () => {
    const members = await listMembers(db, A.farmId);
    assert.ok(members.length >= 5);
    assert.ok(members.every((m) => !("passwordHash" in m)));
    assert.equal(members.some((m) => m.id === B.owner.id), false);
    assert.equal((await listMembers(db, B.farmId)).length, 1);

    const inv = await createInvitation(db, A.owner, { email: email("listed"), role: "viewer" });
    assert.equal((await listPendingInvitations(db, A.farmId)).some((i) => i.id === inv.id), true);
    assert.equal((await listPendingInvitations(db, B.farmId)).some((i) => i.id === inv.id), false);
    assert.equal(await revokeInvitation(db, B.owner, inv.id), false, "another farm cannot revoke it");
    assert.equal((await db.invitation.findUniqueOrThrow({ where: { id: inv.id } })).revokedAt, null);
  });

  it("an admin cannot revoke an invitation for a role at or above their own", async () => {
    const admin = await join(A.owner, "adm5", "admin");
    const inv = await createInvitation(db, A.owner, { email: email("for-admin"), role: "admin" });
    await refused(revokeInvitation(db, admin, inv.id), /cannot manage/);
    assert.equal(await revokeInvitation(db, A.owner, inv.id), true);
  });
});
