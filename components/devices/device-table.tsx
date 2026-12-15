"use client";

import { Fragment, useActionState, useState, useTransition } from "react";
import { BatteryLow, KeyRound, Loader2, Trash2, Unlink } from "lucide-react";
import {
  assignDeviceAction,
  retireDeviceAction,
  rotateKeyAction,
  unassignDeviceAction,
} from "@/app/dashboard/devices/actions";
import { DEVICE_INITIAL, type DeviceActionState } from "@/app/dashboard/devices/state";
import { KeyReveal } from "@/components/devices/key-reveal";
import { formatAgo } from "@/lib/devices/status";
import { cn } from "@/lib/utils";

export interface DeviceRowData {
  id: string;
  macAddress: string;
  model: string | null;
  status: string;
  online: boolean;
  batteryLevel: number | null;
  lastPingAt: string | null;
  keyPrefix: string | null;
  animal: { id: string; tagNumber: string; name: string | null } | null;
}

export interface FreeAnimal {
  id: string;
  tagNumber: string;
  name: string | null;
}

interface DeviceTableProps {
  devices: DeviceRowData[];
  freeAnimals: FreeAnimal[];
  canEdit: boolean;
  now: string;
}

function StateBadge({ device }: { device: DeviceRowData }) {
  if (!device.lastPingAt) {
    return <span className="rounded-full bg-slate-500/15 px-2 py-0.5 text-xs text-slate-300">Waiting for first signal</span>;
  }
  if (!device.online) {
    return <span className="rounded-full bg-slate-500/15 px-2 py-0.5 text-xs text-slate-300">Offline</span>;
  }
  if (device.batteryLevel !== null && device.batteryLevel <= 20) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 px-2 py-0.5 text-xs font-medium text-amber-300">
        <BatteryLow className="size-3" aria-hidden="true" /> Low battery
      </span>
    );
  }
  return <span className="rounded-full bg-emerald-400/10 px-2 py-0.5 text-xs text-emerald-300">Online</span>;
}

function AssignCell({ device, freeAnimals, canEdit }: { device: DeviceRowData; freeAnimals: FreeAnimal[]; canEdit: boolean }) {
  const [assignState, assign, assigning] = useActionState<DeviceActionState, FormData>(assignDeviceAction, DEVICE_INITIAL);
  const [removeState, remove, removing] = useActionState<DeviceActionState, FormData>(unassignDeviceAction, DEVICE_INITIAL);
  const message = [assignState, removeState].find((s) => !s.ok && s.message)?.message;

  if (device.animal) {
    return (
      <div className="flex items-center gap-2">
        <span className="font-mono text-slate-100">{device.animal.tagNumber}</span>
        {device.animal.name ? <span className="text-xs text-slate-500">{device.animal.name}</span> : null}
        {canEdit ? (
          <form action={remove}>
            <input type="hidden" name="livestockId" value={device.animal.id} />
            <button
              type="submit"
              disabled={removing}
              aria-label={`Remove device from ${device.animal.tagNumber}`}
              className="inline-flex size-7 items-center justify-center rounded-md text-slate-500 outline-none hover:bg-white/10 hover:text-slate-200 focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-50"
            >
              <Unlink className="size-3.5" aria-hidden="true" />
            </button>
          </form>
        ) : null}
        {message ? <span role="alert" className="text-xs text-red-300">{message}</span> : null}
      </div>
    );
  }

  if (!canEdit) return <span className="text-slate-500">Unassigned</span>;
  if (freeAnimals.length === 0) {
    return <span className="text-xs text-slate-500">No animal without a device</span>;
  }
  return (
    <form action={assign} className="flex items-center gap-2">
      <input type="hidden" name="sensorId" value={device.id} />
      <label className="sr-only" htmlFor={`assign-${device.id}`}>Assign {device.macAddress} to an animal</label>
      <select
        id={`assign-${device.id}`}
        name="livestockId"
        required
        defaultValue=""
        className="h-8 max-w-[11rem] rounded-md border border-white/10 bg-slate-900 px-2 text-xs text-slate-200 outline-none focus:border-emerald-400/50"
      >
        <option value="" disabled>Assign to…</option>
        {freeAnimals.map((animal) => (
          <option key={animal.id} value={animal.id}>
            {animal.tagNumber}{animal.name ? ` · ${animal.name}` : ""}
          </option>
        ))}
      </select>
      <button
        type="submit"
        disabled={assigning}
        className="h-8 rounded-md border border-emerald-400/40 px-2.5 text-xs text-emerald-200 outline-none hover:bg-emerald-400/10 focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-50"
      >
        {assigning ? "…" : "Assign"}
      </button>
      {message ? <span role="alert" className="text-xs text-red-300">{message}</span> : null}
    </form>
  );
}

function RowActions({ device, onKey }: { device: DeviceRowData; onKey: (state: DeviceActionState) => void }) {
  const [confirm, setConfirm] = useState<"rotate" | "retire" | null>(null);
  const [rotating, startRotate] = useTransition();
  const [retireState, retire, retiring] = useActionState<DeviceActionState, FormData>(retireDeviceAction, DEVICE_INITIAL);
  const [error, setError] = useState<string | null>(null);

  function doRotate(): void {
    setError(null);
    startRotate(async () => {
      const result = await rotateKeyAction(device.id);
      setConfirm(null);
      if (result.ok) onKey(result);
      else setError(result.message);
    });
  }

  if (confirm === "rotate") {
    return (
      <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
        <span className="text-amber-200">The current key stops working.</span>
        <button type="button" onClick={doRotate} disabled={rotating} className="h-8 rounded-md bg-amber-400 px-2.5 font-medium text-slate-950 outline-none hover:bg-amber-300 focus-visible:ring-2 focus-visible:ring-amber-200 disabled:opacity-60">
          {rotating ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : "Rotate"}
        </button>
        <button type="button" onClick={() => setConfirm(null)} className="h-8 rounded-md border border-white/10 px-2.5 text-slate-300 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-emerald-400">Cancel</button>
      </div>
    );
  }
  if (confirm === "retire") {
    return (
      <form action={retire} className="flex flex-wrap items-center justify-end gap-2 text-xs">
        <input type="hidden" name="sensorId" value={device.id} />
        <span className="text-red-200">Retire for good? History is kept.</span>
        <button type="submit" disabled={retiring} className="h-8 rounded-md bg-red-500 px-2.5 font-medium text-white outline-none hover:bg-red-400 focus-visible:ring-2 focus-visible:ring-red-300 disabled:opacity-60">
          {retiring ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : "Retire"}
        </button>
        <button type="button" onClick={() => setConfirm(null)} className="h-8 rounded-md border border-white/10 px-2.5 text-slate-300 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-emerald-400">Cancel</button>
      </form>
    );
  }
  return (
    <div className="flex items-center justify-end gap-1">
      <button type="button" onClick={() => setConfirm("rotate")} aria-label={`Rotate key for ${device.macAddress}`} className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs text-slate-300 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-emerald-400">
        <KeyRound className="size-3.5" aria-hidden="true" /> Rotate key
      </button>
      <button type="button" onClick={() => setConfirm("retire")} aria-label={`Retire ${device.macAddress}`} className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs text-red-300 outline-none hover:bg-red-500/10 focus-visible:ring-2 focus-visible:ring-red-400">
        <Trash2 className="size-3.5" aria-hidden="true" /> Retire
      </button>
      {error ?? (retireState.ok ? null : retireState.message) ? (
        <span role="alert" className="text-xs text-red-300">{error ?? retireState.message}</span>
      ) : null}
    </div>
  );
}

export function DeviceTable({ devices, freeAnimals, canEdit, now }: DeviceTableProps) {
  const [revealed, setRevealed] = useState<Record<string, DeviceActionState>>({});
  const nowDate = new Date(now);

  return (
    <div className="overflow-x-auto rounded-xl border border-white/10 bg-slate-950/60 backdrop-blur">
      <table className="w-full min-w-[52rem] text-left text-sm">
        <thead className="border-b border-white/10 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">Device</th>
            <th scope="col" className="px-4 py-3 font-medium">Status</th>
            <th scope="col" className="px-4 py-3 font-medium">Battery</th>
            <th scope="col" className="px-4 py-3 font-medium">Last signal</th>
            <th scope="col" className="px-4 py-3 font-medium">Animal</th>
            <th scope="col" className="px-4 py-3 font-medium">Key</th>
            {canEdit ? <th scope="col" className="px-4 py-3 text-right font-medium"><span className="sr-only">Actions</span></th> : null}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {devices.map((device) => {
            const key = revealed[device.id];
            return (
              <Fragment key={device.id}>
                <tr className="align-middle hover:bg-white/[0.03]">
                  <th scope="row" className="px-4 py-3">
                    <span className="block font-mono text-slate-100">{device.macAddress}</span>
                    {device.model ? <span className="text-xs font-normal text-slate-500">{device.model}</span> : null}
                  </th>
                  <td className="px-4 py-3"><StateBadge device={device} /></td>
                  <td className={cn("px-4 py-3 tabular-nums", device.batteryLevel !== null && device.batteryLevel <= 20 ? "text-amber-300" : "text-slate-300")}>
                    {device.batteryLevel === null ? "—" : `${device.batteryLevel}%`}
                  </td>
                  <td className="px-4 py-3 text-slate-400">{formatAgo(device.lastPingAt, nowDate)}</td>
                  <td className="px-4 py-3"><AssignCell device={device} freeAnimals={freeAnimals} canEdit={canEdit} /></td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-500">{device.keyPrefix ? `${device.keyPrefix}…` : "—"}</td>
                  {canEdit ? (
                    <td className="px-4 py-3">
                      <RowActions device={device} onKey={(state) => setRevealed((current) => ({ ...current, [device.id]: state }))} />
                    </td>
                  ) : null}
                </tr>
                {key?.apiKey ? (
                  <tr>
                    <td colSpan={canEdit ? 7 : 6} className="px-4 pb-4">
                      <KeyReveal
                        apiKey={key.apiKey}
                        macAddress={key.macAddress ?? device.macAddress}
                        onDismiss={() =>
                          setRevealed((current) => {
                            const next = { ...current };
                            delete next[device.id];
                            return next;
                          })
                        }
                      />
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
