// app/dashboard/page.tsx
import type { Metadata } from "next";
import {
  BatteryLow,
  HeartPulse,
  PawPrint,
  ShieldAlert,
} from "lucide-react";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { MapWorkspace } from "@/components/dashboard/map-workspace";
import { getFleetSummary } from "@/lib/fleet";
import { getTenantSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Command Map",
};

const numberFormat = new Intl.NumberFormat("en-US");

export default async function CommandCenterPage() {
  const session = await getTenantSession();
  const summary = await getFleetSummary(session.tenant.id);

  const sensorHealthPct =
    summary.sensorsTotal === 0
      ? 0
      : Math.round((summary.sensorsOnline / summary.sensorsTotal) * 1000) / 10;

  return (
    <div className="relative flex-1">
      <MapWorkspace />

      <section
        aria-label="Herd summary"
        className="pointer-events-none relative z-10 grid gap-3 p-4 sm:grid-cols-2 sm:gap-4 sm:p-6 xl:grid-cols-4"
      >
        <KpiCard
          label="Total livestock"
          value={numberFormat.format(summary.totalLivestock)}
          detail={`+${summary.newThisWeek} added this week`}
          icon={PawPrint}
          tone="emerald"
        />
        <KpiCard
          label="Sensor health"
          value={`${sensorHealthPct}%`}
          detail={`${numberFormat.format(summary.sensorsOnline)} of ${numberFormat.format(summary.sensorsTotal)} sensors online`}
          icon={HeartPulse}
          tone="sky"
          progress={sensorHealthPct}
        />
        <KpiCard
          label="Low battery units"
          value={numberFormat.format(summary.lowBatteryUnits)}
          detail={`Below ${summary.lowBatteryThresholdPct}% charge`}
          icon={BatteryLow}
          tone="amber"
        />
        <KpiCard
          label="Geofence breaches"
          value={numberFormat.format(summary.geofenceBreaches)}
          detail={`Active in the last ${summary.breachWindowHours} hours`}
          icon={ShieldAlert}
          tone="red"
          pulse={summary.geofenceBreaches > 0}
        />
      </section>
    </div>
  );
}
