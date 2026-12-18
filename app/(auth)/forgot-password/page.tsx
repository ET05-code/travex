import type { Metadata } from "next";
import Link from "next/link";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { TravexLogo } from "@/components/brand/travex-logo";

export const metadata: Metadata = { title: "Reset your password", robots: { index: false } };

export default function ForgotPasswordPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <TravexLogo className="mb-8" />
        <div className="rounded-2xl border border-white/10 bg-card/70 p-6 shadow-2xl shadow-black/40 backdrop-blur sm:p-8">
          <h1 className="text-2xl font-semibold tracking-tight">Forgot your password?</h1>
          <p className="mb-6 mt-1.5 text-sm text-muted-foreground">Enter the email you signed up with and we will send you a link to choose a new one.</p>
          <ForgotPasswordForm />
          <Link href="/login" className="mt-6 inline-block text-sm text-emerald-300 underline-offset-4 hover:underline">Back to sign in</Link>
        </div>
      </div>
    </main>
  );
}
