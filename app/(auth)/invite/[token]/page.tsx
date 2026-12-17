import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AcceptInviteForm } from "@/components/auth/accept-invite-form";
import { TravexLogo } from "@/components/brand/travex-logo";
import { db } from "@/lib/db";
import { getOptionalSession } from "@/lib/session";
import { describeInvitation } from "@/lib/team/members";
import { ROLE_LABELS } from "@/lib/tenant";

export const metadata: Metadata = { title: "Join a workspace", robots: { index: false } };
export const dynamic = "force-dynamic";

const PROBLEMS = {
  invalid: "This invitation link is not valid. Check that you copied all of it.",
  expired: "This invitation has expired. Ask the person who invited you to send a new one.",
  used: "This invitation has already been used or was withdrawn. Ask for a new one.",
} as const;

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  if (await getOptionalSession()) redirect("/dashboard");
  const { token } = await params;
  const invitation = await describeInvitation(db, token);

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <TravexLogo className="mb-8" />
        <div className="rounded-2xl border border-white/10 bg-card/70 p-6 shadow-2xl shadow-black/40 backdrop-blur sm:p-8">
          {invitation.ok ? (
            <>
              <header className="mb-6 space-y-1.5">
                <h1 className="text-2xl font-semibold tracking-tight">Join {invitation.farmName}</h1>
                <p className="text-sm text-muted-foreground">
                  {invitation.invitedBy ? `${invitation.invitedBy} invited you` : "You have been invited"} as{" "}
                  <strong className="text-slate-200">{ROLE_LABELS[invitation.role]}</strong>. Create your account to continue.
                </p>
              </header>
              <AcceptInviteForm token={token} email={invitation.email} />
            </>
          ) : (
            <>
              <h1 className="mb-2 text-xl font-semibold tracking-tight">Invitation unavailable</h1>
              <p role="alert" className="text-sm text-muted-foreground">{PROBLEMS[invitation.reason]}</p>
              <Link href="/login" className="mt-6 inline-block text-sm text-emerald-300 underline-offset-4 hover:underline">Go to sign in</Link>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
