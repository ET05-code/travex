import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BrandShowcase } from "@/components/auth/brand-showcase";
import { RegisterForm } from "@/components/auth/register-form";
import { TravexLogo } from "@/components/brand/travex-logo";
import { getOptionalSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Create your workspace",
  description:
    "Register your farm or organisation on Travex with an email address or mobile number.",
};

export default async function RegisterPage() {
  if (await getOptionalSession()) redirect("/dashboard");

  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <BrandShowcase />

      <section className="relative flex items-center justify-center overflow-hidden px-4 py-10 sm:px-8">
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(50%_40%_at_50%_0%,rgba(16,185,129,0.10),transparent_70%)]"
          aria-hidden="true"
        />

        <div className="relative w-full max-w-md">
          <TravexLogo className="mb-8 lg:hidden" />

          <div className="rounded-2xl border border-white/10 bg-card/70 p-6 shadow-2xl shadow-black/40 backdrop-blur sm:p-8">
            <header className="mb-6 space-y-1.5">
              <h1 className="text-2xl font-semibold tracking-tight">
                Create your workspace
              </h1>
              <p className="text-sm text-muted-foreground">
                Each organisation gets its own isolated Travex tenant. Start
                with your email or mobile number.
              </p>
            </header>

            <RegisterForm />
          </div>

          <p className="mt-6 text-center text-xs text-muted-foreground">
            © {new Date().getFullYear()} Travex. Secure by design.
          </p>
        </div>
      </section>
    </main>
  );
}
