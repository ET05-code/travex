import { BatteryLow, HeartPulse, PawPrint, ShieldAlert } from "lucide-react";
import { KpiCard } from "@/components/dashboard/kpi-card";
import type { FleetSummary } from "@/lib/fleet";

const numberFormat = new Intl.NumberFormat("en-US");

/** The four headline numbers, computed from the same snapshot the map draws. */
export function KpiStrip({ summary }: { summary: FleetSummary }) {
  const sensorHealthPct =
    summary.sensorsTotal === 0 ? 0 : Math.round((summary.sensorsOnline / summary.sensorsTotal) * 1000) / 10;

  return (
    <section aria-label="Herd summary" className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
      <KpiCard
        compact
        label="Total livestock"
        value={numberFormat.format(summary.totalLivestock)}
        detail={`+${summary.newThisWeek} added this week`}
        icon={PawPrint}
        tone="emerald"
      />
      <KpiCard
        compact
        label="Sensor health"
        value={`${sensorHealthPct}%`}
        detail={`${numberFormat.format(summary.sensorsOnline)} of ${numberFormat.format(summary.sensorsTotal)} sensors online`}
        icon={HeartPulse}
        tone="sky"
        progress={sensorHealthPct}
      />
      <KpiCard
        compact
        label="Low battery units"
        value={numberFormat.format(summary.lowBatteryUnits)}
        detail={`At or below ${summary.lowBatteryThresholdPct}% charge`}
        icon={BatteryLow}
        tone="amber"
      />
      <KpiCard
        compact
        label="Geofence breaches"
        value={numberFormat.format(summary.geofenceBreaches)}
        detail="Animals currently outside their rules"
        icon={ShieldAlert}
        tone="red"
        pulse={summary.geofenceBreaches > 0}
      />
    </section>
  );
}
