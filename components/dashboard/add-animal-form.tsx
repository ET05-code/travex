"use client";

import { useActionState, useEffect, useRef, useTransition, type FormEvent } from "react";
import { Loader2, Plus } from "lucide-react";
import { createAnimalAction, type AnimalFormState } from "@/app/dashboard/livestock/actions";

const INITIAL: AnimalFormState = { ok: false, message: null };

const inputClass =
  "h-10 w-full rounded-md border border-white/10 bg-white/5 px-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/20";

export interface FreeDevice {
  id: string;
  macAddress: string;
}

export function AddAnimalForm({ freeDevices }: { freeDevices: FreeDevice[] }) {
  const [state, formAction] = useActionState(createAnimalAction, INITIAL);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  }

  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  return (
    <details className="group rounded-xl border border-white/10 bg-slate-950/60 backdrop-blur">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium text-white outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 [&::-webkit-details-marker]:hidden">
        <Plus className="size-4 text-emerald-300 transition-transform group-open:rotate-45" aria-hidden="true" />
        Add an animal
      </summary>
      <form ref={formRef} onSubmit={handleSubmit} className="space-y-4 border-t border-white/10 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1.5">
            <label htmlFor="animal-tag" className="text-xs text-slate-400">Ear tag / herd number</label>
            <input id="animal-tag" name="tag" required maxLength={32} placeholder="CM-0412" className={`${inputClass} font-mono`} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="animal-name" className="text-xs text-slate-400">Name (optional)</label>
            <input id="animal-name" name="name" maxLength={60} placeholder="Ngozi" className={inputClass} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="animal-species" className="text-xs text-slate-400">Species</label>
            <select id="animal-species" name="species" required defaultValue="CATTLE" className={inputClass}>
              {["CATTLE", "SHEEP", "GOAT", "PIG", "HORSE", "CAMEL", "OTHER"].map((s) => (
                <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="animal-breed" className="text-xs text-slate-400">Breed (optional)</label>
            <input id="animal-breed" name="breed" maxLength={60} placeholder="White Fulani" className={inputClass} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="animal-sex" className="text-xs text-slate-400">Sex</label>
            <select id="animal-sex" name="sex" defaultValue="UNKNOWN" className={inputClass}>
              <option value="UNKNOWN">Unknown</option>
              <option value="FEMALE">Female</option>
              <option value="MALE">Male</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="animal-device" className="text-xs text-slate-400">Tracker (optional)</label>
            <select id="animal-device" name="sensorId" defaultValue="" className={`${inputClass} font-mono`}>
              <option value="">No tracker yet</option>
              {freeDevices.map((d) => (
                <option key={d.id} value={d.id}>{d.macAddress}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="inline-flex h-10 items-center gap-2 rounded-md bg-emerald-500 px-4 text-sm font-medium text-slate-950 outline-none transition-colors hover:bg-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-60"
          >
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            Add animal
          </button>
          {state.message ? (
            <p role={state.ok ? "status" : "alert"} className={state.ok ? "text-sm text-emerald-300" : "text-sm text-red-300"}>
              {state.message}
            </p>
          ) : null}
        </div>
      </form>
    </details>
  );
}
