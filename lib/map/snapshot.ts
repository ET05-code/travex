import { db } from "@/lib/db";
import { getFleetSummary } from "@/lib/fleet";
import { listGeofences } from "@/lib/spatial/geofences";
import { getHerd } from "@/lib/spatial/locations";
import { classifyAnimal, type LiveSnapshot, type MapAnimal, type MapFence } from "@/lib/map/types";

/**
 * Everything the command map draws, for ONE farm, in a single object. Used by
 * the server component for the first paint and by /api/map/live for refreshes.
 * `farmId` must come from the session.
 */
export async function getLiveSnapshot(farmId: string): Promise<LiveSnapshot> {
  const [summary, herd, geofences] = await Promise.all([
    getFleetSummary(farmId),
    getHerd(db, farmId),
    listGeofences(db, farmId),
  ]);

  const animals: MapAnimal[] = [];
  let unlocated = 0;
  for (const row of herd) {
    if (row.livestockStatus !== "ACTIVE") continue;
    if (row.lng === null || row.lat === null) {
      unlocated += 1;
      continue;
    }
    animals.push({
      id: row.livestockId,
      tag: row.tagNumber,
      name: row.name,
      species: row.species,
      lng: row.lng,
      lat: row.lat,
      batteryLevel: row.batteryLevel,
      lastPingAt: row.lastPingAt ? row.lastPingAt.toISOString() : null,
      status: classifyAnimal({
        online: row.online,
        breaching: row.breaching,
        batteryLevel: row.batteryLevel,
      }),
    });
  }

  const fences: MapFence[] = geofences.map((fence) => ({
    id: fence.id,
    name: fence.name,
    type: fence.type,
    isActive: fence.isActive,
    ring: (fence.boundary.coordinates[0] ?? []) as Array<[number, number]>,
    areaHectares: fence.areaHectares,
  }));

  return { serverTime: new Date().toISOString(), animals, unlocated, fences, summary };
}
