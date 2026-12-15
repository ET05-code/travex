"use client";

import { useActionState, useEffect, useRef, useTransition, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import {
  createRectangleFenceAction,
  type CreateFenceState,
} from "@/app/dashboard/geofences/actions";

const INITIAL: CreateFenceState = { ok: false, message: null };

const inputClass =
  "h-10 w-full rounded-md border border-white/10 bg-white/5 px-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/20";

export function CreateFenceForm() {
  const [state, formAction] = useActionState(createRectangleFenceAction, INITIAL);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  // `<form action>` would clear every field after each submit, even when the
  // server rejected the input and the user needs to correct it. Submitting
  // through a transition keeps the typed values; the form is cleared only on success.
  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  }

  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-white/10 bg-slate-900/60 p-4 sm:p-5">
      <div>
        <h2 className="text-sm font-semibold text-white">Add a rectangular geofence</h2>
        <p className="text-xs text-slate-400">
          Enter the south-west and north-east corners in decimal degrees, e.g. 5.95 / 10.14.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
        <div className="space-y-1.5">
          <label htmlFor="fence-name" className="text-xs text-slate-400">Name</label>
          <input id="fence-name" name="name" required maxLength={80} placeholder="South paddock" className={inputClass} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="fence-type" className="text-xs text-slate-400">Rule</label>
          <select id="fence-type" name="type" defaultValue="KEEP_IN" className={inputClass}>
            <option value="KEEP_IN">Keep in</option>
            <option value="KEEP_OUT">Keep out</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(
          [
            ["south", "South latitude", "5.95"],
            ["west", "West longitude", "10.14"],
            ["north", "North latitude", "5.97"],
            ["east", "East longitude", "10.16"],
          ] as const
        ).map(([key, label, example]) => (
          <div key={key} className="space-y-1.5">
            <label htmlFor={`fence-${key}`} className="text-xs text-slate-400">{label}</label>
            <input
              id={`fence-${key}`}
              name={key}
              type="number"
              step="any"
              inputMode="decimal"
              required
              placeholder={example}
              className={inputClass}
            />
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-10 items-center gap-2 rounded-md bg-emerald-500 px-4 text-sm font-medium text-slate-950 outline-none transition-colors hover:bg-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-60"
        >
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
          Create geofence
        </button>
        {state.message ? (
          <p role={state.ok ? "status" : "alert"} className={state.ok ? "text-sm text-emerald-300" : "text-sm text-red-300"}>
            {state.message}
          </p>
        ) : null}
      </div>
    </form>
  );
}
