import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type KpiTone = "emerald" | "sky" | "amber" | "red";

interface ToneStyles {
  icon: string;
  bar: string;
  ping: string;
}

const TONES: Record<KpiTone, ToneStyles> = {
  emerald: {
    icon: "bg-emerald-400/10 text-emerald-300 ring-emerald-400/20",
    bar: "bg-emerald-400",
    ping: "bg-emerald-400",
  },
  sky: {
    icon: "bg-sky-400/10 text-sky-300 ring-sky-400/20",
    bar: "bg-sky-400",
    ping: "bg-sky-400",
  },
  amber: {
    icon: "bg-amber-400/10 text-amber-300 ring-amber-400/20",
    bar: "bg-amber-400",
    ping: "bg-amber-400",
  },
  red: {
    icon: "bg-red-500/10 text-red-300 ring-red-500/25",
    bar: "bg-red-500",
    ping: "bg-red-500",
  },
};

interface KpiCardProps {
  label: string;
  value: string;
  detail: string;
  icon: LucideIcon;
  tone: KpiTone;
  /** Optional 0-100 value rendered as a progress bar. */
  progress?: number;
  /** Show a pulsing indicator on the icon (active alerts). */
  pulse?: boolean;
  /** Tighter layout for cards that float over the map. */
  compact?: boolean;
}

export function KpiCard({
  label,
  value,
  detail,
  icon: Icon,
  tone,
  progress,
  pulse = false,
  compact = false,
}: KpiCardProps) {
  const styles = TONES[tone];
  const clampedProgress =
    progress === undefined ? undefined : Math.min(100, Math.max(0, progress));

  return (
    <article
      className={cn(
        "pointer-events-auto rounded-xl border border-white/10 bg-slate-950/70 shadow-xl shadow-black/30 backdrop-blur-xl",
        compact ? "p-3" : "p-4",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="truncate text-xs font-medium uppercase tracking-wider text-slate-400">
            {label}
          </p>
          <p className={cn("font-semibold tabular-nums tracking-tight text-white", compact ? "text-2xl" : "text-3xl")}>
            {value}
          </p>
        </div>

        <span
          className={cn(
            "relative flex shrink-0 items-center justify-center rounded-lg ring-1",
            compact ? "size-9" : "size-10",
            styles.icon,
          )}
        >
          <Icon className="size-5" aria-hidden="true" />
          {pulse ? (
            <span
              aria-hidden="true"
              className="absolute -right-1 -top-1 flex size-2.5"
            >
              <span
                className={cn(
                  "absolute inline-flex size-full animate-ping rounded-full opacity-75 motion-reduce:animate-none",
                  styles.ping,
                )}
              />
              <span
                className={cn(
                  "relative inline-flex size-2.5 rounded-full ring-2 ring-slate-900",
                  styles.ping,
                )}
              />
            </span>
          ) : null}
        </span>
      </div>

      {clampedProgress !== undefined ? (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={clampedProgress}
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10"
        >
          <div
            className={cn("h-full rounded-full", styles.bar)}
            style={{ width: `${clampedProgress}%` }}
          />
        </div>
      ) : null}

      <p className={cn("text-xs text-slate-400", compact ? "mt-1.5 truncate" : "mt-2")}>{detail}</p>
    </article>
  );
}
