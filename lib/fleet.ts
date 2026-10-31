// lib/fleet.ts
export interface FleetSummary {
  totalLivestock: number;
  /** Animals added to the herd in the last 7 days. */
  newThisWeek: number;
  sensorsOnline: number;
  sensorsTotal: number;
  lowBatteryUnits: number;
  /** Battery percentage under which a unit counts as "low". */
  lowBatteryThresholdPct: number;
  geofenceBreaches: number;
  breachWindowHours: number;
}

/**
 * Aggregated herd metrics for one tenant.
 *
 * Phase 1 returns a fixture. Phase 2 reads from the telemetry store and MUST
 * filter by `tenantId` so one tenant can never see another tenant's herd.
 */
export async function getFleetSummary(
  tenantId: string,
): Promise<FleetSummary> {
  void tenantId;

  return {
    totalLivestock: 1248,
    newThisWeek: 12,
    sensorsOnline: 1215,
    sensorsTotal: 1248,
    lowBatteryUnits: 23,
    lowBatteryThresholdPct: 20,
    geofenceBreaches: 4,
    breachWindowHours: 24,
  };
}
