import type { Metadata } from "next";
import { Radio } from "lucide-react";
import { DeviceTable, type DeviceRowData } from "@/components/devices/device-table";
import { RegisterDeviceForm } from "@/components/devices/register-device-form";
import { db } from "@/lib/db";
import { GatewayPanel, type GatewayRow } from "@/components/devices/gateway-panel";
import { listGateways } from "@/lib/devices/gateways";
import { listDevices } from "@/lib/devices/registry";
import { getTenantSession } from "@/lib/session";
import { canWrite } from "@/lib/tenant";

export const metadata: Metadata = { title: "Devices" };
export const dynamic = "force-dynamic";

export default async function DevicesPage() {
  const session = await getTenantSession();
  const farmId = session.tenant.id;
  const writable = canWrite(session.user.role);

  const [devices, freeAnimals, gateways] = await Promise.all([
    listDevices(db, farmId),
    db.livestock.findMany({
      where: { farmId, status: "ACTIVE", sensorId: null },
      select: { id: true, tagNumber: true, name: true },
      orderBy: { tagNumber: "asc" },
    }),
    listGateways(db, farmId),
  ]);

  const gatewayRows: GatewayRow[] = gateways.map((g) => ({
    id: g.id,
    kind: g.kind,
    name: g.name,
    keyPrefix: g.keyPrefix,
    createdAt: g.createdAt.toISOString(),
    lastUsedAt: g.lastUsedAt ? g.lastUsedAt.toISOString() : null,
    revokedAt: g.revokedAt ? g.revokedAt.toISOString() : null,
  }));

  const rows: DeviceRowData[] = devices.map((device) => ({
    id: device.id,
    macAddress: device.macAddress,
    model: device.model,
    status: device.status,
    online: device.online,
    batteryLevel: device.batteryLevel,
    lastPingAt: device.lastPingAt ? device.lastPingAt.toISOString() : null,
    keyPrefix: device.keyPrefix,
    animal: device.animal,
  }));

  const online = rows.filter((row) => row.online).length;
  const unassigned = rows.filter((row) => !row.animal).length;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white">Devices</h1>
          <p className="text-sm text-slate-400">
            Trackers and sensors that report to {session.tenant.name}.
          </p>
        </div>
        <p className="glass inline-flex items-center gap-3 px-4 py-2 text-xs text-slate-300">
          <Radio className="size-4 text-emerald-300" aria-hidden="true" />
          <span><strong className="text-white">{rows.length}</strong> registered</span>
          <span><strong className="text-emerald-300">{online}</strong> online</span>
          <span><strong className="text-slate-200">{unassigned}</strong> unassigned</span>
        </p>
      </header>

      {writable ? <RegisterDeviceForm /> : null}

      {rows.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-slate-950/60 p-8 text-center text-sm text-slate-400">
          No devices yet.{" "}
          {writable
            ? "Register your first tracker above, then follow docs/DEVICE-INTEGRATION.md to connect it."
            : "Ask an owner or manager to register one."}
        </div>
      ) : (
        <DeviceTable devices={rows} freeAnimals={freeAnimals} canEdit={writable} now={new Date().toISOString()} />
      )}

      <GatewayPanel gateways={gatewayRows} canEdit={writable} now={new Date().toISOString()} />
    </div>
  );
}
