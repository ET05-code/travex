/**
 * Shapes shared by the server (snapshot builder, API) and the browser (live
 * map). No server-only imports, so client components can use them.
 */
import type { FleetSummary } from "@/lib/fleet";

export type AnimalStatus = "ok" | "breach" | "offline" | "low_battery";

export const LOW_BATTERY_PERCENT = 20;

/** One rule for how an animal is coloured and counted, used on server and client. */
export function classifyAnimal(input: {
  online: boolean;
  breaching: boolean;
  batteryLevel: number | null;
}): AnimalStatus {
  if (input.breaching) return "breach";
  if (!input.online) return "offline";
  if (input.batteryLevel !== null && input.batteryLevel <= LOW_BATTERY_PERCENT) return "low_battery";
  return "ok";
}

export interface MapAnimal {
  id: string;
  tag: string;
  name: string | null;
  species: string;
  lng: number;
  lat: number;
  batteryLevel: number | null;
  /** ISO-8601, or null if the device never reported. */
  lastPingAt: string | null;
  status: AnimalStatus;
}

export interface MapFence {
  id: string;
  name: string;
  type: "KEEP_IN" | "KEEP_OUT";
  isActive: boolean;
  /** Outer ring, [longitude, latitude] pairs, first point repeated at the end. */
  ring: Array<[number, number]>;
  areaHectares: number;
}

export interface LiveSnapshot {
  serverTime: string;
  animals: MapAnimal[];
  /** Animals with no device or no GPS fix yet (not drawable). */
  unlocated: number;
  fences: MapFence[];
  summary: FleetSummary;
}
