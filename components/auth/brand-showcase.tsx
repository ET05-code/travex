// components/auth/brand-showcase.tsx
import type { ComponentType, SVGProps } from "react";
import { Building2, Hexagon, Radio } from "lucide-react";
import { TravexLogo } from "@/components/brand/travex-logo";

interface Feature {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  title: string;
  description: string;
}

const FEATURES: readonly Feature[] = [
  {
    icon: Radio,
    title: "Live herd telemetry",
    description: "GPS, activity and battery health from every collar and tag.",
  },
  {
    icon: Hexagon,
    title: "Virtual fencing",
    description: "Draw boundaries once and get alerted the moment one is crossed.",
  },
  {
    icon: Building2,
    title: "Built for multi-tenant operations",
    description: "Isolated workspaces for each farm, cooperative or company.",
  },
];

interface FeedRow {
  tag: string;
  zone: string;
  battery: number;
  status: "ok" | "alert";
}

const LIVE_FEED: readonly FeedRow[] = [
  { tag: "CM-0412", zone: "North Pasture", battery: 87, status: "ok" },
  { tag: "CM-0188", zone: "River Paddock", battery: 64, status: "ok" },
  { tag: "CM-0933", zone: "Boundary B-7", battery: 21, status: "alert" },
];

const CONTOUR_RADII: readonly number[] = [60, 110, 160, 210, 260, 310, 360];

/**
 * Immersive, dark branding panel for the auth screens. Purely presentational
 * (server component, no client JS).
 */
export function BrandShowcase() {
  return (
    <aside className="relative hidden overflow-hidden bg-slate-950 lg:flex lg:flex-col">
      {/* Background layers */}
      <div className="absolute inset-0 bg-telemetry-grid" aria-hidden="true" />
      <div
        className="absolute inset-0 bg-[radial-gradient(60%_50%_at_20%_15%,rgba(16,185,129,0.22),transparent_70%),radial-gradient(50%_45%_at_85%_85%,rgba(14,165,233,0.16),transparent_70%)]"
        aria-hidden="true"
      />
      <svg
        className="absolute inset-0 h-full w-full text-emerald-300/[0.12]"
        viewBox="0 0 800 900"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        aria-hidden="true"
      >
        {CONTOUR_RADII.map((radius, index) => (
          <ellipse
            key={radius}
            cx="560"
            cy="470"
            rx={radius * 1.25}
            ry={radius * 0.85}
            transform={`rotate(${-22 + index * 3} 560 470)`}
          />
        ))}
        <path
          d="M470 330 640 300 720 410 650 560 500 540 440 440Z"
          className="text-emerald-400"
          stroke="currentColor"
          strokeOpacity="0.7"
          strokeWidth="1.5"
          strokeDasharray="6 6"
        />
      </svg>

      {/* Content */}
      <div className="relative z-10 flex h-full flex-col justify-between p-10 xl:p-14">
        <TravexLogo />

        <div className="max-w-lg space-y-8">
          <div className="space-y-4">
            <p className="inline-flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1 text-xs font-medium text-emerald-300">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:animate-none" />
                <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
              </span>
              IoT livestock intelligence
            </p>
            <h2 className="text-4xl font-semibold leading-[1.1] tracking-tight text-white xl:text-5xl">
              Every animal.
              <br />
              Every boundary.
              <br />
              <span className="text-emerald-400">Every second.</span>
            </h2>
            <p className="text-base leading-relaxed text-slate-400">
              Track your herd in real time, protect pastures with virtual
              fences, and act on alerts before an animal leaves the land.
            </p>
          </div>

          <ul className="space-y-4">
            {FEATURES.map(({ icon: Icon, title, description }) => (
              <li key={title} className="flex items-start gap-3">
                <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-emerald-300">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <span>
                  <span className="block text-sm font-medium text-slate-100">
                    {title}
                  </span>
                  <span className="block text-sm text-slate-400">
                    {description}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Floating live-feed preview */}
        <div className="max-w-md rounded-xl border border-white/10 bg-slate-900/70 p-4 shadow-2xl shadow-black/40 backdrop-blur-md">
          <div className="mb-3 flex items-center justify-between text-xs">
            <span className="font-medium uppercase tracking-wider text-slate-400">
              Live feed
            </span>
            <span className="font-mono text-slate-500">sample data</span>
          </div>
          <ul className="divide-y divide-white/5">
            {LIVE_FEED.map((row) => (
              <li
                key={row.tag}
                className="flex items-center justify-between gap-3 py-2 text-sm"
              >
                <span className="flex items-center gap-2.5">
                  <span
                    className={
                      row.status === "alert"
                        ? "size-2 rounded-full bg-red-500"
                        : "size-2 rounded-full bg-emerald-400"
                    }
                    aria-hidden="true"
                  />
                  <span className="font-mono text-slate-200">{row.tag}</span>
                  <span className="text-slate-500">{row.zone}</span>
                </span>
                <span
                  className={
                    row.battery < 25
                      ? "font-mono text-amber-300"
                      : "font-mono text-slate-400"
                  }
                >
                  {row.battery}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </aside>
  );
}
