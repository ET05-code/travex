"use client";

import { useActionState } from "react";
import { Loader2 } from "lucide-react";
import { forgotPasswordAction, type ForgotState } from "@/app/(auth)/forgot-password/actions";

const inputClass =
  "h-11 w-full rounded-md border border-white/10 bg-white/5 px-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/20";

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState<ForgotState, FormData>(forgotPasswordAction, { message: null, tone: "info" });
  return (
    <form action={action} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <label htmlFor="fp-email" className="text-sm text-slate-300">Email</label>
        <input id="fp-email" name="email" type="email" required maxLength={254} autoComplete="email" className={inputClass} />
      </div>
      {state.message ? <p role={state.tone === "error" ? "alert" : "status"} className={`text-sm ${state.tone === "error" ? "text-red-300" : "text-emerald-200"}`}>{state.message}</p> : null}
      <button type="submit" disabled={pending} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-emerald-500 text-sm font-medium text-slate-950 outline-none hover:bg-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-60">
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
        Send reset link
      </button>
    </form>
  );
}
