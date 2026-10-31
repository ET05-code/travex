// components/dashboard/map-workspace.tsx
interface Point {
  x: number;
  y: number;
}

const PASTURE_A = "180,160 520,120 640,260 560,430 300,470 140,330";
const PASTURE_B = "700,300 960,250 1030,420 910,560 720,540";
const RIVER_PATH = "M0 590 C 200 550, 360 670, 560 620 S 900 670, 1200 630";

/** Sample animals inside their geofences (static placeholder positions). */
const HERD: readonly Point[] = [
  { x: 260, y: 230 },
  { x: 310, y: 300 },
  { x: 380, y: 210 },
  { x: 430, y: 290 },
  { x: 480, y: 200 },
  { x: 520, y: 330 },
  { x: 350, y: 380 },
  { x: 230, y: 330 },
  { x: 440, y: 380 },
  { x: 560, y: 290 },
  { x: 780, y: 380 },
  { x: 850, y: 330 },
  { x: 920, y: 430 },
  { x: 820, y: 480 },
  { x: 740, y: 450 },
];

/** Animals currently outside their geofence. */
const BREACHES: readonly Point[] = [
  { x: 1010, y: 560 },
  { x: 150, y: 530 },
];

/**
 * Full-bleed placeholder for the live map. Phase 2 mounts the real map
 * engine (MapLibre/Mapbox) into this container; the KPI overlay and the
 * surrounding shell stay unchanged.
 */
export function MapWorkspace() {
  return (
    <div
      className="absolute inset-0 overflow-hidden bg-gradient-to-br from-slate-950 via-[#071420] to-slate-950"
      role="img"
      aria-label="Map workspace preview showing two pasture geofences, livestock positions and two boundary breaches"
    >
      <div className="absolute inset-0 bg-telemetry-grid" aria-hidden="true" />

      <svg
        className="absolute inset-0 size-full"
        viewBox="0 0 1200 700"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        {/* River */}
        <path
          d={RIVER_PATH}
          fill="none"
          className="stroke-sky-400/10"
          strokeWidth="26"
          strokeLinecap="round"
        />
        <path
          d={RIVER_PATH}
          fill="none"
          className="stroke-sky-400/30"
          strokeWidth="1.5"
        />

        {/* Geofences */}
        <polygon
          points={PASTURE_A}
          className="fill-emerald-400/[0.07] stroke-emerald-400/70"
          strokeWidth="1.5"
          strokeDasharray="7 6"
        />
        <polygon
          points={PASTURE_B}
          className="fill-sky-400/[0.07] stroke-sky-400/70"
          strokeWidth="1.5"
          strokeDasharray="7 6"
        />

        {/* Livestock */}
        {HERD.map((animal) => (
          <g key={`${animal.x}-${animal.y}`}>
            <circle
              cx={animal.x}
              cy={animal.y}
              r="10"
              className="fill-emerald-400/15"
            />
            <circle
              cx={animal.x}
              cy={animal.y}
              r="3.5"
              className="fill-emerald-300"
            />
          </g>
        ))}

        {/* Breaching animals */}
        {BREACHES.map((animal) => (
          <g key={`breach-${animal.x}-${animal.y}`}>
            <circle
              cx={animal.x}
              cy={animal.y}
              r="12"
              className="origin-center animate-ping fill-red-500/40 [transform-box:fill-box] motion-reduce:animate-none"
            />
            <circle
              cx={animal.x}
              cy={animal.y}
              r="4.5"
              className="fill-red-500 stroke-slate-950"
              strokeWidth="1.5"
            />
          </g>
        ))}
      </svg>

      {/* Legibility vignette and KPI backdrop */}
      <div
        className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(2,6,23,0.85)_100%)]"
        aria-hidden="true"
      />
      <div
        className="absolute inset-x-0 top-0 h-56 bg-gradient-to-b from-slate-950/80 to-transparent"
        aria-hidden="true"
      />

      {/* Legend */}
      <div className="absolute bottom-4 left-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-white/10 bg-slate-900/80 px-3 py-2 text-xs text-slate-300 backdrop-blur-md sm:bottom-6 sm:left-6">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-emerald-300" aria-hidden="true" />
          Livestock
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className="h-0 w-3.5 border-t border-dashed border-emerald-400"
            aria-hidden="true"
          />
          Geofence
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-red-500" aria-hidden="true" />
          Breach
        </span>
      </div>

      {/* Status readout */}
      <div className="absolute bottom-4 right-4 hidden items-center gap-3 rounded-lg border border-white/10 bg-slate-900/80 px-3 py-2 font-mono text-xs text-slate-400 backdrop-blur-md sm:flex sm:bottom-6 sm:right-6">
        <span>5.9597° N, 10.1460° E</span>
        <span className="h-3 w-px bg-white/10" aria-hidden="true" />
        <span>Live map engine mounts here</span>
      </div>
    </div>
  );
}
