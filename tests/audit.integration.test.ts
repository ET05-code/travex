/** The audit log against a real PostgreSQL: scoping, filtering, paging, and the append-only trigger. */
import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { cleanSummary, listAudit, recordAudit, recordAuditSafe } from "../lib/audit/log";
import { db } from "../lib/db";
import { acceptInvitation, changeMemberRole, createInvitation, removeMember, revokeInvitation, type Actor } from "../lib/team/members";
import { purgeFarms } from "./helpers/cleanup";

const tag = randomBytes(3).toString("hex");
const farmIds: string[] = [];

async function makeFarm(label: string): Promise<{ farmId: string; owner: Actor; ownerEmail: string }> {
  const farm = await db.farm.create({ data: { name: `AU ${label} ${tag}`, slug: `au-${label}-${tag}` } });
  farmIds.push(farm.id);
  const ownerEmail = `au-${label}-${tag}@example.com`;
  const owner = await db.user.create({ data: { farmId: farm.id, fullName: `${label} owner`, email: ownerEmail, passwordHash: "x", role: "OWNER" } });
  return { farmId: farm.id, owner: { id: owner.id, farmId: farm.id, role: "owner", label: ownerEmail }, ownerEmail };
}

async function refusedBy(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  await assert.rejects(promise, (error: unknown) => pattern.test(error instanceof Error ? error.message : String(error)));
}

describe("audit log (PostgreSQL)", () => {
  let A!: Awaited<ReturnType<typeof makeFarm>>;
  let B!: Awaited<ReturnType<typeof makeFarm>>;

  before(async () => {
    A = await makeFarm("a");
    B = await makeFarm("b");
  });
  after(async () => {
    await purgeFarms(db, farmIds);
    await db.$disconnect();
  });

  it("records an event and lists it newest first, only for its own farm", async () => {
    await recordAudit(db, { farmId: A.farmId, actor: { id: A.owner.id, label: A.ownerEmail }, action: "device.registered", targetType: "device", summary: "Registered device AA:BB:CC:DD:EE:01" });
    await recordAudit(db, { farmId: A.farmId, actor: { id: A.owner.id, label: A.ownerEmail }, action: "geofence.created", summary: "Created fence" });
    await recordAudit(db, { farmId: B.farmId, actor: { id: B.owner.id, label: B.ownerEmail }, action: "device.registered", summary: "B's device" });

    const mine = await listAudit(db, A.farmId);
    assert.deepEqual(mine.map((e) => e.action), ["geofence.created", "device.registered"]);
    assert.equal(mine.some((e) => e.summary === "B's device"), false);
    assert.equal(mine[0]!.actorLabel, A.ownerEmail);
    assert.deepEqual((await listAudit(db, B.farmId)).map((e) => e.summary), ["B's device"]);
  });

  it("filters by exact action or prefix, and pages with a cursor", async () => {
    const C = await makeFarm("c");
    for (let i = 0; i < 7; i += 1) {
      await recordAudit(db, { farmId: C.farmId, actor: { id: null, label: "system" }, action: i % 2 ? "team.role_changed" : "device.retired", summary: `event ${i}` });
      await new Promise((r) => setTimeout(r, 5));
    }
    assert.equal((await listAudit(db, C.farmId, { action: "team." })).length, 3);
    assert.equal((await listAudit(db, C.farmId, { action: "device.retired" })).length, 4);
    assert.equal((await listAudit(db, C.farmId, { action: "gateway." })).length, 0);

    const first = await listAudit(db, C.farmId, { limit: 3 });
    const second = await listAudit(db, C.farmId, { limit: 3, before: first[2]!.createdAt });
    assert.deepEqual(first.map((e) => e.summary), ["event 6", "event 5", "event 4"]);
    assert.deepEqual(second.map((e) => e.summary), ["event 3", "event 2", "event 1"]);
    assert.equal((await listAudit(db, C.farmId, { limit: 9999 })).length, 7, "limit is clamped, not an error");
  });

  it("cleans summaries: one line, bounded, no control characters", () => {
    assert.equal(cleanSummary("a\nb\r\n\tc\u0000d"), "a b c d");
    assert.equal(cleanSummary("x".repeat(500)).length, 300);
  });

  it("rejects an empty summary, a malformed farm id, and a badly named action at the database", async () => {
    await assert.rejects(recordAudit(db, { farmId: A.farmId, actor: { id: null, label: "system" }, action: "device.registered", summary: "   " }));
    await assert.rejects(recordAudit(db, { farmId: "nope", actor: { id: null, label: "system" }, action: "device.registered", summary: "x" }));
    await refusedBy(db.$executeRaw`INSERT INTO "AuditEvent" ("farmId","actorLabel","action","summary") VALUES (${A.farmId}::uuid,'x','NotDotted','x')`, /AuditEvent_action_format_chk/);
  });

  it("recordAuditSafe never throws, even when the write fails", async () => {
    await recordAuditSafe(db, { farmId: "00000000-0000-4000-8000-000000000000", actor: { id: null, label: "system" }, action: "device.registered", summary: "farm does not exist" });
  });

  it("is append-only: edits and deletes are refused by the database", async () => {
    const [event] = await listAudit(db, A.farmId, { limit: 1 });
    await refusedBy(db.$executeRaw`UPDATE "AuditEvent" SET "summary" = 'rewritten' WHERE "id" = ${event!.id}::uuid`, /cannot be modified/);
    await refusedBy(db.$executeRaw`UPDATE "AuditEvent" SET "actorLabel" = 'someone else' WHERE "id" = ${event!.id}::uuid`, /cannot be modified/);
    await refusedBy(db.$executeRaw`UPDATE "AuditEvent" SET "createdAt" = now() - interval '1 year' WHERE "id" = ${event!.id}::uuid`, /cannot be modified/);
    await refusedBy(db.$executeRaw`UPDATE "AuditEvent" SET "actorId" = ${B.owner.id}::uuid WHERE "id" = ${event!.id}::uuid`, /cannot be modified/);
    await refusedBy(db.$executeRaw`UPDATE "AuditEvent" SET "actorId" = NULL, "summary" = 'sneaky' WHERE "id" = ${event!.id}::uuid`, /cannot be modified/);
    await refusedBy(db.$executeRaw`DELETE FROM "AuditEvent" WHERE "id" = ${event!.id}::uuid`, /cannot be deleted/);
    await refusedBy(db.$executeRaw`DELETE FROM "AuditEvent"`, /cannot be deleted/);
    assert.equal((await listAudit(db, A.farmId)).length >= 2, true, "everything is still there");
  });

  it("removing a person keeps their events, readable by the label they had", async () => {
    const D = await makeFarm("d");
    const temp = await db.user.create({ data: { farmId: D.farmId, fullName: "Temp", email: `temp-${tag}@example.com`, passwordHash: "x", role: "MANAGER" } });
    await recordAudit(db, { farmId: D.farmId, actor: { id: temp.id, label: temp.email! }, action: "geofence.created", summary: "Created a fence" });
    await db.user.delete({ where: { id: temp.id } });
    const [event] = await listAudit(db, D.farmId);
    assert.equal(event!.actorLabel, `temp-${tag}@example.com`);
    const raw = await db.$queryRaw<Array<{ actorId: string | null }>>`SELECT "actorId"::text AS "actorId" FROM "AuditEvent" WHERE "id" = ${event!.id}::uuid`;
    assert.equal(raw[0]!.actorId, null);
  });

  it("a deliberate purge transaction can delete (retention jobs, farm removal)", async () => {
    const E = await makeFarm("e");
    await recordAudit(db, { farmId: E.farmId, actor: { id: null, label: "system" }, action: "qgis.revoked", summary: "x" });
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('travex.audit_purge', 'on', true)`;
      await tx.$executeRaw`DELETE FROM "AuditEvent" WHERE "farmId" = ${E.farmId}::uuid`;
    });
    assert.equal((await listAudit(db, E.farmId)).length, 0);
    await refusedBy(db.$executeRaw`DELETE FROM "AuditEvent" WHERE "farmId" = ${A.farmId}::uuid`, /cannot be deleted/); // the setting does not leak across transactions
  });

  it("team actions leave a readable trail, written in the same transaction as the change", async () => {
    const F = await makeFarm("f");
    const invite = await createInvitation(db, F.owner, { email: `new-${tag}@example.com`, role: "viewer" });
    const { userId } = await acceptInvitation(db, invite.token, { fullName: "New Person", password: "Travex-test-9" });
    await changeMemberRole(db, F.owner, userId, "manager");
    const second = await createInvitation(db, F.owner, { email: `second-${tag}@example.com`, role: "viewer" });
    await revokeInvitation(db, F.owner, second.id);
    await removeMember(db, F.owner, userId);

    const trail = (await listAudit(db, F.farmId, { action: "team." })).reverse();
    assert.deepEqual(trail.map((e) => e.action), ["team.invite_created", "team.invite_accepted", "team.role_changed", "team.invite_created", "team.invite_revoked", "team.member_removed"]);
    assert.equal(trail[0]!.actorLabel, F.ownerEmail);
    assert.match(trail[0]!.summary, new RegExp(`Invited new-${tag}@example.com as viewer`));
    assert.equal(trail[1]!.actorLabel, `new-${tag}@example.com`);
    assert.match(trail[2]!.summary, /from viewer to manager/);
    assert.match(trail[5]!.summary, /Removed .* \(manager\)/);

    const everything = JSON.stringify(trail);
    assert.equal(everything.includes(invite.token), false, "tokens never appear in the log");
    assert.equal(everything.includes("Travex-test-9"), false, "passwords never appear in the log");
  });

  it("a refused team action writes nothing", async () => {
    const G = await makeFarm("g");
    await assert.rejects(changeMemberRole(db, G.owner, G.owner.id, "viewer"));
    await assert.rejects(createInvitation(db, G.owner, { email: "not-an-email", role: "viewer" }));
    assert.equal((await listAudit(db, G.farmId)).length, 0);
  });
});
