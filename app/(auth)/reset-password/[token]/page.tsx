import type { Metadata } from "next";
import Link from "next/link";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { TravexLogo } from "@/components/brand/travex-logo";
import { isResetLinkUsable } from "@/lib/auth/recovery";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const usable = await isResetLinkUsable(db, token);
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <TravexLogo className="mb-8" />
        <div className="rounded-2xl border border-white/10 bg-card/70 p-6 shadow-2xl shadow-black/40 backdrop-blur sm:p-8">
          {usable ? (
            <>
              <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
              <p className="mb-6 mt-1.5 text-sm text-muted-foreground">You will be signed out everywhere else.</p>
              <ResetPasswordForm token={token} />
            </>
          ) : (
            <>
              <h1 className="mb-2 text-xl font-semibold tracking-tight">This link does not work</h1>
              <p role="alert" className="text-sm text-muted-foreground">It may have expired or already been used. Reset links work once.</p>
              <Link href="/forgot-password" className="mt-6 inline-block text-sm text-emerald-300 underline-offset-4 hover:underline">Request a new link</Link>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
