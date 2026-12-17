"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { verifyEmailAction, type VerifyState } from "@/app/(auth)/verify-email/[token]/actions";

export function ConfirmEmailButton({ token }: { token: string }) {
  const [state, action, pending] = useActionState<VerifyState, FormData>(() => verifyEmailAction(token), { done: false, message: null });
  if (state.done) {
    return (
      <div className="space-y-4">
        <p role="status" className="text-sm text-emerald-200">{state.message}</p>
        <Link href="/dashboard" className="inline-block text-sm text-emerald-300 underline-offset-4 hover:underline">Continue to Travex</Link>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4">
      {state.message ? <p role="alert" className="text-sm text-red-300">{state.message}</p> : null}
      <button type="submit" disabled={pending} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-emerald-500 text-sm font-medium text-slate-950 outline-none hover:bg-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-60">
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
        Confirm my email
      </button>
    </form>
  );
}
