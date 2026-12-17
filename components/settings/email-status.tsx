"use client";

import { useActionState } from "react";
import { BadgeCheck, Loader2, Mail } from "lucide-react";
import { resendVerificationAction } from "@/app/dashboard/settings/account-actions";

export function EmailStatus({ email, verified, canSend }: { email: string; verified: boolean; canSend: boolean }) {
  const [state, action, pending] = useActionState<{ message: string | null }, FormData>(async () => resendVerificationAction(), { message: null });
  return (
    <section aria-labelledby="email-heading" className="rounded-xl border border-white/10 bg-slate-900/60 p-5">
      <h2 id="email-heading" className="mb-3 flex items-center gap-2 text-sm font-semibold text-white"><Mail className="size-4 text-emerald-300" aria-hidden="true" /> Your email</h2>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="text-slate-100">{email}</span>
        {verified ? (
          <span className="inline-flex items-center gap-1 text-emerald-300"><BadgeCheck className="size-4" aria-hidden="true" /> Confirmed</span>
        ) : (
          <>
            <span className="text-amber-300">Not confirmed</span>
            {canSend ? (
              <form action={action}>
                <button type="submit" disabled={pending} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/10 px-3 text-xs text-slate-200 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-60">
                  {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
                  Send confirmation email
                </button>
              </form>
            ) : (
              <span className="text-xs text-slate-500">This server is not set up to send email.</span>
            )}
          </>
        )}
      </div>
      {state.message ? <p role="status" className="mt-2 text-xs text-slate-300">{state.message}</p> : null}
    </section>
  );
}
