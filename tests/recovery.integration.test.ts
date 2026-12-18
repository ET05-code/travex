/** Password reset and email verification against a real PostgreSQL, with a recording mailer. */
import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { after, describe, it } from "node:test";
import { listAudit } from "../lib/audit/log";
import { hashPassword, verifyPassword } from "../lib/auth/password";
import { RecoveryError, issueAdminReset, requestPasswordReset, resetPassword, sendVerificationEmail, verifyEmail } from "../lib/auth/recovery";
import { consumeAuthToken, hashAuthToken, issueAuthToken } from "../lib/auth/tokens";
import { db } from "../lib/db";
import type { MailMessage, Mailer } from "../lib/mail";
import { purgeFarms } from "./helpers/cleanup";

const tag = randomBytes(3).toString("hex");
const BASE = "https://travex.test";
const farmIds: string[] = [];
const OLD = "Old-password-1";
const NEW = "Brand-new-pass-2";

function recorder(): Mailer & { sent: MailMessage[] } {
  const sent: MailMessage[] = [];
  return { sent, async send(message) { sent.push(message); } };
}
const tokenIn = (message: MailMessage): string => message.text.match(/\/(?:reset-password|verify-email)\/(tvx_[a-z]{3}_[A-Za-z0-9_-]{43})/)![1]!;

async function makeUser(label: string, role: "OWNER" | "ADMIN" | "MANAGER" | "VIEWER", farmId?: string, phoneOnly = false) {
  let farm = farmId;
  if (!farm) {
    const created = await db.farm.create({ data: { name: `RC ${label} ${tag}`, slug: `rc-${label}-${tag}` } });
    farm = created.id;
    farmIds.push(farm);
  }
  const email = phoneOnly ? null : `rc-${label}-${tag}@example.com`;
  const phone = phoneOnly ? `+2376${Math.floor(10_000_000 + Math.random() * 89_999_999)}` : null;
  const user = await db.user.create({ data: { farmId: farm, fullName: `${label} person`, email, phone, passwordHash: await hashPassword(OLD), role } });
  return { id: user.id, farmId: farm, email, label };
}
const addSession = (u: { id: string; farmId: string }) => db.session.create({ data: { userId: u.id, farmId: u.farmId, tokenHash: randomBytes(32).toString("hex"), expiresAt: new Date(Date.now() + 86_400_000) } });

describe("password reset and email verification (PostgreSQL)", () => {
  after(async () => { await purgeFarms(db, farmIds); await db.$disconnect(); });

  it("does nothing, and says so, when email is not configured", async () => {
    assert.equal(await requestPasswordReset(db, null, null, "x@example.com"), "not_configured");
    assert.equal(await requestPasswordReset(db, recorder(), null, "x@example.com"), "not_configured");
  });

  it("answers the same for unknown, malformed and known addresses, and only emails the real one", async () => {
    const u = await makeUser("a", "OWNER");
    const mail = recorder();
    for (const input of ["nobody-" + tag + "@example.com", "not-an-email", "", u.email!]) {
      assert.equal(await requestPasswordReset(db, mail, BASE, input), "accepted");
    }
    assert.equal(mail.sent.length, 1);
    assert.equal(mail.sent[0]!.to, u.email);
    assert.match(mail.sent[0]!.text, new RegExp(`${BASE}/reset-password/tvx_rst_`));
  });

  it("stores only a hash of the token", async () => {
    const u = await makeUser("hash", "OWNER");
    const mail = recorder();
    await requestPasswordReset(db, mail, BASE, u.email!);
    const token = tokenIn(mail.sent[0]!);
    const rows = await db.authToken.findMany({ where: { userId: u.id } });
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.tokenHash, hashAuthToken(token));
    assert.equal(JSON.stringify(rows).includes(token), false);
  });

  it("limits how many emails one address can trigger", async () => {
    const u = await makeUser("rate", "OWNER");
    const mail = recorder();
    for (let i = 0; i < 6; i += 1) await requestPasswordReset(db, mail, BASE, u.email!);
    assert.equal(mail.sent.length, 3);
  });

  it("changes the password, ends every session, and works exactly once", async () => {
    const u = await makeUser("reset", "OWNER");
    await addSession(u); await addSession(u);
    const mail = recorder();
    await requestPasswordReset(db, mail, BASE, u.email!);
    const token = tokenIn(mail.sent[0]!);

    await resetPassword(db, token, NEW);
    const row = await db.user.findUniqueOrThrow({ where: { id: u.id } });
    assert.equal(await verifyPassword(NEW, row.passwordHash), true);
    assert.equal(await verifyPassword(OLD, row.passwordHash), false);
    assert.equal(await db.session.count({ where: { userId: u.id } }), 0, "everyone is signed out");
    await assert.rejects(resetPassword(db, token, "Another-pass-3"), RecoveryError);
    assert.equal(await verifyPassword(NEW, (await db.user.findUniqueOrThrow({ where: { id: u.id } })).passwordHash), true, "second use changed nothing");
  });

  it("two simultaneous uses of one link: exactly one wins", async () => {
    const u = await makeUser("race", "OWNER");
    const mail = recorder();
    await requestPasswordReset(db, mail, BASE, u.email!);
    const token = tokenIn(mail.sent[0]!);
    const results = await Promise.allSettled([resetPassword(db, token, "Racer-one-1"), resetPassword(db, token, "Racer-two-2")]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  });

  it("a newer link replaces the older one", async () => {
    const u = await makeUser("replace", "OWNER");
    const mail = recorder();
    await requestPasswordReset(db, mail, BASE, u.email!);
    await requestPasswordReset(db, mail, BASE, u.email!);
    const [first, second] = mail.sent.map(tokenIn);
    await assert.rejects(resetPassword(db, first!, NEW), RecoveryError);
    await resetPassword(db, second!, NEW);
  });

  it("rejects expired links, wrong-purpose links, garbage, and weak passwords (without spending the link)", async () => {
    const u = await makeUser("bad", "OWNER", undefined);
    const mail = recorder();
    const longAgo = new Date(Date.now() - 3 * 3_600_000);
    await requestPasswordReset(db, mail, BASE, u.email!, longAgo);
    await assert.rejects(resetPassword(db, tokenIn(mail.sent[0]!), NEW), /no longer valid/);

    const verifyMail = recorder();
    await sendVerificationEmail(db, verifyMail, BASE, u.id);
    await assert.rejects(resetPassword(db, tokenIn(verifyMail.sent[0]!), NEW), /no longer valid/, "a verification link cannot reset a password");

    await assert.rejects(resetPassword(db, "tvx_rst_" + "z".repeat(43), NEW), /no longer valid/);
    await assert.rejects(resetPassword(db, "garbage", NEW), /no longer valid/);

    const fresh = recorder();
    await requestPasswordReset(db, fresh, BASE, (await makeUser("weak", "OWNER")).email!);
    const token = tokenIn(fresh.sent[0]!);
    await assert.rejects(resetPassword(db, token, "short"), RecoveryError);
    await resetPassword(db, token, NEW); // still usable after the failed attempt
  });

  it("a farm's admin can issue a link for people below them, not above, not themselves, not other farms", async () => {
    const owner = await makeUser("own", "OWNER");
    const admin = await makeUser("adm", "ADMIN", owner.farmId);
    const manager = await makeUser("mgr", "MANAGER", owner.farmId);
    const stranger = await makeUser("str", "MANAGER");
    const asAdmin = { id: admin.id, farmId: admin.farmId, role: "admin" as const, label: admin.email! };
    const asManager = { id: manager.id, farmId: manager.farmId, role: "manager" as const, label: manager.email! };

    await addSession(manager);
    const issued = await issueAdminReset(db, asAdmin, manager.id);
    assert.match(issued.token, /^tvx_rst_/);
    await assert.rejects(issueAdminReset(db, asAdmin, owner.id), /cannot reset/);
    await assert.rejects(issueAdminReset(db, asAdmin, admin.id), RecoveryError);
    await assert.rejects(issueAdminReset(db, asAdmin, stranger.id), /not found/);
    await assert.rejects(issueAdminReset(db, asManager, owner.id), /cannot reset/, "managers manage no one");
    await assert.rejects(issueAdminReset(db, asManager, manager.id), RecoveryError);

    await resetPassword(db, issued.token, NEW);
    assert.equal(await db.session.count({ where: { userId: manager.id } }), 0);

    const trail = (await listAudit(db, owner.farmId, { action: "auth." })).map((e) => e.action);
    assert.ok(trail.includes("auth.password_reset_issued"));
    assert.ok(trail.includes("auth.password_changed"));
    assert.equal(JSON.stringify(await listAudit(db, owner.farmId)).includes(issued.token), false, "links never reach the log");
  });

  it("email verification: send, confirm once, then it is confirmed", async () => {
    const u = await makeUser("ver", "OWNER");
    const mail = recorder();
    assert.equal(await sendVerificationEmail(db, null, BASE, u.id), "not_configured");
    assert.equal(await sendVerificationEmail(db, mail, BASE, u.id), "sent");
    const token = tokenIn(mail.sent[0]!);
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: u.id } })).emailVerifiedAt, null);
    await verifyEmail(db, token);
    assert.notEqual((await db.user.findUniqueOrThrow({ where: { id: u.id } })).emailVerifiedAt, null);
    await assert.rejects(verifyEmail(db, token), RecoveryError);
    assert.equal(await sendVerificationEmail(db, mail, BASE, u.id), "already_verified");
    assert.equal(mail.sent.length, 1);
  });

  it("phone-only accounts have no email to confirm; a reset link cannot confirm an email", async () => {
    const phone = await makeUser("ph", "OWNER", undefined, true);
    assert.equal(await sendVerificationEmail(db, recorder(), BASE, phone.id), "no_email");
    const u = await makeUser("rv", "OWNER");
    const mail = recorder();
    await requestPasswordReset(db, mail, BASE, u.email!);
    await assert.rejects(verifyEmail(db, tokenIn(mail.sent[0]!)), RecoveryError);
  });

  it("the spend step itself enforces expiry and purpose, independent of the checks before it", async () => {
    const u = await makeUser("spend", "OWNER");
    const now = new Date();
    const { token } = await issueAuthToken(db, { farmId: u.farmId, userId: u.id, purpose: "PASSWORD_RESET" }, now);
    assert.equal(await consumeAuthToken(db, "PASSWORD_RESET", token, new Date(now.getTime() + 2 * 3_600_000)), null, "expired");
    // A row of the wrong kind whose token looks like a reset token must still not be spendable as one.
    const forged = `tvx_rst_${"q".repeat(43)}`;
    await db.authToken.create({ data: { farmId: u.farmId, userId: u.id, purpose: "EMAIL_VERIFY", tokenHash: hashAuthToken(forged), expiresAt: new Date(Date.now() + 3_600_000) } });
    assert.equal(await consumeAuthToken(db, "PASSWORD_RESET", forged), null, "wrong purpose");
    assert.deepEqual(await consumeAuthToken(db, "PASSWORD_RESET", token, now), { userId: u.id, farmId: u.farmId });
  });

  it("limits verification emails per account", async () => {
    const u = await makeUser("vrate", "OWNER");
    const mail = recorder();
    const outcomes: string[] = [];
    for (let i = 0; i < 5; i += 1) outcomes.push(await sendVerificationEmail(db, mail, BASE, u.id));
    assert.deepEqual(outcomes, ["sent", "sent", "sent", "rate_limited", "rate_limited"]);
  });

  it("the database refuses a token that outlives 7 days or has a malformed hash", async () => {
    const u = await makeUser("chk", "OWNER");
    await assert.rejects(db.authToken.create({ data: { farmId: u.farmId, userId: u.id, purpose: "PASSWORD_RESET", tokenHash: "a".repeat(64), expiresAt: new Date(Date.now() + 30 * 86_400_000) } }), /AuthToken_lifetime_chk/);
    await assert.rejects(db.authToken.create({ data: { farmId: u.farmId, userId: u.id, purpose: "PASSWORD_RESET", tokenHash: "NOT-HEX", expiresAt: new Date(Date.now() + 3_600_000) } }), /AuthToken_hash_shape_chk|too long|hash_shape/);
  });
});
