import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { assignableRoles, canManageMember, canManageTeam, isTeamRole } from "../lib/team/policy";
import { hashInviteToken, looksLikeInviteToken } from "../lib/team/members";
import { passwordProblem } from "../lib/validation/password";
import type { TenantRole } from "../lib/tenant";

const ROLES: TenantRole[] = ["owner", "admin", "manager", "viewer"];

describe("team policy", () => {
  it("only owners and admins manage the team", () => {
    assert.deepEqual(ROLES.filter(canManageTeam), ["owner", "admin"]);
  });

  it("an owner can grant admin, manager and viewer; an admin only manager and viewer; others nothing", () => {
    assert.deepEqual(assignableRoles("owner"), ["admin", "manager", "viewer"]);
    assert.deepEqual(assignableRoles("admin"), ["manager", "viewer"]);
    assert.deepEqual(assignableRoles("manager"), []);
    assert.deepEqual(assignableRoles("viewer"), []);
  });

  it("nobody can ever grant owner", () => {
    for (const actor of ROLES) assert.equal(assignableRoles(actor).includes("owner"), false, actor);
  });

  it("you can only manage members ranked strictly below you (full table)", () => {
    const expected: Record<string, boolean> = {
      "owner>owner": false, "owner>admin": true, "owner>manager": true, "owner>viewer": true,
      "admin>owner": false, "admin>admin": false, "admin>manager": true, "admin>viewer": true,
      "manager>owner": false, "manager>admin": false, "manager>manager": false, "manager>viewer": false,
      "viewer>owner": false, "viewer>admin": false, "viewer>manager": false, "viewer>viewer": false,
    };
    for (const actor of ROLES) {
      for (const target of ROLES) assert.equal(canManageMember(actor, target), expected[`${actor}>${target}`], `${actor} -> ${target}`);
    }
  });

  it("no one can escalate: anything you may assign is something you may also manage", () => {
    for (const actor of ROLES) for (const role of assignableRoles(actor)) assert.equal(canManageMember(actor, role), true);
  });

  it("recognises role names strictly", () => {
    assert.equal(isTeamRole("owner"), true);
    for (const bad of ["OWNER", "root", "", null, undefined, 1]) assert.equal(isTeamRole(bad), false);
  });
});

describe("invitation tokens and passwords", () => {
  it("recognises the token shape and hashes to 64 hex characters", () => {
    const token = `tvx_inv_${"A".repeat(43)}`;
    assert.equal(looksLikeInviteToken(token), true);
    assert.equal(looksLikeInviteToken(token + "x"), false);
    assert.equal(looksLikeInviteToken("tvx_gw_" + "A".repeat(43)), false);
    assert.equal(looksLikeInviteToken(""), false);
    assert.match(hashInviteToken(token), /^[0-9a-f]{64}$/);
    assert.notEqual(hashInviteToken(token), hashInviteToken(token.replace("A", "B")));
  });

  it("shares one password rule", () => {
    assert.equal(passwordProblem("Travex-test-9"), null);
    assert.match(passwordProblem("short1") ?? "", /at least 8/);
    assert.match(passwordProblem("abcdefghij") ?? "", /letter and one number/);
    assert.match(passwordProblem("12345678") ?? "", /letter and one number/);
    assert.match(passwordProblem("a1".repeat(70)) ?? "", /128/);
  });
});
