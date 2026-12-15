"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LiveSnapshot } from "@/lib/map/types";

export type LinkState = "live" | "retrying" | "signed_out";

/**
 * Keeps the command map fresh: polls /api/map/live while the tab is visible
 * and refreshes immediately when it becomes visible again. The server page
 * supplies the first snapshot, so there is never an empty first paint.
 */
export function useLiveSnapshot(initial: LiveSnapshot, intervalMs = 5000) {
  const [snapshot, setSnapshot] = useState(initial);
  const [link, setLink] = useState<LinkState>("live");
  const [lastOkAt, setLastOkAt] = useState(() => Date.now());
  const inFlight = useRef(false);

  // A server refresh (for example after saving a fence) delivers a newer initial snapshot.
  useEffect(() => {
    setSnapshot((current) => (initial.serverTime > current.serverTime ? initial : current));
  }, [initial]);

  const refresh = useCallback(async (): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const response = await fetch("/api/map/live", { cache: "no-store", credentials: "same-origin" });
      if (response.status === 401) {
        setLink("signed_out");
        return;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setSnapshot((await response.json()) as LiveSnapshot);
      setLink("live");
      setLastOkAt(Date.now());
    } catch {
      setLink("retrying");
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    const tick = (): void => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(tick, intervalMs);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh, intervalMs]);

  return { snapshot, link, lastOkAt, refresh };
}

/** A clock that re-renders its caller every `ms`, for "12 s ago" labels. */
export function useNow(ms: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), ms);
    return () => window.clearInterval(timer);
  }, [ms]);
  return now;
}
