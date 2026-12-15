"use client";

import { Layers } from "lucide-react";
import { FENCE_COLORS, STATUS_COLORS } from "@/components/map/map-layers";
import { cn } from "@/lib/utils";

export interface LayerToggles {
  fences: boolean;
  animals: boolean;
}

interface MapLegendProps {
  toggles: LayerToggles;
  onToggle: (key: keyof LayerToggles) => void;
  satelliteAvailable: boolean;
  satellite: boolean;
  onToggleSatellite: () => void;
}

const ITEMS = [
  { color: STATUS_COLORS.ok, label: "Healthy" },
  { color: STATUS_COLORS.breach, label: "Outside fence" },
  { color: STATUS_COLORS.low_battery, label: "Low battery" },
  { color: STATUS_COLORS.offline, label: "Offline" },
] as const;

function Toggle({ label, pressed, onClick }: { label: string; pressed: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "rounded-md border px-2 py-1 text-xs outline-none focus-visible:ring-2 focus-visible:ring-emerald-400",
        pressed ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-200" : "border-white/10 text-slate-500 line-through",
      )}
    >
      {label}
    </button>
  );
}

export function MapLegend({ toggles, onToggle, satelliteAvailable, satellite, onToggleSatellite }: MapLegendProps) {
  return (
    <section aria-label="Map legend and layers" className="glass pointer-events-auto hidden p-3 sm:block">
      <p className="mb-2 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
        <Layers className="size-3.5" aria-hidden="true" /> Layers
      </p>
      <div className="mb-3 flex flex-wrap gap-1.5">
        <Toggle label="Animals" pressed={toggles.animals} onClick={() => onToggle("animals")} />
        <Toggle label="Fences" pressed={toggles.fences} onClick={() => onToggle("fences")} />
        {satelliteAvailable ? <Toggle label="Satellite" pressed={satellite} onClick={onToggleSatellite} /> : null}
      </div>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-slate-300">
        {ITEMS.map((item) => (
          <li key={item.label} className="flex items-center gap-2">
            <span className="size-2.5 rounded-full" style={{ backgroundColor: item.color }} aria-hidden="true" />
            {item.label}
          </li>
        ))}
        <li className="flex items-center gap-2">
          <span className="h-0.5 w-3 rounded" style={{ backgroundColor: FENCE_COLORS.KEEP_IN }} aria-hidden="true" /> Keep in
        </li>
        <li className="flex items-center gap-2">
          <span className="h-0.5 w-3 rounded" style={{ backgroundColor: FENCE_COLORS.KEEP_OUT }} aria-hidden="true" /> Keep out
        </li>
      </ul>
    </section>
  );
}
