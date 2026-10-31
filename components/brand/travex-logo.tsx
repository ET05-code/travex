// components/brand/travex-logo.tsx
import { cn } from "@/lib/utils";

interface TravexMarkProps {
  className?: string;
}

/** Geofence hexagon + tracked animal + radio arcs. Inherits `currentColor`. */
export function TravexMark({ className }: TravexMarkProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={cn("size-8 shrink-0", className)}
    >
      <path
        d="M16 2.5 28 9.25v13.5L16 29.5 4 22.75V9.25L16 2.5Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="16" r="3.25" fill="currentColor" />
      <path
        d="M10.5 11a7.8 7.8 0 0 0 0 10M21.5 11a7.8 7.8 0 0 1 0 10"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface TravexLogoProps {
  /** Render the mark only (used by the collapsed sidebar). */
  markOnly?: boolean;
  className?: string;
}

export function TravexLogo({ markOnly = false, className }: TravexLogoProps) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <TravexMark className="text-emerald-400" />
      {markOnly ? (
        <span className="sr-only">Travex</span>
      ) : (
        <span className="text-lg font-semibold tracking-tight text-white">
          Travex
        </span>
      )}
    </span>
  );
}
