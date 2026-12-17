/** The least-privilege role: what it can and cannot do, checked by actually becoming it inside a transaction. */
import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { db } from "../lib/db";
import { inspectRole, setupAppRole } from "../lib/db-role/app-role";
import { purgeFarms } from "./helpers/cleanup";

const tag = randomBytes(3).toString("hex");
const role = `travex_t_${tag}`;
const farmIds: string[] = [];

/** Runs `work` as the restricted role, then rolls everything back so nothing leaks between checks. */
async function asRole<T>(work: (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => Promise<T>): Promise<T> {
  class Rollback extends Error { constructor(readonly value: T) { super("rollback"); } }
  try {
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE "${role}"`);
      throw new Rollback(await work(tx));
    });
  } catch (error) {
    if (error instanceof Rollback) return error.value;
    throw error;
  }
  throw new Error("unreachable");
}
async function denied(work: Promise<unknown>, pattern = /permission denied|must be owner/i): Promise<void> {
  await assert.rejects(work, (e: unknown) => pattern.test(e instanceof Error ? `${e.message} ${String((e as { cause?: unknown }).cause ?? "")}` : String(e)));
}

describe("least-privilege app role (PostgreSQL)", () => {
  let farmId!: string;
  let madeMigrationTable = false;
  before(async () => {
    // A database set up by `prisma migrate` has this table; one built by hand may not. The role must never see it.
    const exists = (await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public' AND tablename = '_prisma_migrations'`))[0]?.n === 1;
    if (!exists) { await db.$executeRawUnsafe(`CREATE TABLE public."_prisma_migrations" (id int)`); madeMigrationTable = true; }
    const result = await setupAppRole(db, { role });
    assert.equal(result.created, true);
    assert.ok(result.password && result.password.length >= 30);
    farmId = (await db.farm.create({ data: { name: `Role ${tag}`, slug: `role-${tag}` } })).id;
    farmIds.push(farmId);
  });
  after(async () => {
    await purgeFarms(db, farmIds);
    await db.$executeRawUnsafe(`DROP OWNED BY "${role}"`);
    await db.$executeRawUnsafe(`DROP ROLE IF EXISTS "${role}"`);
    if (madeMigrationTable) await db.$executeRawUnsafe(`DROP TABLE public."_prisma_migrations"`);
    await db.$disconnect();
  });

  it("is not a superuser and has no special attributes, and the inspector agrees", async () => {
    const report = await asRole((tx) => inspectRole(tx));
    assert.equal(report.user, role);
    assert.deepEqual(report.findings, []);
    const [attrs] = await db.$queryRawUnsafe<Array<{ rolsuper: boolean; rolcreaterole: boolean; rolcreatedb: boolean; rolbypassrls: boolean; rolreplication: boolean; rolcanlogin: boolean }>>(
      `SELECT rolsuper, rolcreaterole, rolcreatedb, rolbypassrls, rolreplication, rolcanlogin FROM pg_roles WHERE rolname = '${role}'`);
    assert.deepEqual(attrs, { rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolbypassrls: false, rolreplication: false, rolcanlogin: true });
  });

  it("can do the app's everyday work: read, add, change and remove rows", async () => {
    const ok = await asRole(async (tx) => {
      const created = await tx.farm.create({ data: { name: "Created by role", slug: `by-role-${tag}` } });
      await tx.farm.update({ where: { id: created.id }, data: { name: "Renamed" } });
      await tx.$executeRaw`INSERT INTO "AuditEvent" ("farmId","actorLabel","action","summary") VALUES (${farmId}::uuid,'role','device.registered','x')`;
      const rows = await tx.auditEvent.count({ where: { farmId } });
      await tx.farm.delete({ where: { id: created.id } });
      return rows;
    });
    assert.equal(ok, 1);
  });

  it("cannot rewrite the audit log, even with the purge switch", async () => {
    await asRole(async (tx) => {
      await tx.$executeRaw`INSERT INTO "AuditEvent" ("farmId","actorLabel","action","summary") VALUES (${farmId}::uuid,'role','device.registered','x')`;
    });
    await db.$executeRaw`INSERT INTO "AuditEvent" ("farmId","actorLabel","action","summary") VALUES (${farmId}::uuid,'admin','device.registered','kept')`;
    await asRole(async (tx) => { await denied(tx.$executeRaw`UPDATE "AuditEvent" SET "summary" = 'x'`); });
    await asRole(async (tx) => { await denied(tx.$executeRaw`DELETE FROM "AuditEvent"`); });
    await asRole(async (tx) => {
      await tx.$executeRaw`SELECT set_config('travex.audit_purge', 'on', true)`;
      await denied(tx.$executeRaw`DELETE FROM "AuditEvent"`);
    });
    await asRole(async (tx) => { await denied(tx.$executeRawUnsafe(`TRUNCATE "AuditEvent"`)); });
    assert.ok((await db.auditEvent.count({ where: { farmId } })) >= 1);
  });

  it("cannot change the schema, make roles, or read the migration table", async () => {
    await asRole(async (tx) => { await denied(tx.$executeRawUnsafe(`CREATE TABLE public."Sneaky" (id int)`)); });
    await asRole(async (tx) => { await denied(tx.$executeRawUnsafe(`ALTER TABLE "Farm" ADD COLUMN sneaky int`)); });
    await asRole(async (tx) => { await denied(tx.$executeRawUnsafe(`ALTER TABLE "AuditEvent" DISABLE TRIGGER "AuditEvent_guard_trg"`)); });
    await asRole(async (tx) => { await denied(tx.$executeRawUnsafe(`CREATE ROLE sneaky_${tag} LOGIN`)); });
    await asRole(async (tx) => { await denied(tx.$executeRawUnsafe(`SELECT * FROM "_prisma_migrations"`)); });
    await asRole(async (tx) => { await denied(tx.$executeRawUnsafe(`COPY "Farm" TO '/tmp/x_${tag}'`), /permission denied|must be/i); });
  });

  it("still reads PostGIS coordinate systems, but cannot modify them", async () => {
    await asRole(async (tx) => {
      const [{ n }] = await tx.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM spatial_ref_sys WHERE srid = 4326`;
      assert.equal(n, 1);
      await denied(tx.$executeRawUnsafe(`DELETE FROM spatial_ref_sys`));
    });
  });

  it("the inspector flags the superuser, and tells you when a new table lacks access", async () => {
    const asAdmin = await inspectRole(db);
    if (asAdmin.findings.some((f) => f.level === "error" && /superuser/.test(f.message))) assert.ok(true);
    else assert.fail("expected the test database's admin role to be flagged");

    await db.$executeRawUnsafe(`CREATE TABLE public."Zz_${tag}" (id int)`);
    try {
      const before = await asRole((tx) => inspectRole(tx));
      assert.ok(before.findings.some((f) => f.level === "error" && f.message.includes(`Zz_${tag}`)));
      await setupAppRole(db, { role });
      const after = await asRole((tx) => inspectRole(tx));
      assert.deepEqual(after.findings, []);
    } finally {
      await db.$executeRawUnsafe(`DROP TABLE public."Zz_${tag}"`);
    }
  });

  it("is safe to run again, keeps the password unless told to rotate, and rejects odd role names", async () => {
    const again = await setupAppRole(db, { role });
    assert.equal(again.created, false);
    assert.equal(again.password, null);
    const rotated = await setupAppRole(db, { role, rotatePassword: true });
    assert.ok(rotated.password);
    await assert.rejects(setupAppRole(db, { role: 'x"; DROP TABLE "Farm"; --' }), /lower-case/);
    await assert.rejects(setupAppRole(db, { role: "AB" }), /lower-case/);
  });
});
