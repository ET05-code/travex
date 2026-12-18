"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getTenantSession } from "@/lib/session";
import { TeamError, changeMemberRole, createInvitation, removeMember, revokeInvitation, type Actor } from "@/lib/team/members";
import { RecoveryError, issueAdminReset } from "@/lib/auth/recovery";
import { canManageTeam } from "@/lib/team/policy";
import type { TeamActionState } from "./team-state";

const FORBIDDEN: TeamActionState = { ok: false, message: "Only owners and admins can manage the team." };

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/** The acting user and farm come from the session cookie. Nothing in the form can name either. */
async function actor(): Promise<Actor | null> {
  const session = await getTenantSession();
  if (!canManageTeam(session.user.role)) return null;
  return { id: session.user.id, farmId: session.tenant.id, role: session.user.role, label: session.user.email };
}

async function run(work: (who: Actor) => Promise<TeamActionState>): Promise<TeamActionState> {
  const who = await actor();
  if (!who) return FORBIDDEN;
  try {
    const result = await work(who);
    revalidatePath("/dashboard/settings");
    return result;
  } catch (error) {
    if (error instanceof TeamError || error instanceof RecoveryError) return { ok: false, message: error.message };
    console.error("team action failed:", error);
    return { ok: false, message: "Something went wrong. Please try again." };
  }
}

export async function inviteAction(_previous: TeamActionState, formData: FormData): Promise<TeamActionState> {
  return run(async (who) => {
    const created = await createInvitation(db, who, { email: text(formData, "email"), role: text(formData, "role") });
    return { ok: true, message: "Invitation created.", inviteToken: created.token, inviteEmail: created.email };
  });
}

export async function revokeInviteAction(_previous: TeamActionState, formData: FormData): Promise<TeamActionState> {
  return run(async (who) => {
    const done = await revokeInvitation(db, who, text(formData, "invitationId"));
    return done ? { ok: true, message: "Invitation revoked." } : { ok: false, message: "That invitation was not found." };
  });
}

export async function changeRoleAction(_previous: TeamActionState, formData: FormData): Promise<TeamActionState> {
  return run(async (who) => {
    await changeMemberRole(db, who, text(formData, "memberId"), text(formData, "role"));
    return { ok: true, message: "Role updated." };
  });
}

export async function removeMemberAction(_previous: TeamActionState, formData: FormData): Promise<TeamActionState> {
  return run(async (who) => {
    await removeMember(db, who, text(formData, "memberId"));
    return { ok: true, message: "Member removed." };
  });
}

export async function resetPasswordLinkAction(_previous: TeamActionState, formData: FormData): Promise<TeamActionState> {
  return run(async (who) => {
    const issued = await issueAdminReset(db, who, text(formData, "memberId"));
    return { ok: true, message: "Reset link created.", resetToken: issued.token, resetFor: issued.memberName };
  });
}
