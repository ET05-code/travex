/**
 * Device liveness rules. Pure and free of server-only imports so both the
 * database layer (SQL) and client components can share the same numbers.
 */

/** A device that has not reported for this long counts as offline. */
export const OFFLINE_AFTER_MINUTES = 15;

export function isOnline(lastPingAt: Date | string | null, now: Date = new Date()): boolean {
  if (!lastPingAt) return false;
  const at = typeof lastPingAt === "string" ? new Date(lastPingAt) : lastPingAt;
  if (Number.isNaN(at.getTime())) return false;
  return now.getTime() - at.getTime() < OFFLINE_AFTER_MINUTES * 60_000;
}

/** Short human text such as "12 s ago", "4 min ago", "3 h ago", "Never". */
export function formatAgo(value: Date | string | null, now: Date = new Date()): string {
  if (!value) return "Never";
  const at = typeof value === "string" ? new Date(value) : value;
  const seconds = Math.max(0, Math.round((now.getTime() - at.getTime()) / 1000));
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86_400)} d ago`;
}
