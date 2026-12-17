import type { Metadata } from "next";
import Link from "next/link";
import { ConfirmEmailButton } from "@/components/auth/confirm-email-button";
import { TravexLogo } from "@/components/brand/travex-logo";
import { isVerifyLinkUsable } from "@/lib/auth/recovery";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "Confirm your email", robots: { index: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

/**
 * Opening the link only shows a button. The change happens when the button is pressed, so mail scanners and link
 * previews that fetch every URL in a message cannot confirm (or burn) the link on the person's behalf.
 */
export default async function VerifyEmailPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const usable = await isVerifyLinkUsable(db, token);
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <TravexLogo className="mb-8" />
        <div className="rounded-2xl border border-white/10 bg-card/70 p-6 shadow-2xl shadow-black/40 backdrop-blur sm:p-8">
          {usable ? (
            <>
              <h1 className="text-2xl font-semibold tracking-tight">Confirm your email</h1>
              <p className="mb-6 mt-1.5 text-sm text-muted-foreground">Press the button to confirm that this address is yours.</p>
              <ConfirmEmailButton token={token} />
            </>
          ) : (
            <>
              <h1 className="mb-2 text-xl font-semibold tracking-tight">This link does not work</h1>
              <p role="alert" className="text-sm text-muted-foreground">It may have expired or already been used. You can ask for a new one from Settings.</p>
              <Link href="/login" className="mt-6 inline-block text-sm text-emerald-300 underline-offset-4 hover:underline">Go to sign in</Link>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
