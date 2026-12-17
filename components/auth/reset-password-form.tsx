"use client";

import { useActionState } from "react";
import { Loader2 } from "lucide-react";
import { resetPasswordAction, type ResetState } from "@/app/(auth)/reset-password/[token]/actions";

const inputClass =
  "h-11 w-full rounded-md border border-white/10 bg-white/5 px-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/20";

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<ResetState, FormData>(resetPasswordAction.bind(null, token), { message: null });
  return (
    <form action={action} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <label htmlFor="rp-password" className="text-sm text-slate-300">New password</label>
        <input id="rp-password" name="password" type="password" required minLength={8} maxLength={128} autoComplete="new-password" className={inputClass} aria-describedby="rp-help" />
        <p id="rp-help" className="text-xs text-slate-500">At least 8 characters, with a letter and a number.</p>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="rp-confirm" className="text-sm text-slate-300">Type it again</label>
        <input id="rp-confirm" name="confirm" type="password" required maxLength={128} autoComplete="new-password" className={inputClass} />
      </div>
      {state.message ? <p role="alert" className="text-sm text-red-300">{state.message}</p> : null}
      <button type="submit" disabled={pending} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-emerald-500 text-sm font-medium text-slate-950 outline-none hover:bg-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-60">
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
        Change password
      </button>
    </form>
  );
}
