"use client";

import { useActionState, useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { Loader2, Plus } from "lucide-react";
import { registerDeviceAction } from "@/app/dashboard/devices/actions";
import { DEVICE_INITIAL, type DeviceActionState } from "@/app/dashboard/devices/state";
import { KeyReveal } from "@/components/devices/key-reveal";

const inputClass =
  "h-10 w-full rounded-md border border-white/10 bg-white/5 px-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/20";

export function RegisterDeviceForm() {
  const [state, formAction] = useActionState<DeviceActionState, FormData>(registerDeviceAction, DEVICE_INITIAL);
  const [pending, startTransition] = useTransition();
  const [revealed, setRevealed] = useState<DeviceActionState | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // Submit through a transition so a rejected value (for example a mistyped address)
  // stays in the field instead of being cleared by the form reset.
  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  }

  useEffect(() => {
    if (state.ok && state.apiKey) {
      setRevealed(state);
      formRef.current?.reset();
    }
  }, [state]);

  if (revealed?.apiKey && revealed.macAddress) {
    return <KeyReveal apiKey={revealed.apiKey} macAddress={revealed.macAddress} onDismiss={() => setRevealed(null)} />;
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-white/10 bg-slate-950/60 p-4 backdrop-blur sm:p-5">
      <div>
        <h2 className="text-sm font-semibold text-white">Register a tracker</h2>
        <p className="text-xs text-slate-400">
          Enter the ID printed on the collar or its box: a MAC address, a LoRaWAN DevEUI, or an IMEI. Traccar and ChirpStack bridges match devices by this same ID.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr_auto] sm:items-end">
        <div className="space-y-1.5">
          <label htmlFor="device-mac" className="text-xs text-slate-400">Hardware ID (MAC, DevEUI or IMEI)</label>
          <input id="device-mac" name="mac" required placeholder="A4:C1:38:0F:22:9B" autoComplete="off" spellCheck={false} className={`${inputClass} font-mono`} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="device-model" className="text-xs text-slate-400">Model (optional)</label>
          <input id="device-model" name="model" maxLength={80} placeholder="TX-Collar-1" className={inputClass} />
        </div>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-emerald-500 px-4 text-sm font-medium text-slate-950 outline-none transition-colors hover:bg-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-60"
        >
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}
          Register
        </button>
      </div>
      {state.message && !state.ok ? (
        <p role="alert" className="text-sm text-red-300">{state.message}</p>
      ) : null}
    </form>
  );
}
