import type { Metadata } from "next";
import { CreateFenceForm } from "@/components/dashboard/create-fence-form";
import { db } from "@/lib/db";
import { humanize } from "@/lib/format";
import { getTenantSession } from "@/lib/session";
import { canWrite } from "@/lib/tenant";
import { listGeofences } from "@/lib/spatial/geofences";
import { listAlerts } from "@/lib/spatial/alerts";
import { formatCoordinates, timeAgo } from "@/lib/format";
import { deleteGeofenceAction, toggleGeofenceAction } from "./actions";

export const metadata: Metadata = { title: "Geofences & Alerts" };

export default async function GeofencesPage() {
  const session = await getTenantSession();
  const farmId = session.tenant.id;
  const writable = canWrite(session.user.role);

  const [fences, alerts] = await Promise.all([listGeofences(db, farmId), listAlerts(db, farmId, { limit: 30 })]);
  const open = alerts.filter((alert) => alert.status === "OPEN");
  const recent = alerts.filter((alert) => alert.status === "RESOLVED").slice(0, 8);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-white">Geofences &amp; Alerts</h1>
        <p className="text-sm text-slate-400">Virtual boundaries for {session.tenant.name}.</p>
      </header>

      <section aria-labelledby="alerts-heading" className="space-y-2">
        <h2 id="alerts-heading" className="text-sm font-semibold text-white">
          Active alerts ({open.length})
        </h2>
        {open.length === 0 ? (
          <p className="rounded-xl border border-white/10 bg-slate-900/60 p-4 text-sm text-slate-400">
            No animal is outside its rules right now.
          </p>
        ) : (
          <ul className="divide-y divide-white/5 rounded-xl border border-red-500/20 bg-red-500/5">
            {open.map((alert) => (
              <li key={alert.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm">
                <span className="text-slate-100">
                  <span className="font-mono">{alert.tagNumber}</span>
                  {alert.animalName ? ` · ${alert.animalName}` : ""}
                  <span className="ml-2 text-red-300">
                    {alert.geofenceType === "KEEP_OUT" ? "entered" : "left"} {alert.geofenceName}
                  </span>
                </span>
                <span className="text-xs text-slate-400">
                  since {timeAgo(alert.openedAt)}
                  {alert.episodes > 1 ? ` · ${alert.episodes}${alert.episodes === 2 ? "nd" : alert.episodes === 3 ? "rd" : "th"} time` : ""}
                  {" · "}
                  <span className="font-mono">{formatCoordinates(alert.lat, alert.lng)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {recent.length > 0 ? (
          <details className="rounded-xl border border-white/10 bg-slate-900/40 text-sm">
            <summary className="cursor-pointer px-4 py-2.5 text-slate-300 outline-none focus-visible:ring-2 focus-visible:ring-emerald-400">
              Recently resolved ({recent.length})
            </summary>
            <ul className="divide-y divide-white/5 border-t border-white/5">
              {recent.map((alert) => (
                <li key={alert.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-slate-400">
                  <span>
                    <span className="font-mono text-slate-300">{alert.tagNumber}</span> · {alert.geofenceName}
                  </span>
                  <span className="text-xs">back inside {timeAgo(alert.resolvedAt)}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <section aria-labelledby="fences-heading" className="space-y-2">
        <h2 id="fences-heading" className="text-sm font-semibold text-white">
          Geofences ({fences.length})
        </h2>
        {fences.length === 0 ? (
          <p className="rounded-xl border border-white/10 bg-slate-900/60 p-4 text-sm text-slate-400">
            No geofences yet.
          </p>
        ) : (
          <ul className="divide-y divide-white/5 rounded-xl border border-white/10 bg-slate-900/60">
            {fences.map((fence) => (
              <li key={fence.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-100">{fence.name}</p>
                  <p className="text-xs text-slate-500">
                    {humanize(fence.type)} · {fence.areaHectares.toFixed(1)} ha ·{" "}
                    {fence.isActive ? "Active" : "Inactive"}
                  </p>
                </div>
                {writable ? (
                  <div className="flex items-center gap-2">
                    <form action={toggleGeofenceAction}>
                      <input type="hidden" name="id" value={fence.id} />
                      <input type="hidden" name="next" value={String(!fence.isActive)} />
                      <button type="submit" className="h-8 rounded-md border border-white/10 px-3 text-xs text-slate-200 outline-none hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-emerald-400/60">
                        {fence.isActive ? "Deactivate" : "Activate"}
                      </button>
                    </form>
                    <form action={deleteGeofenceAction}>
                      <input type="hidden" name="id" value={fence.id} />
                      <button type="submit" className="h-8 rounded-md border border-red-500/30 px-3 text-xs text-red-300 outline-none hover:bg-red-500/10 focus-visible:ring-2 focus-visible:ring-red-400/60">
                        Delete
                      </button>
                    </form>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {writable ? <CreateFenceForm /> : null}
    </div>
  );
}
