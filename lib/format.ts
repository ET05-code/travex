const RELATIVE_UNITS: ReadonlyArray<[limitSeconds: number, divisor: number, unit: string]> = [
  [60, 1, "s"],
  [3600, 60, "min"],
  [86_400, 3600, "h"],
  [Number.POSITIVE_INFINITY, 86_400, "d"],
];

/** "just now", "5 min ago", "3 h ago", "2 d ago". Null means "never". */
export function timeAgo(date: Date | null, now: Date = new Date()): string {
  if (!date) return "Never";
  const seconds = Math.max(0, Math.round((now.getTime() - date.getTime()) / 1000));
  if (seconds < 10) return "just now";
  for (const [limit, divisor, unit] of RELATIVE_UNITS) {
    if (seconds < limit) return `${Math.floor(seconds / divisor)} ${unit} ago`;
  }
  return "a while ago";
}

export function formatCoordinates(lat: number | null, lng: number | null): string {
  if (lat === null || lng === null) return "No fix yet";
  return `${Math.abs(lat).toFixed(5)}° ${lat >= 0 ? "N" : "S"}, ${Math.abs(lng).toFixed(5)}° ${lng >= 0 ? "E" : "W"}`;
}

const LABELS: Record<string, string> = {
  LOW_BATTERY: "Low battery",
  KEEP_IN: "Keep in",
  KEEP_OUT: "Keep out",
};

/** "LOW_BATTERY" -> "Low battery", "CATTLE" -> "Cattle". */
export function humanize(value: string): string {
  const known = LABELS[value];
  if (known) return known;
  const lower = value.toLowerCase().replace(/_/g, " ");
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}
