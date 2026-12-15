"use client";

import { BatteryFull, BatteryLow, BatteryMedium, Crosshair, Route, X } from "lucide-react";
import { STATUS_COLORS } from "@/components/map/map-layers";
import { STATUS_LABEL } from "@/components/map/herd-panel";
import { formatAgo } from "@/lib/devices/status";
import type { MapAnimal } from "@/lib/map/types";
import { cn } from "@/lib/utils";

interface AnimalCardProps {
  animal: MapAnimal;
  now: Date;
  showTrail: boolean;
  onToggleTrail: () => void;
  onCenter: () => void;
  onClose: () => void;
}

function speciesLabel(species: string): string {
  return species.charAt(0) + species.slice(1).toLowerCase();
}

export function AnimalCard({ animal, now, showTrail, onToggleTrail, onCenter, onClose }: AnimalCardProps) {
  const color = STATUS_COLORS[animal.status];
  const battery = animal.batteryLevel;
  const BatteryIcon = battery === null ? BatteryMedium : battery <= 20 ? BatteryLow : battery < 60 ? BatteryMedium : BatteryFull;

  return (
    <aside aria-label={`Animal ${animal.tag}`} className="glass pointer-events-auto w-full p-4 sm:w-72">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold tracking-tight text-white">{animal.tag}</p>
          <p className="truncate text-xs text-slate-400">
            {animal.name ? `${animal.name} · ` : ""}
            {speciesLabel(animal.species)}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close animal details"
          className="rounded-md p-1 text-slate-400 outline-none hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      <p
        className="mt-3 inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium"
        style={{ color, borderColor: `${color}55`, backgroundColor: `${color}1a` }}
      >
        <span className="size-1.5 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
        {STATUS_LABEL[animal.status]}
      </p>

      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
        <div>
          <dt className="text-slate-500">Last seen</dt>
          <dd className="text-slate-200">{formatAgo(animal.lastPingAt, now)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Battery</dt>
          <dd className="flex items-center gap-1 text-slate-200">
            <BatteryIcon className={cn("size-3.5", battery !== null && battery <= 20 ? "text-amber-400" : "text-slate-400")} aria-hidden="true" />
            {battery === null ? "Unknown" : `${battery}%`}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-slate-500">Position</dt>
          <dd className="font-mono text-slate-200">
            {animal.lat.toFixed(5)}, {animal.lng.toFixed(5)}
          </dd>
        </div>
      </dl>

      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={onCenter}
          className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/5 text-xs text-slate-200 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <Crosshair className="size-3.5" aria-hidden="true" /> Center
        </button>
        <button
          type="button"
          onClick={onToggleTrail}
          aria-pressed={showTrail}
          className={cn(
            "inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border text-xs outline-none focus-visible:ring-2 focus-visible:ring-emerald-400",
            showTrail ? "border-cyan-400/50 bg-cyan-400/15 text-cyan-200" : "border-white/10 bg-white/5 text-slate-200 hover:bg-white/10",
          )}
        >
          <Route className="size-3.5" aria-hidden="true" /> 24 h trail
        </button>
      </div>
    </aside>
  );
}
