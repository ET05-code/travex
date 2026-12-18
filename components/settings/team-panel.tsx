"use client";

import { useActionState, useState, useTransition, type FormEvent } from "react";
import { Check, Copy, KeyRound, Loader2, TriangleAlert, UserPlus, Users } from "lucide-react";
import { changeRoleAction, inviteAction, removeMemberAction, resetPasswordLinkAction, revokeInviteAction } from "@/app/dashboard/settings/team-actions";
import { TEAM_INITIAL, type TeamActionState } from "@/app/dashboard/settings/team-state";
import { ROLE_LABELS, type TenantRole } from "@/lib/tenant";

export interface MemberRow {
  id: string;
  fullName: string;
  contact: string;
  role: TenantRole;
  isYou: boolean;
  /** Whether the signed-in user may change or remove this person (decided on the server). */
  manageable: boolean;
}

export interface InvitationRow {
  id: string;
  email: string;
  role: TenantRole;
  expiresAt: string;
}

const inputClass =
  "h-10 w-full rounded-md border border-white/10 bg-white/5 px-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/20";
const smallButton = "h-8 rounded-md px-2 text-xs outline-none focus-visible:ring-2";

function InviteLink({ state, onDone }: { state: TeamActionState; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const link = `${typeof window === "undefined" ? "" : window.location.origin}/invite/${state.inviteToken ?? ""}`;
  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be blocked; the text is selectable.
    }
  }
  return (
    <section aria-label="Invitation link" className="space-y-3 rounded-xl border border-amber-400/30 bg-amber-400/5 p-4">
      <p className="flex items-start gap-2 text-sm text-amber-200">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          Send this link to <strong>{state.inviteEmail}</strong>. It works once, for 7 days, and is shown <strong>only now</strong>.
          Travex does not send email itself.
        </span>
      </p>
      <div className="flex items-center gap-2">
        <code data-testid="invite-link" className="min-w-0 flex-1 select-all break-all rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs text-emerald-200">{link}</code>
        <button type="button" onClick={copy} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-white/10 px-3 text-xs text-slate-200 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-emerald-400">
          {copied ? <Check className="size-3.5 text-emerald-300" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
      <div className="flex justify-end">
        <button type="button" onClick={onDone} className="h-9 rounded-lg bg-emerald-500 px-4 text-sm font-medium text-slate-950 outline-none hover:bg-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-300">I have sent it</button>
      </div>
    </section>
  );
}

function ResetLink({ member }: { member: MemberRow }) {
  const [state, action, pending] = useActionState<TeamActionState, FormData>(resetPasswordLinkAction, TEAM_INITIAL);
  const [copied, setCopied] = useState(false);
  const [hidden, setHidden] = useState(false);
  const link = `${typeof window === "undefined" ? "" : window.location.origin}/reset-password/${state.resetToken ?? ""}`;
  if (state.ok && state.resetToken && !hidden) {
    return (
      <span className="flex w-full flex-col gap-2 rounded-lg border border-amber-400/30 bg-amber-400/5 p-3 text-xs">
        <span className="text-amber-200">Give this to <strong>{state.resetFor}</strong> yourself. It works once, for 24 hours, and is shown <strong>only now</strong>. They will be signed out everywhere when they use it.</span>
        <span className="flex items-center gap-2">
          <code data-testid="reset-link" className="min-w-0 flex-1 select-all break-all rounded border border-white/10 bg-black/40 px-2 py-1.5 font-mono text-emerald-200">{link}</code>
          <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); } catch { /* the text is selectable */ } }} className={`${smallButton} border border-white/10 text-slate-200 hover:bg-white/10 focus-visible:ring-emerald-400`}>{copied ? "Copied" : "Copy"}</button>
          <button type="button" onClick={() => setHidden(true)} className={`${smallButton} bg-emerald-500 px-2.5 font-medium text-slate-950 hover:bg-emerald-400 focus-visible:ring-emerald-300`}>Done</button>
        </span>
      </span>
    );
  }
  return (
    <form action={action} className="inline-flex items-center gap-2">
      <input type="hidden" name="memberId" value={member.id} />
      <button type="submit" disabled={pending} aria-label={`Create a password reset link for ${member.fullName}`} className={`${smallButton} inline-flex items-center gap-1 text-slate-300 hover:bg-white/10 focus-visible:ring-emerald-400 disabled:opacity-60`}>
        {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <KeyRound className="size-3.5" aria-hidden="true" />}
        Reset password
      </button>
      {!state.ok && state.message ? <span role="alert" className="text-red-300">{state.message}</span> : null}
    </form>
  );
}

function RoleSelect({ member, roles }: { member: MemberRow; roles: TenantRole[] }) {
  const [state, action, pending] = useActionState<TeamActionState, FormData>(changeRoleAction, TEAM_INITIAL);
  const [, startTransition] = useTransition();
  function change(event: FormEvent<HTMLSelectElement>): void {
    const data = new FormData();
    data.set("memberId", member.id);
    data.set("role", event.currentTarget.value);
    startTransition(() => action(data));
  }
  return (
    <span className="inline-flex items-center gap-2">
      <select aria-label={`Role for ${member.fullName}`} defaultValue={member.role} onChange={change} disabled={pending} className="h-8 rounded-md border border-white/10 bg-slate-900 px-2 text-xs text-slate-200 outline-none focus-visible:ring-2 focus-visible:ring-emerald-400">
        {roles.map((role) => (<option key={role} value={role}>{ROLE_LABELS[role]}</option>))}
      </select>
      {!state.ok && state.message ? <span role="alert" className="text-xs text-red-300">{state.message}</span> : null}
    </span>
  );
}

function RemoveButton({ member }: { member: MemberRow }) {
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState<TeamActionState, FormData>(removeMemberAction, TEAM_INITIAL);
  if (!confirming) {
    return <button type="button" onClick={() => setConfirming(true)} aria-label={`Remove ${member.fullName}`} className={`${smallButton} text-red-300 hover:bg-red-500/10 focus-visible:ring-red-400`}>Remove</button>;
  }
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 text-xs">
      <input type="hidden" name="memberId" value={member.id} />
      <span className="text-red-200">They are signed out and lose access.</span>
      <button type="submit" disabled={pending} className={`${smallButton} bg-red-500 px-2.5 font-medium text-white hover:bg-red-400 focus-visible:ring-red-300 disabled:opacity-60`}>
        {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : "Remove"}
      </button>
      <button type="button" onClick={() => setConfirming(false)} className={`${smallButton} border border-white/10 px-2.5 text-slate-300 hover:bg-white/10 focus-visible:ring-emerald-400`}>Cancel</button>
      {!state.ok && state.message ? <span role="alert" className="text-red-300">{state.message}</span> : null}
    </form>
  );
}

function RevokeInvite({ invitation }: { invitation: InvitationRow }) {
  const [state, action, pending] = useActionState<TeamActionState, FormData>(revokeInviteAction, TEAM_INITIAL);
  return (
    <form action={action} className="inline-flex items-center gap-2">
      <input type="hidden" name="invitationId" value={invitation.id} />
      <button type="submit" disabled={pending} aria-label={`Revoke invitation for ${invitation.email}`} className={`${smallButton} text-red-300 hover:bg-red-500/10 focus-visible:ring-red-400 disabled:opacity-60`}>Revoke</button>
      {!state.ok && state.message ? <span role="alert" className="text-xs text-red-300">{state.message}</span> : null}
    </form>
  );
}

export function TeamPanel({
  members, invitations, assignable, canManage,
}: { members: MemberRow[]; invitations: InvitationRow[]; assignable: TenantRole[]; canManage: boolean }) {
  const [state, formAction] = useActionState<TeamActionState, FormData>(inviteAction, TEAM_INITIAL);
  const [pending, startTransition] = useTransition();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const revealing = state.ok && state.inviteToken && dismissed !== state.inviteToken;

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    startTransition(() => formAction(data));
    form.reset();
  }

  return (
    <section aria-labelledby="members-heading" className="space-y-4 rounded-xl border border-white/10 bg-slate-900/60 p-5">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 inline-flex size-8 items-center justify-center rounded-lg bg-emerald-400/10 text-emerald-300"><Users className="size-4" aria-hidden="true" /></span>
        <div>
          <h2 id="members-heading" className="text-sm font-semibold text-white">Team ({members.length})</h2>
          <p className="text-xs text-slate-400">Owners and admins invite people and set what they can do. Viewers can look but never change anything.</p>
        </div>
      </div>

      {revealing ? <InviteLink state={state} onDone={() => setDismissed(state.inviteToken ?? null)} /> : null}

      {canManage ? (
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[1.6fr_1fr_auto] sm:items-end">
          <div className="space-y-1.5">
            <label htmlFor="invite-email" className="text-xs text-slate-400">Email to invite</label>
            <input id="invite-email" name="email" type="email" required maxLength={254} placeholder="name@example.com" className={inputClass} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="invite-role" className="text-xs text-slate-400">Role</label>
            <select id="invite-role" name="role" defaultValue={assignable.includes("manager") ? "manager" : assignable[0]} className={inputClass}>
              {assignable.map((role) => (<option key={role} value={role}>{ROLE_LABELS[role]}</option>))}
            </select>
          </div>
          <button type="submit" disabled={pending} className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-emerald-500 px-4 text-sm font-medium text-slate-950 outline-none hover:bg-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-60">
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <UserPlus className="size-4" aria-hidden="true" />}
            Create invite
          </button>
        </form>
      ) : null}
      {!state.ok && state.message ? <p role="alert" className="text-sm text-red-300">{state.message}</p> : null}

      <ul className="divide-y divide-white/5 rounded-lg border border-white/10">
        {members.map((member) => (
          <li key={member.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2.5 text-sm">
            <div className="min-w-0">
              <p className="truncate text-slate-100">
                {member.fullName}
                {member.isYou ? <span className="ml-2 text-xs text-emerald-300">You</span> : null}
              </p>
              <p className="truncate text-xs text-slate-500">{member.contact}</p>
            </div>
            {member.manageable ? (
              <span className="flex flex-wrap items-center gap-2">
                <RoleSelect member={member} roles={assignable} />
                <ResetLink member={member} />
                <RemoveButton member={member} />
              </span>
            ) : (
              <span className="rounded-full bg-white/5 px-2.5 py-0.5 text-xs text-slate-300">{ROLE_LABELS[member.role]}</span>
            )}
          </li>
        ))}
      </ul>

      {invitations.length > 0 ? (
        <div>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Open invitations</h3>
          <ul className="divide-y divide-white/5 rounded-lg border border-white/10">
            {invitations.map((invitation) => (
              <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                <span className="text-slate-200">
                  {invitation.email} <span className="ml-1 rounded-full bg-white/5 px-2 py-0.5 text-xs text-slate-400">{ROLE_LABELS[invitation.role]}</span>
                </span>
                <span className="flex items-center gap-3 text-xs text-slate-500">
                  expires {new Date(invitation.expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                  {canManage ? <RevokeInvite invitation={invitation} /> : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
