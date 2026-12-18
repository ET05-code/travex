import type { Metadata } from "next";
import { db } from "@/lib/db";
import Link from "next/link";
import { getTenantSession } from "@/lib/session";
import { EmailStatus } from "@/components/settings/email-status";
import { getMailer } from "@/lib/mail/shared";
import { TeamPanel } from "@/components/settings/team-panel";
import { listMembers, listPendingInvitations } from "@/lib/team/members";
import { assignableRoles, canManageMember, canManageTeam } from "@/lib/team/policy";
import { PLAN_LABELS } from "@/lib/tenant";

export const metadata: Metadata = { title: "Tenant Settings" };

export default async function SettingsPage() {
  const session = await getTenantSession();

  const role = session.user.role;
  const me = await db.user.findUnique({ where: { id: session.user.id }, select: { email: true, emailVerifiedAt: true } });
  const [members, invitations] = await Promise.all([
    listMembers(db, session.tenant.id),
    canManageTeam(role) ? listPendingInvitations(db, session.tenant.id) : Promise.resolve([]),
  ]);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 p-4 sm:p-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-white">Tenant Settings</h1>
        <p className="text-sm text-slate-400">Your organisation and the people who can sign in to it.</p>
        {canManageTeam(role) ? (
          <Link href="/dashboard/audit" className="mt-2 inline-block text-sm text-emerald-300 underline-offset-4 hover:underline">View the activity log</Link>
        ) : null}
      </header>

      <section aria-labelledby="org-heading" className="rounded-xl border border-white/10 bg-slate-900/60 p-5">
        <h2 id="org-heading" className="mb-3 text-sm font-semibold text-white">Organisation</h2>
        <dl className="grid gap-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-slate-500">Name</dt>
            <dd className="text-slate-100">{session.tenant.name}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Workspace address</dt>
            <dd className="font-mono text-slate-100">{session.tenant.slug}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Plan</dt>
            <dd className="text-slate-100">{PLAN_LABELS[session.tenant.plan]}</dd>
          </div>
        </dl>
      </section>

      {me?.email ? <EmailStatus email={me.email} verified={me.emailVerifiedAt !== null} canSend={getMailer() !== null} /> : null}

      <TeamPanel
        canManage={canManageTeam(role)}
        assignable={assignableRoles(role)}
        members={members.map((m) => ({
          id: m.id,
          fullName: m.fullName,
          contact: m.email ?? m.phone ?? "",
          role: m.role,
          isYou: m.id === session.user.id,
          manageable: m.id !== session.user.id && canManageMember(role, m.role),
        }))}
        invitations={invitations.map((i) => ({ id: i.id, email: i.email, role: i.role, expiresAt: i.expiresAt.toISOString() }))}
      />
    </div>
  );
}
