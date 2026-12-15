import type { Metadata } from "next";
import { db } from "@/lib/db";
import { getTenantSession } from "@/lib/session";
import { PLAN_LABELS, ROLE_LABELS, type TenantRole } from "@/lib/tenant";

export const metadata: Metadata = { title: "Tenant Settings" };

export default async function SettingsPage() {
  const session = await getTenantSession();

  // Explicit select: the password hash must never leave the database layer.
  const members = await db.user.findMany({
    where: { farmId: session.tenant.id },
    select: { id: true, fullName: true, email: true, phone: true, role: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 p-4 sm:p-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-white">Tenant Settings</h1>
        <p className="text-sm text-slate-400">Your organisation and the people who can sign in to it.</p>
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

      <section aria-labelledby="members-heading" className="rounded-xl border border-white/10 bg-slate-900/60">
        <h2 id="members-heading" className="border-b border-white/10 px-5 py-3 text-sm font-semibold text-white">
          Members ({members.length})
        </h2>
        <ul className="divide-y divide-white/5">
          {members.map((member) => (
            <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
              <div className="min-w-0">
                <p className="truncate text-slate-100">
                  {member.fullName}
                  {member.id === session.user.id ? <span className="ml-2 text-xs text-emerald-300">You</span> : null}
                </p>
                <p className="truncate text-xs text-slate-500">{member.email ?? member.phone}</p>
              </div>
              <span className="rounded-full bg-white/5 px-2.5 py-0.5 text-xs text-slate-300">
                {ROLE_LABELS[member.role.toLowerCase() as TenantRole]}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
