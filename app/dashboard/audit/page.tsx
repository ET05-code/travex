import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listAudit } from "@/lib/audit/log";
import { db } from "@/lib/db";
import { getTenantSession } from "@/lib/session";
import { canManageTeam } from "@/lib/team/policy";

export const metadata: Metadata = { title: "Activity log" };

const PAGE = 50;
const FILTERS = [
  { label: "Everything", value: "" },
  { label: "Sign-ins", value: "auth." },
  { label: "Team", value: "team." },
  { label: "Devices", value: "device." },
  { label: "Bridges", value: "gateway." },
  { label: "Fences", value: "geofence." },
] as const;

const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "medium", timeZone: "UTC" });

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ action?: string; before?: string }> }) {
  const session = await getTenantSession();
  if (!canManageTeam(session.user.role)) notFound(); // owners and admins only; everyone else sees nothing here

  const { action, before } = await searchParams;
  const filter = FILTERS.find((f) => f.value === (action ?? ""))?.value ?? "";
  const beforeDate = before && !Number.isNaN(Date.parse(before)) ? new Date(before) : undefined;
  const events = await listAudit(db, session.tenant.id, { limit: PAGE + 1, before: beforeDate, action: filter || undefined });
  const page = events.slice(0, PAGE);
  const older = events.length > PAGE ? page[page.length - 1]?.createdAt.toISOString() : undefined;
  const link = (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    const text = q.toString();
    return `/dashboard/audit${text ? `?${text}` : ""}`;
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-white">Activity log</h1>
        <p className="text-sm text-slate-400">Who changed what in {session.tenant.name}. Entries cannot be edited or deleted from the app. Times are UTC.</p>
      </header>

      <nav aria-label="Filter" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link key={f.label} href={link({ action: f.value })} aria-current={f.value === filter ? "page" : undefined}
            className={`rounded-full border px-3 py-1 text-xs outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${f.value === filter ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-200" : "border-white/10 text-slate-300 hover:bg-white/5"}`}>
            {f.label}
          </Link>
        ))}
      </nav>

      {page.length === 0 ? (
        <p className="rounded-xl border border-white/10 bg-slate-900/60 p-6 text-sm text-slate-400">Nothing recorded yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Recent activity</caption>
            <thead className="bg-white/5 text-xs uppercase tracking-wide text-slate-400">
              <tr><th scope="col" className="px-3 py-2">When</th><th scope="col" className="px-3 py-2">Who</th><th scope="col" className="px-3 py-2">What</th></tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {page.map((e) => (
                <tr key={e.id} data-action={e.action}>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-400">{when.format(e.createdAt)}</td>
                  <td className="px-3 py-2 text-slate-200">{e.actorLabel}</td>
                  <td className="px-3 py-2 text-slate-100">{e.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {older ? <Link href={link({ action: filter, before: older })} className="inline-block text-sm text-emerald-300 underline-offset-4 hover:underline">Older entries</Link> : null}
    </div>
  );
}
