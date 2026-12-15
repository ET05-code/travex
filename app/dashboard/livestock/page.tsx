import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { AddAnimalForm } from "@/components/dashboard/add-animal-form";
import { db } from "@/lib/db";
import { formatCoordinates, humanize, timeAgo } from "@/lib/format";
import { getTenantSession } from "@/lib/session";
import { canWrite } from "@/lib/tenant";
import { LOW_BATTERY_THRESHOLD, getHerd, type HerdRow } from "@/lib/spatial/locations";

export const metadata: Metadata = { title: "Livestock Directory" };

interface PageProps {
  searchParams: Promise<{ q?: string | string[] }>;
}

function StatusBadge({ animal }: { animal: HerdRow }) {
  if (animal.breaching) {
    return <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-xs font-medium text-red-300">Outside fence</span>;
  }
  if (!animal.sensorId) {
    return <span className="rounded-full bg-slate-500/15 px-2 py-0.5 text-xs text-slate-300">No device</span>;
  }
  if (animal.batteryLevel !== null && animal.batteryLevel <= LOW_BATTERY_THRESHOLD) {
    return <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-xs font-medium text-amber-300">Low battery</span>;
  }
  return (
    <span className="rounded-full bg-emerald-400/10 px-2 py-0.5 text-xs text-emerald-300">
      {humanize(animal.sensorStatus ?? "OFFLINE")}
    </span>
  );
}

export default async function LivestockPage({ searchParams }: PageProps) {
  const session = await getTenantSession();
  const params = await searchParams;
  const q = (Array.isArray(params.q) ? params.q[0] : params.q)?.trim() ?? "";

  const writable = canWrite(session.user.role);
  const [herd, freeDevices] = await Promise.all([
    getHerd(db, session.tenant.id, { search: q }),
    writable
      ? db.sensor.findMany({
          where: { farmId: session.tenant.id, status: { not: "DECOMMISSIONED" }, livestock: null },
          select: { id: true, macAddress: true },
          orderBy: { macAddress: "asc" },
        })
      : Promise.resolve([]),
  ]);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white">Livestock Directory</h1>
          <p className="text-sm text-slate-400">
            {herd.length} {herd.length === 1 ? "animal" : "animals"}
            {q ? ` matching “${q}”` : ""} on {session.tenant.name}
          </p>
        </div>

        <form method="get" role="search" className="relative w-full sm:w-72">
          <label htmlFor="herd-search" className="sr-only">Search by tag, name or device address</label>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
          <input
            id="herd-search"
            name="q"
            type="search"
            defaultValue={q}
            placeholder="Tag, name or device…"
            className="h-10 w-full rounded-lg border border-white/10 bg-white/5 pl-9 pr-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/20"
          />
        </form>
      </header>

      {writable ? <AddAnimalForm freeDevices={freeDevices} /> : null}

      {herd.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
          {q ? (
            <>
              No animals match “{q}”.{" "}
              <Link href="/dashboard/livestock" className="text-emerald-300 hover:underline">Clear search</Link>
            </>
          ) : (
            <>
              No animals yet. Add one above, or{" "}
              <Link href="/dashboard" className="text-emerald-300 hover:underline">load a sample herd from the Command Map</Link>
            </>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-white/10 bg-slate-900/60">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="border-b border-white/10 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Tag</th>
                <th scope="col" className="px-4 py-3 font-medium">Animal</th>
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
                <th scope="col" className="px-4 py-3 font-medium">Battery</th>
                <th scope="col" className="px-4 py-3 font-medium">Last seen</th>
                <th scope="col" className="px-4 py-3 font-medium">Position</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {herd.map((animal) => (
                <tr key={animal.livestockId} className="hover:bg-white/[0.03]">
                  <th scope="row" className="px-4 py-3 font-mono text-slate-100">{animal.tagNumber}</th>
                  <td className="px-4 py-3 text-slate-300">
                    {animal.name ?? "—"}
                    <span className="ml-2 text-xs text-slate-500">{humanize(animal.species)}</span>
                  </td>
                  <td className="px-4 py-3"><StatusBadge animal={animal} /></td>
                  <td className="px-4 py-3 tabular-nums text-slate-300">
                    {animal.batteryLevel === null ? "—" : `${animal.batteryLevel}%`}
                  </td>
                  <td className="px-4 py-3 text-slate-400">{timeAgo(animal.lastPingAt)}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-400">
                    {formatCoordinates(animal.lat, animal.lng)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
