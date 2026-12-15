import type { ReactNode } from "react";
import Link from "next/link";
import { TravexLogo } from "@/components/brand/travex-logo";

interface LegalPageProps {
  title: string;
  children: ReactNode;
}

/** Shared shell for the Terms and Privacy placeholder pages. */
export function LegalPage({ title, children }: LegalPageProps) {
  return (
    <main className="mx-auto min-h-dvh w-full max-w-2xl px-4 py-10 sm:px-8">
      <TravexLogo className="mb-8" />
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <div className="mt-4 space-y-4 text-sm leading-relaxed text-muted-foreground">
        <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-200">
          Placeholder: this page is a stand-in until your legal team supplies
          the final text.
        </p>
        {children}
      </div>
      <Link
        href="/register"
        prefetch={false}
        className="mt-8 inline-block text-sm font-medium text-primary hover:underline"
      >
        ← Back to registration
      </Link>
    </main>
  );
}
