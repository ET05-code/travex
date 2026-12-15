"use client";

import { useMemo, useState } from "react";
import { BatteryLow, ChevronLeft, ChevronRight, Search, ShieldAlert, WifiOff } from "lucide-react";
import { STATUS_COLORS } from "@/components/map/map-layers";
import { formatAgo } from "@/lib/devices/status";
import type { AnimalStatus, MapAnimal } from "@/lib/map/types";
import { cn } from "@/lib/utils";

type Filter = "all" | AnimalStatus;

const FILTERS: ReadonlyArray<{ id: Filter; label: string }> = [
  { id: "all", label: "All" },
  { id: "breach", label: "Alerts" },
  { id: "offline", label: "Offline" },
  { id: "low_battery", label: "Low battery" },
];

const SEVERITY: Record<AnimalStatus, number> = { breach: 0, offline: 1, low_battery: 2, ok: 3 };

export const STATUS_LABEL: Record<AnimalStatus, string> = {
  ok: "Healthy",
  breach: "Outside fence",
  offline: "Offline",
  low_battery: "Low battery",
};

interface HerdPanelProps {
  animals: readonly MapAnimal[];
  unlocated: number;
  selectedId: string | null;
  now: Date;
  open: boolean;
  onToggle: () => void;
  onSelect: (animal: MapAnimal) => void;
}

export function HerdPanel({ animals, unlocated, selectedId, now, open, onToggle, onSelect }: HerdPanelProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const counts = useMemo(() => {
    const result: Record<Filter, number> = { all: animals.length, breach: 0, offline: 0, low_battery: 0, ok: 0 };
    for (const animal of animals) result[animal.status] += 1;
    return result;
  }, [animals]);

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return animals
      .filter((animal) => filter === "all" || animal.status === filter)
      .filter((animal) => term === "" || animal.tag.toLowerCase().includes(term) || (animal.name ?? "").toLowerCase().includes(term))
      .sort((a, b) => SEVERITY[a.status] - SEVERITY[b.status] || a.tag.localeCompare(b.tag));
  }, [animals, filter, query]);

  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggle}
        aria-label="Open herd list"
        className="glass pointer-events-auto flex h-11 items-center gap-2 px-3 text-sm text-slate-200 outline-none hover:bg-slate-900/80 focus-visible:ring-2 focus-visible:ring-emerald-400"
      >
        <ChevronRight className="size-4" aria-hidden="true" />
        Herd
        <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs tabular-nums">{animals.length}</span>
        {counts.breach > 0 ? (
          <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-xs tabular-nums text-red-300">{counts.breach}</span>
        ) : null}
      </button>
    );
  }

  return (
    <section aria-label="Herd list" className="glass pointer-events-auto flex max-h-full w-full flex-col overflow-hidden sm:w-80">
      <header className="flex items-center justify-between gap-2 px-4 pt-3">
        <h2 className="text-sm font-semibold text-white">
          Herd <span className="ml-1 text-xs font-normal text-slate-400">{animals.length} tracked</span>
        </h2>
        <button
          type="button"
          onClick={onToggle}
          aria-label="Collapse herd list"
          className="rounded-md p-1 text-slate-400 outline-none hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
        </button>
      </header>

      <div className="px-4 pt-2">
        <label className="relative block">
          <span className="sr-only">Search animals</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search tag or name"
            className="h-9 w-full rounded-lg border border-white/10 bg-white/5 pl-8 pr-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/20"
          />
        </label>
      </div>

      <div className="flex flex-wrap gap-1.5 px-4 py-2" role="group" aria-label="Filter animals">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-emerald-400",
              filter === item.id
                ? "border-emerald-400/50 bg-emerald-400/15 text-emerald-200"
                : "border-white/10 text-slate-400 hover:bg-white/5",
            )}
          >
            {item.label} <span className="tabular-nums opacity-70">{counts[item.id]}</span>
          </button>
        ))}
      </div>

      <ul className="scroll-thin min-h-0 flex-1 divide-y divide-white/5 overflow-y-auto border-t border-white/5" aria-label="Animals">
        {visible.length === 0 ? (
          <li className="px-4 py-6 text-center text-sm text-slate-500">No animals match.</li>
        ) : (
          visible.map((animal) => (
            <li key={animal.id}>
              <button
                type="button"
                onClick={() => onSelect(animal)}
                aria-current={animal.id === selectedId}
                className={cn(
                  "flex w-full items-center gap-3 px-4 py-2.5 text-left outline-none transition-colors hover:bg-white/5 focus-visible:bg-white/10",
                  animal.id === selectedId && "bg-cyan-400/10",
                )}
              >
                <span
                  className="size-2.5 shrink-0 rounded-full shadow-[0_0_10px_currentColor]"
                  style={{ backgroundColor: STATUS_COLORS[animal.status], color: STATUS_COLORS[animal.status] }}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-100">
                    {animal.tag}
                    {animal.name ? <span className="ml-1.5 font-normal text-slate-400">{animal.name}</span> : null}
                  </span>
                  <span className="block truncate text-xs text-slate-500">
                    {STATUS_LABEL[animal.status]} · {formatAgo(animal.lastPingAt, now)}
                  </span>
                </span>
                {animal.status === "breach" ? <ShieldAlert className="size-4 text-red-400" aria-label="Outside fence" /> : null}
                {animal.status === "offline" ? <WifiOff className="size-4 text-slate-500" aria-label="Offline" /> : null}
                {animal.status === "low_battery" ? <BatteryLow className="size-4 text-amber-400" aria-label="Low battery" /> : null}
              </button>
            </li>
          ))
        )}
      </ul>

      {unlocated > 0 ? (
        <footer className="border-t border-white/5 px-4 py-2 text-xs text-slate-500">
          {unlocated} animal{unlocated === 1 ? "" : "s"} without a position yet
        </footer>
      ) : null}
    </section>
  );
}
