import { db } from "@/lib/db";
import { LOW_BATTERY_THRESHOLD, getFarmKpis } from "@/lib/spatial/locations";

export interface FleetSummary {
  totalLivestock: number;
  /** Animals added to the herd in the last 7 days. */
  newThisWeek: number;
  sensorsOnline: number;
  sensorsTotal: number;
  lowBatteryUnits: number;
  /** Battery percentage at or under which a unit counts as "low". */
  lowBatteryThresholdPct: number;
  /** Animals whose latest position breaks an active geofence rule. */
  geofenceBreaches: number;
}

/**
 * Aggregated herd metrics for ONE farm, read from the database.
 * `farmId` must come from the session (see lib/session.ts), never from input.
 */
export async function getFleetSummary(farmId: string): Promise<FleetSummary> {
  const weekAgo = new Date(Date.now() - 7 * 86_400_000);
  const [kpis, newThisWeek] = await Promise.all([
    getFarmKpis(db, farmId),
    db.livestock.count({ where: { farmId, createdAt: { gte: weekAgo } } }),
  ]);

  return {
    totalLivestock: kpis.totalLivestock,
    newThisWeek,
    sensorsOnline: kpis.sensorsOnline,
    sensorsTotal: kpis.sensorsTotal,
    lowBatteryUnits: kpis.lowBatteryUnits,
    lowBatteryThresholdPct: LOW_BATTERY_THRESHOLD,
    geofenceBreaches: kpis.geofenceBreaches,
  };
}
