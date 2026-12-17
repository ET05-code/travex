"use client";

import { useActionState } from "react";
import { Loader2 } from "lucide-react";
import { acceptInviteAction, type AcceptState } from "@/app/(auth)/invite/[token]/actions";

const inputClass =
  "h-11 w-full rounded-md border border-white/10 bg-white/5 px-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/20";

export function AcceptInviteForm({ token, email }: { token: string; email: string }) {
  const [state, action, pending] = useActionState<AcceptState, FormData>(acceptInviteAction.bind(null, token), { message: null });
  return (
    <form action={action} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <label htmlFor="inv-email" className="text-sm text-slate-300">Email</label>
        <input id="inv-email" value={email} readOnly aria-readonly="true" className={`${inputClass} text-slate-400`} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="inv-name" className="text-sm text-slate-300">Full name</label>
        <input id="inv-name" name="fullName" defaultValue={state.fullName ?? ""} key={state.fullName ?? "initial"} required minLength={2} maxLength={100} autoComplete="name" className={inputClass} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="inv-password" className="text-sm text-slate-300">Choose a password</label>
        <input id="inv-password" name="password" type="password" required minLength={8} maxLength={128} autoComplete="new-password" className={inputClass} aria-describedby="inv-password-help" />
        <p id="inv-password-help" className="text-xs text-slate-500">At least 8 characters, with a letter and a number.</p>
      </div>
      {state.message ? <p role="alert" className="text-sm text-red-300">{state.message}</p> : null}
      <button type="submit" disabled={pending} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-emerald-500 text-sm font-medium text-slate-950 outline-none hover:bg-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-60">
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
        Join workspace
      </button>
    </form>
  );
}
