#!/usr/bin/env bash
# Travex Phase 1 restore script. Run from the project root (the folder containing package.json):
#   bash restore-phase1.sh
# It (1) pins the Tailwind 3 toolchain, (2) removes conflicting PostCSS/Tailwind configs,
# (3) writes every Phase 1 source file, (4) type-checks and builds.
# It never touches package.json, tsconfig.json, .env, prisma/ or your own src/ files.
set -e

if [ ! -f package.json ]; then echo "Run this from the folder that contains package.json"; exit 1; fi

echo "==> 1/5  Installing the exact toolchain Phase 1 was built and tested with"
npm uninstall @tailwindcss/postcss >/dev/null 2>&1 || true
npm install -D tailwindcss@3.4.19 postcss autoprefixer
npm install tailwindcss-animate @radix-ui/react-slot @radix-ui/react-tabs @radix-ui/react-popover \
  @radix-ui/react-tooltip cmdk class-variance-authority clsx tailwind-merge lucide-react \
  libphonenumber-js geist

echo "==> 2/5  Removing config files that conflict with Tailwind 3 (Tailwind 4 leftovers)"
rm -f postcss.config.js postcss.config.cjs .postcssrc .postcssrc.json \
      tailwind.config.js tailwind.config.mjs tailwind.config.cjs

echo "==> 3/5  Writing Phase 1 files (33)"
mkdir -p "app/(auth)/register"
cat > "app/(auth)/register/actions.ts" <<'__TRAVEX_FILE_EOF__'
"use server";

import {
  parseRegisterInput,
  slugifyTenant,
  validateRegistration,
  type RegisterResult,
} from "@/lib/validation/register";

/**
 * Creates a new tenant workspace and its owner account.
 *
 * Phase 1 only validates and returns the destination. Phase 2 replaces the
 * TODO block with the real persistence layer.
 */
export async function registerAction(input: unknown): Promise<RegisterResult> {
  const parsed = parseRegisterInput(input);
  if (!parsed) {
    return {
      ok: false,
      errors: {},
      formError: "We couldn't read that request. Please try again.",
    };
  }

  const errors = validateRegistration(parsed);
  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const tenantSlug = slugifyTenant(parsed.organisation);

  // TODO (Phase 2), inside one database transaction:
  //  1. Reject if the email / E.164 phone already exists (uniform error
  //     message to avoid account enumeration).
  //  2. INSERT tenant { slug: tenantSlug, name: parsed.organisation }.
  //  3. INSERT user { tenant_id, role: "owner", password_hash (argon2id) }.
  //  4. Send the verification email, or SMS OTP for phone sign-ups.
  //  5. Issue a session cookie scoped to the tenant.
  // Also add rate limiting and bot protection in front of this action.

  return { ok: true, tenantSlug, redirectTo: "/dashboard" };
}
__TRAVEX_FILE_EOF__
mkdir -p "app/(auth)/register"
cat > "app/(auth)/register/page.tsx" <<'__TRAVEX_FILE_EOF__'
import type { Metadata } from "next";
import { BrandShowcase } from "@/components/auth/brand-showcase";
import { RegisterForm } from "@/components/auth/register-form";
import { TravexLogo } from "@/components/brand/travex-logo";

export const metadata: Metadata = {
  title: "Create your workspace",
  description:
    "Register your farm or organisation on Travex with an email address or mobile number.",
};

export default function RegisterPage() {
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
__TRAVEX_FILE_EOF__
mkdir -p "app/dashboard/[section]"
cat > "app/dashboard/[section]/page.tsx" <<'__TRAVEX_FILE_EOF__'
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PawPrint, Settings2, ShieldAlert, type LucideIcon } from "lucide-react";

const SECTION_SLUGS = ["livestock", "geofences", "settings"] as const;
type SectionSlug = (typeof SECTION_SLUGS)[number];

interface SectionCopy {
  title: string;
  description: string;
  icon: LucideIcon;
}

const SECTIONS: Record<SectionSlug, SectionCopy> = {
  livestock: {
    title: "Livestock Directory",
    description:
      "Every tagged animal in your herd, with health, location history and assigned device.",
    icon: PawPrint,
  },
  geofences: {
    title: "Geofences & Alerts",
    description:
      "Draw virtual boundaries and review breach, battery and connectivity alerts.",
    icon: ShieldAlert,
  },
  settings: {
    title: "Tenant Settings",
    description:
      "Manage your organisation profile, team members, roles and billing.",
    icon: Settings2,
  },
};

function isSectionSlug(value: string): value is SectionSlug {
  return (SECTION_SLUGS as readonly string[]).includes(value);
}

// Only the known sections exist; anything else under /dashboard is a 404.
export const dynamicParams = false;

export function generateStaticParams(): { section: SectionSlug }[] {
  return SECTION_SLUGS.map((section) => ({ section }));
}

interface SectionPageProps {
  params: Promise<{ section: string }>;
}

export async function generateMetadata({
  params,
}: SectionPageProps): Promise<Metadata> {
  const { section } = await params;
  return { title: isSectionSlug(section) ? SECTIONS[section].title : "Not found" };
}

/**
 * Placeholder for sections that ship in later phases. Real implementations
 * live in their own folders (e.g. app/dashboard/livestock/page.tsx) and take
 * precedence over this dynamic segment automatically.
 */
export default async function DashboardSectionPage({
  params,
}: SectionPageProps) {
  const { section } = await params;
  if (!isSectionSlug(section)) notFound();

  const { title, description, icon: Icon } = SECTIONS[section];

  return (
    <div className="relative flex flex-1 items-center justify-center overflow-hidden p-6">
      <div className="absolute inset-0 bg-telemetry-grid" aria-hidden="true" />
      <div className="relative max-w-md rounded-xl border border-white/10 bg-slate-900/80 p-8 text-center backdrop-blur-md">
        <span className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl bg-emerald-400/10 text-emerald-300 ring-1 ring-emerald-400/20">
          <Icon className="size-6" aria-hidden="true" />
        </span>
        <h1 className="text-xl font-semibold tracking-tight text-white">
          {title}
        </h1>
        <p className="mt-2 text-sm text-slate-400">{description}</p>
        <p className="mt-4 inline-block rounded-full border border-white/10 px-3 py-1 text-xs text-slate-400">
          Arrives in a later phase
        </p>
      </div>
    </div>
  );
}
__TRAVEX_FILE_EOF__
mkdir -p "app/dashboard"
cat > "app/dashboard/layout.tsx" <<'__TRAVEX_FILE_EOF__'
import type { ReactNode } from "react";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { getTenantSession } from "@/lib/session";

/**
 * Persistent shell for every /dashboard/* route. The tenant session is
 * resolved once on the server and handed to the client shell as plain props,
 * so child pages can rely on a single, tenant-scoped source of truth.
 */
export default async function DashboardLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  const session = await getTenantSession();

  return <DashboardShell session={session}>{children}</DashboardShell>;
}
__TRAVEX_FILE_EOF__
mkdir -p "app/dashboard"
cat > "app/dashboard/page.tsx" <<'__TRAVEX_FILE_EOF__'
import type { Metadata } from "next";
import {
  BatteryLow,
  HeartPulse,
  PawPrint,
  ShieldAlert,
} from "lucide-react";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { MapWorkspace } from "@/components/dashboard/map-workspace";
import { getFleetSummary } from "@/lib/fleet";
import { getTenantSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Command Map",
};

const numberFormat = new Intl.NumberFormat("en-US");

export default async function CommandCenterPage() {
  const session = await getTenantSession();
  const summary = await getFleetSummary(session.tenant.id);

  const sensorHealthPct =
    summary.sensorsTotal === 0
      ? 0
      : Math.round((summary.sensorsOnline / summary.sensorsTotal) * 1000) / 10;

  return (
    <div className="relative flex-1">
      <MapWorkspace />

      <section
        aria-label="Herd summary"
        className="pointer-events-none relative z-10 grid gap-3 p-4 sm:grid-cols-2 sm:gap-4 sm:p-6 xl:grid-cols-4"
      >
        <KpiCard
          label="Total livestock"
          value={numberFormat.format(summary.totalLivestock)}
          detail={`+${summary.newThisWeek} added this week`}
          icon={PawPrint}
          tone="emerald"
        />
        <KpiCard
          label="Sensor health"
          value={`${sensorHealthPct}%`}
          detail={`${numberFormat.format(summary.sensorsOnline)} of ${numberFormat.format(summary.sensorsTotal)} sensors online`}
          icon={HeartPulse}
          tone="sky"
          progress={sensorHealthPct}
        />
        <KpiCard
          label="Low battery units"
          value={numberFormat.format(summary.lowBatteryUnits)}
          detail={`Below ${summary.lowBatteryThresholdPct}% charge`}
          icon={BatteryLow}
          tone="amber"
        />
        <KpiCard
          label="Geofence breaches"
          value={numberFormat.format(summary.geofenceBreaches)}
          detail={`Active in the last ${summary.breachWindowHours} hours`}
          icon={ShieldAlert}
          tone="red"
          pulse={summary.geofenceBreaches > 0}
        />
      </section>
    </div>
  );
}
__TRAVEX_FILE_EOF__
mkdir -p "app"
cat > "app/globals.css" <<'__TRAVEX_FILE_EOF__'
@tailwind base;
@tailwind components;
@tailwind utilities;

@layer base {
  /* Travex is a dark-first product: tokens below are the dark palette. */
  :root {
    --background: 222 47% 5%;
    --foreground: 210 40% 96%;
    --card: 222 47% 8%;
    --card-foreground: 210 40% 96%;
    --popover: 222 47% 7%;
    --popover-foreground: 210 40% 96%;
    --primary: 160 84% 39%;
    --primary-foreground: 222 47% 5%;
    --secondary: 217 33% 17%;
    --secondary-foreground: 210 40% 96%;
    --muted: 217 33% 17%;
    --muted-foreground: 215 20% 65%;
    --accent: 217 33% 17%;
    --accent-foreground: 210 40% 96%;
    --destructive: 0 84% 60%;
    --destructive-foreground: 210 40% 98%;
    --border: 217 33% 17%;
    --input: 217 33% 20%;
    --ring: 160 84% 39%;
    --radius: 0.625rem;
  }

  * {
    @apply border-border;
  }

  body {
    @apply bg-background text-foreground;
  }
}

@layer utilities {
  /* Subtle telemetry grid: minor lines every 32px, major lines every 160px. */
  .bg-telemetry-grid {
    background-image:
      linear-gradient(to right, rgb(148 163 184 / 0.05) 1px, transparent 1px),
      linear-gradient(to bottom, rgb(148 163 184 / 0.05) 1px, transparent 1px),
      linear-gradient(to right, rgb(148 163 184 / 0.09) 1px, transparent 1px),
      linear-gradient(to bottom, rgb(148 163 184 / 0.09) 1px, transparent 1px);
    background-size:
      32px 32px,
      32px 32px,
      160px 160px,
      160px 160px;
  }
}
__TRAVEX_FILE_EOF__
mkdir -p "app"
cat > "app/layout.tsx" <<'__TRAVEX_FILE_EOF__'
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Travex — Livestock Intelligence",
    template: "%s · Travex",
  },
  description:
    "Enterprise IoT livestock tracking, virtual fencing and herd telemetry for multi-tenant operations.",
};

export const viewport: Viewport = {
  themeColor: "#020617",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="en"
      className={`dark ${GeistSans.variable} ${GeistMono.variable}`}
    >
      <body className="min-h-dvh bg-background font-sans text-foreground antialiased">
        {children}
      </body>
    </html>
  );
}
__TRAVEX_FILE_EOF__
mkdir -p "app"
cat > "app/page.tsx" <<'__TRAVEX_FILE_EOF__'
import { redirect } from "next/navigation";

/**
 * Temporary entry point. Once the login flow exists this should route based
 * on the session: authenticated users -> /dashboard, others -> /login.
 */
export default function RootPage(): never {
  redirect("/register");
}
__TRAVEX_FILE_EOF__
cat > "check-imports.sh" <<'__TRAVEX_FILE_EOF__'
#!/usr/bin/env bash
# Lists every "@/..." import that does not resolve to a file in this project.
missing=0
while IFS=: read -r file spec; do
  p="${spec#@/}"
  for c in "$p.ts" "$p.tsx" "$p/index.ts" "$p/index.tsx"; do [ -f "$c" ] && continue 2; done
  echo "MISSING  $p.ts(x)   <- imported by $file"; missing=1
done < <(grep -rhoE --include='*.ts' --include='*.tsx' --exclude-dir=node_modules --exclude-dir=.next --exclude-dir=generated \
  "from ['\"]@/[^'\"]+['\"]" . -H 2>/dev/null | sed -E "s#^\./([^:]+):from ['\"](@/[^'\"]+)['\"]#\1:\2#")
[ $missing -eq 0 ] && echo "all @/ imports resolve"
__TRAVEX_FILE_EOF__
mkdir -p "components/auth"
cat > "components/auth/brand-showcase.tsx" <<'__TRAVEX_FILE_EOF__'
import type { ComponentType, SVGProps } from "react";
import { Building2, Hexagon, Radio } from "lucide-react";
import { TravexLogo } from "@/components/brand/travex-logo";

interface Feature {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  title: string;
  description: string;
}

const FEATURES: readonly Feature[] = [
  {
    icon: Radio,
    title: "Live herd telemetry",
    description: "GPS, activity and battery health from every collar and tag.",
  },
  {
    icon: Hexagon,
    title: "Virtual fencing",
    description: "Draw boundaries once and get alerted the moment one is crossed.",
  },
  {
    icon: Building2,
    title: "Built for multi-tenant operations",
    description: "Isolated workspaces for each farm, cooperative or company.",
  },
];

interface FeedRow {
  tag: string;
  zone: string;
  battery: number;
  status: "ok" | "alert";
}

const LIVE_FEED: readonly FeedRow[] = [
  { tag: "CM-0412", zone: "North Pasture", battery: 87, status: "ok" },
  { tag: "CM-0188", zone: "River Paddock", battery: 64, status: "ok" },
  { tag: "CM-0933", zone: "Boundary B-7", battery: 21, status: "alert" },
];

const CONTOUR_RADII: readonly number[] = [60, 110, 160, 210, 260, 310, 360];

/**
 * Immersive, dark branding panel for the auth screens. Purely presentational
 * (server component, no client JS).
 */
export function BrandShowcase() {
  return (
    <aside className="relative hidden overflow-hidden bg-slate-950 lg:flex lg:flex-col">
      {/* Background layers */}
      <div className="absolute inset-0 bg-telemetry-grid" aria-hidden="true" />
      <div
        className="absolute inset-0 bg-[radial-gradient(60%_50%_at_20%_15%,rgba(16,185,129,0.22),transparent_70%),radial-gradient(50%_45%_at_85%_85%,rgba(14,165,233,0.16),transparent_70%)]"
        aria-hidden="true"
      />
      <svg
        className="absolute inset-0 h-full w-full text-emerald-300/[0.12]"
        viewBox="0 0 800 900"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        aria-hidden="true"
      >
        {CONTOUR_RADII.map((radius, index) => (
          <ellipse
            key={radius}
            cx="560"
            cy="470"
            rx={radius * 1.25}
            ry={radius * 0.85}
            transform={`rotate(${-22 + index * 3} 560 470)`}
          />
        ))}
        <path
          d="M470 330 640 300 720 410 650 560 500 540 440 440Z"
          className="text-emerald-400"
          stroke="currentColor"
          strokeOpacity="0.7"
          strokeWidth="1.5"
          strokeDasharray="6 6"
        />
      </svg>

      {/* Content */}
      <div className="relative z-10 flex h-full flex-col justify-between p-10 xl:p-14">
        <TravexLogo />

        <div className="max-w-lg space-y-8">
          <div className="space-y-4">
            <p className="inline-flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1 text-xs font-medium text-emerald-300">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:animate-none" />
                <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
              </span>
              IoT livestock intelligence
            </p>
            <h2 className="text-4xl font-semibold leading-[1.1] tracking-tight text-white xl:text-5xl">
              Every animal.
              <br />
              Every boundary.
              <br />
              <span className="text-emerald-400">Every second.</span>
            </h2>
            <p className="text-base leading-relaxed text-slate-400">
              Track your herd in real time, protect pastures with virtual
              fences, and act on alerts before an animal leaves the land.
            </p>
          </div>

          <ul className="space-y-4">
            {FEATURES.map(({ icon: Icon, title, description }) => (
              <li key={title} className="flex items-start gap-3">
                <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-emerald-300">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <span>
                  <span className="block text-sm font-medium text-slate-100">
                    {title}
                  </span>
                  <span className="block text-sm text-slate-400">
                    {description}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Floating live-feed preview */}
        <div className="max-w-md rounded-xl border border-white/10 bg-slate-900/70 p-4 shadow-2xl shadow-black/40 backdrop-blur-md">
          <div className="mb-3 flex items-center justify-between text-xs">
            <span className="font-medium uppercase tracking-wider text-slate-400">
              Live feed
            </span>
            <span className="font-mono text-slate-500">sample data</span>
          </div>
          <ul className="divide-y divide-white/5">
            {LIVE_FEED.map((row) => (
              <li
                key={row.tag}
                className="flex items-center justify-between gap-3 py-2 text-sm"
              >
                <span className="flex items-center gap-2.5">
                  <span
                    className={
                      row.status === "alert"
                        ? "size-2 rounded-full bg-red-500"
                        : "size-2 rounded-full bg-emerald-400"
                    }
                    aria-hidden="true"
                  />
                  <span className="font-mono text-slate-200">{row.tag}</span>
                  <span className="text-slate-500">{row.zone}</span>
                </span>
                <span
                  className={
                    row.battery < 25
                      ? "font-mono text-amber-300"
                      : "font-mono text-slate-400"
                  }
                >
                  {row.battery}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </aside>
  );
}
__TRAVEX_FILE_EOF__
mkdir -p "components/auth"
cat > "components/auth/phone-input.tsx" <<'__TRAVEX_FILE_EOF__'
"use client";

import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import {
  getExampleNumber,
  parsePhoneNumberFromString,
  type CountryCode,
} from "libphonenumber-js/mobile";
import examples from "libphonenumber-js/examples.mobile.json";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  PINNED_COUNTRIES,
  getCountryOptions,
  national: string;
  id: string;
  value: PhoneValue;
  onChange: (value: PhoneValue) => void;
  invalid?: boolean;
  disabled?: boolean;
  "aria-describedby"?: string;
}

export function PhoneInput({
  id,
  value,
  onChange,
  invalid = false,
  disabled = false,
  "aria-describedby": describedBy,
}: PhoneInputProps) {
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const pickedRef = useRef(false);

  const countries = useMemo(() => getCountryOptions(), []);
  const selected = countries.find((country) => country.code === value.country);

  const suggested = useMemo(
    () =>
      countries.filter((country) => PINNED_COUNTRIES.includes(country.code)),
    [countries],
  );
  const others = useMemo(
    () =>
      countries.filter((country) => !PINNED_COUNTRIES.includes(country.code)),
    [countries],
  );

  const placeholder =
    getExampleNumber(value.country, examples)?.formatNational() ??
    "Phone number";

  function handleNationalChange(event: ChangeEvent<HTMLInputElement>): void {
    const cleaned = event.target.value.replace(/[^\d\s\-()+]/g, "");

    // A pasted international number ("+237 6 71 23 45 67") selects the
    // matching country and keeps only the national part.
    if (cleaned.trimStart().startsWith("+")) {
      const parsed = parsePhoneNumberFromString(cleaned);
      if (parsed?.country) {
        onChange({ country: parsed.country, national: parsed.nationalNumber });
        return;
      }
    }

    onChange({ country: value.country, national: cleaned.replace(/\+/g, "") });
  }

  function renderCountry(country: CountryOption) {
    return (
      <CommandItem
        key={country.code}
        value={`${country.name} ${country.dialCode} ${country.code}`}
        onSelect={() => {
          pickedRef.current = true;
          onChange({ country: country.code, national: value.national });
          setOpen(false);
        }}
      >
        <span aria-hidden="true" className="text-base leading-none">
          {country.flag}
        </span>
        <span className="flex-1 truncate">{country.name}</span>
        <span className="tabular-nums text-muted-foreground">
          {country.dialCode}
        </span>
        <Check
          aria-hidden="true"
          className={cn(
            "size-4 text-primary",
            country.code === value.country ? "opacity-100" : "opacity-0",
          )}
        />
      </CommandItem>
    );
  }

  return (
    <div
      className={cn(
        "flex h-10 w-full items-stretch rounded-md border bg-background/40 transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background",
        invalid ? "border-destructive" : "border-input",
        disabled && "opacity-50",
      )}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            // eslint-disable-next-line jsx-a11y/role-has-required-aria-props -- Radix PopoverTrigger injects aria-controls at runtime
            role="combobox"
            aria-expanded={open}
            aria-haspopup="listbox"
            aria-label={`Country calling code, ${selected?.name ?? "none"} selected`}
            disabled={disabled}
            className="flex shrink-0 items-center gap-1.5 rounded-l-md border-r border-input px-3 text-sm outline-none transition-colors hover:bg-accent/50 focus-visible:bg-accent/50"
          >
            <span aria-hidden="true" className="text-base leading-none">
              {selected?.flag ?? "🌐"}
            </span>
            <span className="tabular-nums text-muted-foreground">
              {selected?.dialCode ?? "+"}
            </span>
            <ChevronsUpDown
              aria-hidden="true"
              className="size-3.5 opacity-50"
            />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[min(22rem,calc(100vw-2rem))] p-0"
          onCloseAutoFocus={(event) => {
            if (pickedRef.current) {
              event.preventDefault();
              inputRef.current?.focus();
              pickedRef.current = false;
            }
          }}
        >
          <Command>
            <CommandInput placeholder="Search country or code…" />
            <CommandList>
              <CommandEmpty>No country found.</CommandEmpty>
              <CommandGroup heading="Suggested">
                {suggested.map(renderCountry)}
              </CommandGroup>
              <CommandGroup heading="All countries">
                {others.map(renderCountry)}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      <input
        ref={inputRef}
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        value={value.national}
        onChange={handleNationalChange}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        className="min-w-0 flex-1 rounded-r-md bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
      />
    </div>
  );
}
__TRAVEX_FILE_EOF__
mkdir -p "components/auth"
cat > "components/auth/register-form.tsx" <<'__TRAVEX_FILE_EOF__'
"use client";

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Eye, EyeOff, Loader2, Mail, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PhoneInput, type PhoneValue } from "@/components/auth/phone-input";
import { registerAction } from "@/app/(auth)/register/actions";
import { DEFAULT_COUNTRY } from "@/lib/countries";
import {
  validateRegistration,
  type RegisterField,
  type RegisterFieldErrors,
  type RegisterInput,
  type RegistrationMethod,
} from "@/lib/validation/register";

interface FieldProps {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}

function Field({ id, label, error, hint, children }: FieldProps) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function describedBy(id: string, error?: string, hint?: string) {
  if (error) return `${id}-error`;
  return hint ? `${id}-hint` : undefined;
}

export function RegisterForm() {
  const router = useRouter();
  const uid = useId();
  const formRef = useRef<HTMLFormElement>(null);

  const [method, setMethod] = useState<RegistrationMethod>("email");
  const [fullName, setFullName] = useState("");
  const [organisation, setOrganisation] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState<PhoneValue>({
    country: DEFAULT_COUNTRY,
    national: "",
  });
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);

  const [errors, setErrors] = useState<RegisterFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const ids = {
    email: `${uid}-email`,
    phone: `${uid}-phone`,
    fullName: `${uid}-full-name`,
    organisation: `${uid}-organisation`,
    password: `${uid}-password`,
    terms: `${uid}-terms`,
  } as const;

  function clearError(field: RegisterField): void {
    setErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function focusFirstInvalid(): void {
    requestAnimationFrame(() => {
      formRef.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    setFormError(null);

    const input: RegisterInput = {
      method,
      fullName,
      organisation,
      email,
      phoneCountry: phone.country,
      phoneNational: phone.national,
      password,
      acceptTerms,
    };

    const clientErrors = validateRegistration(input);
    setErrors(clientErrors);
    if (Object.keys(clientErrors).length > 0) {
      focusFirstInvalid();
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await registerAction(input);
      if (!result.ok) {
        setErrors(result.errors);
        setFormError(result.formError ?? null);
        setIsSubmitting(false);
        focusFirstInvalid();
        return;
      }
      // Keep the button disabled while the navigation happens.
      router.push(result.redirectTo);
    } catch {
      setFormError("Something went wrong on our side. Please try again.");
      setIsSubmitting(false);
    }
  }

  function handleMethodChange(next: string): void {
    if (next === "email" || next === "phone") {
      setMethod(next);
      setErrors({});
    }
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      noValidate
      className="space-y-5"
    >
      {formError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-red-300"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      ) : null}

      <Tabs value={method} onValueChange={handleMethodChange}>
        <TabsList aria-label="Registration method">
          <TabsTrigger value="email">
            <Mail aria-hidden="true" />
            Email
          </TabsTrigger>
          <TabsTrigger value="phone">
            <Phone aria-hidden="true" />
            Phone
          </TabsTrigger>
        </TabsList>

        <TabsContent value="email" className="mt-5">
          <Field id={ids.email} label="Work email" error={errors.email}>
            <Input
              id={ids.email}
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="you@farm.com"
              value={email}
              disabled={isSubmitting}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={describedBy(ids.email, errors.email)}
              onChange={(event) => {
                setEmail(event.target.value);
                clearError("email");
              }}
            />
          </Field>
        </TabsContent>

        <TabsContent value="phone" className="mt-5">
          <Field
            id={ids.phone}
            label="Mobile number"
            error={errors.phone}
            hint="We'll send a one-time code by SMS to verify it."
          >
            <PhoneInput
              id={ids.phone}
              value={phone}
              disabled={isSubmitting}
              invalid={Boolean(errors.phone)}
              aria-describedby={describedBy(
                ids.phone,
                errors.phone,
                "We'll send a one-time code by SMS to verify it.",
              )}
              onChange={(next) => {
                setPhone(next);
                clearError("phone");
              }}
            />
          </Field>
        </TabsContent>
      </Tabs>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={ids.fullName} label="Full name" error={errors.fullName}>
          <Input
            id={ids.fullName}
            autoComplete="name"
            placeholder="Amina Tchoua"
            value={fullName}
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.fullName)}
            aria-describedby={describedBy(ids.fullName, errors.fullName)}
            onChange={(event) => {
              setFullName(event.target.value);
              clearError("fullName");
            }}
          />
        </Field>

        <Field
          id={ids.organisation}
          label="Organisation / farm"
          error={errors.organisation}
        >
          <Input
            id={ids.organisation}
            autoComplete="organization"
            placeholder="Bamenda Ranch Co."
            value={organisation}
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.organisation)}
            aria-describedby={describedBy(ids.organisation, errors.organisation)}
            onChange={(event) => {
              setOrganisation(event.target.value);
              clearError("organisation");
            }}
          />
        </Field>
      </div>

      <Field
        id={ids.password}
        label="Password"
        error={errors.password}
        hint="At least 8 characters, with a letter and a number."
      >
        <div className="relative">
          <Input
            id={ids.password}
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            className="pr-11"
            value={password}
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.password)}
            aria-describedby={describedBy(
              ids.password,
              errors.password,
              "At least 8 characters, with a letter and a number.",
            )}
            onChange={(event) => {
              setPassword(event.target.value);
              clearError("password");
            }}
          />
          <button
            type="button"
            onClick={() => setShowPassword((current) => !current)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:text-foreground"
          >
            {showPassword ? (
              <EyeOff className="size-4" aria-hidden="true" />
            ) : (
              <Eye className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </Field>

      <div className="space-y-2">
        <div className="flex items-start gap-3">
          <input
            id={ids.terms}
            type="checkbox"
            checked={acceptTerms}
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.acceptTerms)}
            aria-describedby={errors.acceptTerms ? `${ids.terms}-error` : undefined}
            onChange={(event) => {
              setAcceptTerms(event.target.checked);
              clearError("acceptTerms");
            }}
            className="mt-0.5 size-4 shrink-0 rounded border-input bg-background accent-emerald-500 aria-[invalid=true]:outline aria-[invalid=true]:outline-1 aria-[invalid=true]:outline-destructive"
          />
          <Label
            htmlFor={ids.terms}
            className="text-sm font-normal leading-snug text-muted-foreground"
          >
            I agree to the{" "}
            <Link
              href="/terms"
              prefetch={false}
              className="text-primary hover:underline"
            >
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link
              href="/privacy"
              prefetch={false}
              className="text-primary hover:underline"
            >
              Privacy Policy
            </Link>
            .
          </Label>
        </div>
        {errors.acceptTerms ? (
          <p
            id={`${ids.terms}-error`}
            role="alert"
            className="text-xs text-destructive"
          >
            {errors.acceptTerms}
          </p>
        ) : null}
      </div>

      <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? (
          <>
            <Loader2 className="animate-spin" aria-hidden="true" />
            Creating workspace…
          </>
        ) : (
          "Create workspace"
        )}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href="/login"
          prefetch={false}
          className="font-medium text-primary hover:underline"
        >
          Sign in
        </Link>
      </p>
    </form>
  );
}
__TRAVEX_FILE_EOF__
mkdir -p "components/brand"
cat > "components/brand/travex-logo.tsx" <<'__TRAVEX_FILE_EOF__'
import { cn } from "@/lib/utils";

interface TravexMarkProps {
  className?: string;
}

/** Geofence hexagon + tracked animal + radio arcs. Inherits `currentColor`. */
export function TravexMark({ className }: TravexMarkProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={cn("size-8 shrink-0", className)}
    >
      <path
        d="M16 2.5 28 9.25v13.5L16 29.5 4 22.75V9.25L16 2.5Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="16" r="3.25" fill="currentColor" />
      <path
        d="M10.5 11a7.8 7.8 0 0 0 0 10M21.5 11a7.8 7.8 0 0 1 0 10"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface TravexLogoProps {
  /** Render the mark only (used by the collapsed sidebar). */
  markOnly?: boolean;
  className?: string;
}

export function TravexLogo({ markOnly = false, className }: TravexLogoProps) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <TravexMark className="text-emerald-400" />
      {markOnly ? (
        <span className="sr-only">Travex</span>
      ) : (
        <span className="text-lg font-semibold tracking-tight text-white">
          Travex
        </span>
      )}
    </span>
  );
}
__TRAVEX_FILE_EOF__
mkdir -p "components/dashboard"
cat > "components/dashboard/dashboard-shell.tsx" <<'__TRAVEX_FILE_EOF__'
"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Header } from "@/components/dashboard/header";
import { Sidebar } from "@/components/dashboard/sidebar";
import type { TenantSession } from "@/lib/session";

const STORAGE_KEY = "travex.sidebar.collapsed";

interface DashboardShellProps {
  session: TenantSession;
  children: ReactNode;
}

/**
 * Persistent client shell: owns only UI state (sidebar collapsed / mobile
 * drawer). Tenant data arrives as props from the server layout.
 */
export function DashboardShell({ session, children }: DashboardShellProps) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  // Restore the saved preference after hydration (avoids a server/client mismatch).
  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(STORAGE_KEY) === "1");
    } catch {
      // Storage can be unavailable (private mode, blocked cookies).
    }
  }, []);

  // Close the mobile drawer after navigating.
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Close the mobile drawer with Escape.
  useEffect(() => {
    if (!mobileOpen) return;
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") setMobileOpen(false);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileOpen]);

  function toggleCollapsed(): void {
    const next = !collapsed;
    setCollapsed(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {
      // Ignore: the preference simply won't persist.
    }
  }

  return (
    <div className="flex h-dvh overflow-hidden bg-slate-950 text-slate-100">
      <Sidebar
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        tenant={session.tenant}
        onToggleCollapsed={toggleCollapsed}
        onCloseMobile={() => setMobileOpen(false)}
      />

      {mobileOpen ? (
        <div
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <Header session={session} onOpenNav={() => setMobileOpen(true)} />
        <main
          id="main-content"
          className="relative flex min-h-0 flex-1 flex-col overflow-y-auto"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
__TRAVEX_FILE_EOF__
mkdir -p "components/dashboard"
cat > "components/dashboard/header.tsx" <<'__TRAVEX_FILE_EOF__'
"use client";

import { useEffect, useRef, type FormEvent } from "react";
import { Bell, Menu, Search } from "lucide-react";
import { ROLE_LABELS, type TenantSession } from "@/lib/session";

interface HeaderProps {
  session: TenantSession;
  onOpenNav: () => void;
}

export function Header({ session, onOpenNav }: HeaderProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  const { user, tenant, unreadAlerts } = session;

  // Ctrl/Cmd + K focuses the global search from anywhere in the dashboard.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  function handleSearch(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    // TODO (Phase 2): route to a tenant-scoped search results view, e.g.
    // /dashboard/search?q=... across livestock tags, geofences and alerts.
  }

  return (
    <header className="flex h-16 shrink-0 items-center gap-3 border-b border-white/5 bg-slate-950/90 px-4 backdrop-blur-md sm:gap-4 sm:px-6">
      <button
        type="button"
        onClick={onOpenNav}
        aria-label="Open navigation"
        aria-controls="dashboard-sidebar"
        className="flex size-10 shrink-0 items-center justify-center rounded-md text-slate-300 outline-none hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-emerald-400/60 lg:hidden"
      >
        <Menu className="size-5" aria-hidden="true" />
      </button>

      <form role="search" onSubmit={handleSearch} className="relative max-w-xl flex-1">
        <label htmlFor="global-search" className="sr-only">
          Search livestock, geofences and alerts
        </label>
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500"
          aria-hidden="true"
        />
        <input
          ref={searchRef}
          id="global-search"
          type="search"
          autoComplete="off"
          placeholder="Search tags, animals, geofences…"
          className="h-10 w-full rounded-lg border border-white/10 bg-white/5 pl-9 pr-14 text-sm text-slate-100 outline-none transition-colors placeholder:text-slate-500 focus:border-emerald-400/50 focus:bg-white/[0.07] focus:ring-2 focus:ring-emerald-400/20"
        />
        <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[11px] text-slate-400 sm:block">
          ⌘K
        </kbd>
      </form>

      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        <button
          type="button"
          aria-label={
            unreadAlerts > 0
              ? `Notifications, ${unreadAlerts} unread`
              : "Notifications"
          }
          className="relative flex size-10 items-center justify-center rounded-lg text-slate-300 outline-none transition-colors hover:bg-white/5 hover:text-white focus-visible:ring-2 focus-visible:ring-emerald-400/60"
        >
          <Bell className="size-5" aria-hidden="true" />
          {unreadAlerts > 0 ? (
            <span
              aria-hidden="true"
              className="absolute right-2 top-2 flex size-2.5"
            >
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-red-500 opacity-75 motion-reduce:animate-none" />
              <span className="relative inline-flex size-2.5 rounded-full bg-red-500 ring-2 ring-slate-950" />
            </span>
          ) : null}
        </button>

        <div className="h-6 w-px bg-white/10" aria-hidden="true" />

        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-400 to-sky-500 text-sm font-semibold text-slate-950"
          >
            {user.initials}
          </span>
          <div className="hidden min-w-0 text-left leading-tight sm:block">
            <p className="truncate text-sm font-medium text-slate-100">
              {user.name}
            </p>
            <p className="truncate text-xs text-slate-500">
              {ROLE_LABELS[user.role]} · {tenant.name}
            </p>
          </div>
        </div>
      </div>
    </header>
  );
}
__TRAVEX_FILE_EOF__
mkdir -p "components/dashboard"
cat > "components/dashboard/kpi-card.tsx" <<'__TRAVEX_FILE_EOF__'
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type KpiTone = "emerald" | "sky" | "amber" | "red";

interface ToneStyles {
  icon: string;
  bar: string;
  ping: string;
}

const TONES: Record<KpiTone, ToneStyles> = {
  emerald: {
    icon: "bg-emerald-400/10 text-emerald-300 ring-emerald-400/20",
    bar: "bg-emerald-400",
    ping: "bg-emerald-400",
  },
  sky: {
    icon: "bg-sky-400/10 text-sky-300 ring-sky-400/20",
    bar: "bg-sky-400",
    ping: "bg-sky-400",
  },
  amber: {
    icon: "bg-amber-400/10 text-amber-300 ring-amber-400/20",
    bar: "bg-amber-400",
    ping: "bg-amber-400",
  },
  red: {
    icon: "bg-red-500/10 text-red-300 ring-red-500/25",
    bar: "bg-red-500",
    ping: "bg-red-500",
  },
};

interface KpiCardProps {
  label: string;
  value: string;
  detail: string;
  icon: LucideIcon;
  tone: KpiTone;
  /** Optional 0-100 value rendered as a progress bar. */
  progress?: number;
  /** Show a pulsing indicator on the icon (active alerts). */
  pulse?: boolean;
}

export function KpiCard({
  label,
  value,
  detail,
  icon: Icon,
  tone,
  progress,
  pulse = false,
}: KpiCardProps) {
  const styles = TONES[tone];
  const clampedProgress =
    progress === undefined ? undefined : Math.min(100, Math.max(0, progress));

  return (
    <article className="pointer-events-auto rounded-xl border border-white/10 bg-slate-900/80 backdrop-blur-md p-4 shadow-xl shadow-black/30">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="truncate text-xs font-medium uppercase tracking-wider text-slate-400">
            {label}
          </p>
          <p className="text-3xl font-semibold tabular-nums tracking-tight text-white">
            {value}
          </p>
        </div>

        <span
          className={cn(
            "relative flex size-10 shrink-0 items-center justify-center rounded-lg ring-1",
            styles.icon,
          )}
        >
          <Icon className="size-5" aria-hidden="true" />
          {pulse ? (
            <span
              aria-hidden="true"
              className="absolute -right-1 -top-1 flex size-2.5"
            >
              <span
                className={cn(
                  "absolute inline-flex size-full animate-ping rounded-full opacity-75 motion-reduce:animate-none",
                  styles.ping,
                )}
              />
              <span
                className={cn(
                  "relative inline-flex size-2.5 rounded-full ring-2 ring-slate-900",
                  styles.ping,
                )}
              />
            </span>
          ) : null}
        </span>
      </div>

      {clampedProgress !== undefined ? (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={clampedProgress}
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10"
        >
          <div
            className={cn("h-full rounded-full", styles.bar)}
            style={{ width: `${clampedProgress}%` }}
          />
        </div>
      ) : null}

      <p className="mt-2 text-xs text-slate-400">{detail}</p>
    </article>
  );
}
__TRAVEX_FILE_EOF__
mkdir -p "components/dashboard"
cat > "components/dashboard/map-workspace.tsx" <<'__TRAVEX_FILE_EOF__'
interface Point {
  x: number;
  y: number;
}

const PASTURE_A = "180,160 520,120 640,260 560,430 300,470 140,330";
const PASTURE_B = "700,300 960,250 1030,420 910,560 720,540";
const RIVER_PATH = "M0 590 C 200 550, 360 670, 560 620 S 900 670, 1200 630";

/** Sample animals inside their geofences (static placeholder positions). */
const HERD: readonly Point[] = [
  { x: 260, y: 230 },
  { x: 310, y: 300 },
  { x: 380, y: 210 },
  { x: 430, y: 290 },
  { x: 480, y: 200 },
  { x: 520, y: 330 },
  { x: 350, y: 380 },
  { x: 230, y: 330 },
  { x: 440, y: 380 },
  { x: 560, y: 290 },
  { x: 780, y: 380 },
  { x: 850, y: 330 },
  { x: 920, y: 430 },
  { x: 820, y: 480 },
  { x: 740, y: 450 },
];

/** Animals currently outside their geofence. */
const BREACHES: readonly Point[] = [
  { x: 1010, y: 560 },
  { x: 150, y: 530 },
];

/**
 * Full-bleed placeholder for the live map. Phase 2 mounts the real map
 * engine (MapLibre/Mapbox) into this container; the KPI overlay and the
 * surrounding shell stay unchanged.
 */
export function MapWorkspace() {
  return (
    <div
      className="absolute inset-0 overflow-hidden bg-gradient-to-br from-slate-950 via-[#071420] to-slate-950"
      role="img"
      aria-label="Map workspace preview showing two pasture geofences, livestock positions and two boundary breaches"
    >
      <div className="absolute inset-0 bg-telemetry-grid" aria-hidden="true" />

      <svg
        className="absolute inset-0 size-full"
        viewBox="0 0 1200 700"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        {/* River */}
        <path
          d={RIVER_PATH}
          fill="none"
          className="stroke-sky-400/10"
          strokeWidth="26"
          strokeLinecap="round"
        />
        <path
          d={RIVER_PATH}
          fill="none"
          className="stroke-sky-400/30"
          strokeWidth="1.5"
        />

        {/* Geofences */}
        <polygon
          points={PASTURE_A}
          className="fill-emerald-400/[0.07] stroke-emerald-400/70"
          strokeWidth="1.5"
          strokeDasharray="7 6"
        />
        <polygon
          points={PASTURE_B}
          className="fill-sky-400/[0.07] stroke-sky-400/70"
          strokeWidth="1.5"
          strokeDasharray="7 6"
        />

        {/* Livestock */}
        {HERD.map((animal) => (
          <g key={`${animal.x}-${animal.y}`}>
            <circle
              cx={animal.x}
              cy={animal.y}
              r="10"
              className="fill-emerald-400/15"
            />
            <circle
              cx={animal.x}
              cy={animal.y}
              r="3.5"
              className="fill-emerald-300"
            />
          </g>
        ))}

        {/* Breaching animals */}
        {BREACHES.map((animal) => (
          <g key={`breach-${animal.x}-${animal.y}`}>
            <circle
              cx={animal.x}
              cy={animal.y}
              r="12"
              className="origin-center animate-ping fill-red-500/40 [transform-box:fill-box] motion-reduce:animate-none"
            />
            <circle
              cx={animal.x}
              cy={animal.y}
              r="4.5"
              className="fill-red-500 stroke-slate-950"
              strokeWidth="1.5"
            />
          </g>
        ))}
      </svg>

      {/* Legibility vignette and KPI backdrop */}
      <div
        className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(2,6,23,0.85)_100%)]"
        aria-hidden="true"
      />
      <div
        className="absolute inset-x-0 top-0 h-56 bg-gradient-to-b from-slate-950/80 to-transparent"
        aria-hidden="true"
      />

      {/* Legend */}
      <div className="absolute bottom-4 left-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-white/10 bg-slate-900/80 px-3 py-2 text-xs text-slate-300 backdrop-blur-md sm:bottom-6 sm:left-6">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-emerald-300" aria-hidden="true" />
          Livestock
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className="h-0 w-3.5 border-t border-dashed border-emerald-400"
            aria-hidden="true"
          />
          Geofence
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-red-500" aria-hidden="true" />
          Breach
        </span>
      </div>

      {/* Status readout */}
      <div className="absolute bottom-4 right-4 hidden items-center gap-3 rounded-lg border border-white/10 bg-slate-900/80 px-3 py-2 font-mono text-xs text-slate-400 backdrop-blur-md sm:flex sm:bottom-6 sm:right-6">
        <span>5.9597° N, 10.1460° E</span>
        <span className="h-3 w-px bg-white/10" aria-hidden="true" />
        <span>Live map engine mounts here</span>
      </div>
    </div>
  );
}
__TRAVEX_FILE_EOF__
mkdir -p "components/dashboard"
cat > "components/dashboard/sidebar.tsx" <<'__TRAVEX_FILE_EOF__'
"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Map as MapIcon,
  PanelLeftClose,
  PanelLeftOpen,
  PawPrint,
  Settings2,
  ShieldAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import { TravexLogo } from "@/components/brand/travex-logo";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { PLAN_LABELS, type TenantSession } from "@/lib/session";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Match the pathname exactly instead of by prefix. */
  exact?: boolean;
}

const NAV_ITEMS: readonly NavItem[] = [
  { href: "/dashboard", label: "Command Map", icon: MapIcon, exact: true },
  { href: "/dashboard/livestock", label: "Livestock Directory", icon: PawPrint },
  { href: "/dashboard/geofences", label: "Geofences & Alerts", icon: ShieldAlert },
  { href: "/dashboard/settings", label: "Tenant Settings", icon: Settings2 },
];

interface SidebarProps {
  collapsed: boolean;
  mobileOpen: boolean;
  tenant: TenantSession["tenant"];
  onToggleCollapsed: () => void;
  onCloseMobile: () => void;
}

function isActive(pathname: string, item: NavItem): boolean {
  return item.exact
    ? pathname === item.href
    : pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function Sidebar({
  collapsed,
  mobileOpen,
  tenant,
  onToggleCollapsed,
  onCloseMobile,
}: SidebarProps) {
  const pathname = usePathname();

  function renderNavItem(item: NavItem): ReactNode {
    const active = isActive(pathname, item);
    const Icon = item.icon;

    const link = (
      <Link
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-emerald-400/60",
          active
            ? "bg-emerald-400/10 text-emerald-300 before:absolute before:-left-3 before:h-5 before:w-0.5 before:rounded-full before:bg-emerald-400"
            : "text-slate-400 hover:bg-white/5 hover:text-slate-100",
          collapsed && "lg:justify-center lg:px-0",
        )}
      >
        <Icon className="size-[18px] shrink-0" aria-hidden="true" />
        <span className={cn("truncate", collapsed && "lg:sr-only")}>
          {item.label}
        </span>
      </Link>
    );

    if (!collapsed) return <li key={item.href}>{link}</li>;

    return (
      <li key={item.href}>
        <Tooltip>
          <TooltipTrigger asChild>{link}</TooltipTrigger>
          <TooltipContent side="right" className="hidden lg:block">
            {item.label}
          </TooltipContent>
        </Tooltip>
      </li>
    );
  }

  return (
    <TooltipProvider delayDuration={100}>
      <aside
        id="dashboard-sidebar"
        aria-label="Primary"
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-white/5 bg-slate-950 transition-[transform,width] duration-300 ease-out motion-reduce:transition-none lg:static lg:z-auto lg:translate-x-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
          collapsed ? "lg:w-[76px]" : "lg:w-64",
        )}
      >
        <div
          className={cn(
            "flex h-16 shrink-0 items-center justify-between border-b border-white/5 px-5",
            collapsed && "lg:justify-center lg:px-0",
          )}
        >
          <TravexLogo markOnly={false} className={cn(collapsed && "lg:hidden")} />
          {collapsed ? (
            <TravexLogo markOnly className="hidden lg:inline-flex" />
          ) : null}
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="flex size-9 items-center justify-center rounded-md text-slate-400 outline-none hover:bg-white/5 hover:text-white focus-visible:ring-2 focus-visible:ring-emerald-400/60 lg:hidden"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3" aria-label="Main navigation">
          <ul className="space-y-1">{NAV_ITEMS.map(renderNavItem)}</ul>
        </nav>

        <div className="shrink-0 space-y-3 border-t border-white/5 p-3">
          <div
            className={cn(
              "flex items-center gap-3 rounded-lg bg-white/[0.03] p-2.5",
              collapsed && "lg:hidden",
            )}
          >
            <span
              aria-hidden="true"
              className="flex size-9 shrink-0 items-center justify-center rounded-md bg-emerald-400/10 text-sm font-semibold text-emerald-300"
            >
              {tenant.name.charAt(0).toUpperCase()}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-slate-100">
                {tenant.name}
              </span>
              <span className="block truncate text-xs text-slate-500">
                {PLAN_LABELS[tenant.plan]} plan
              </span>
            </span>
          </div>

          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-expanded={!collapsed}
            aria-controls="dashboard-sidebar"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={cn(
              "hidden h-10 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-slate-400 outline-none transition-colors hover:bg-white/5 hover:text-slate-100 focus-visible:ring-2 focus-visible:ring-emerald-400/60 lg:flex",
              collapsed && "lg:justify-center lg:px-0",
            )}
          >
            {collapsed ? (
              <PanelLeftOpen className="size-[18px]" aria-hidden="true" />
            ) : (
              <>
                <PanelLeftClose className="size-[18px]" aria-hidden="true" />
                <span>Collapse</span>
              </>
            )}
          </button>
        </div>
      </aside>
    </TooltipProvider>
  );
}
__TRAVEX_FILE_EOF__
mkdir -p "components/ui"
cat > "components/ui/button.tsx" <<'__TRAVEX_FILE_EOF__'
import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow hover:bg-primary/90",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        outline:
          "border border-input bg-transparent hover:bg-accent hover:text-accent-foreground",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 px-3",
        lg: "h-11 px-8",
        icon: "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

interface ButtonProps
  extends React.ComponentProps<"button">,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Button, buttonVariants };
export type { ButtonProps };
__TRAVEX_FILE_EOF__
mkdir -p "components/ui"
cat > "components/ui/command.tsx" <<'__TRAVEX_FILE_EOF__'
"use client";

import * as React from "react";
import { Command as CommandPrimitive } from "cmdk";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

function Command({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      className={cn(
        "flex h-full w-full flex-col overflow-hidden rounded-md bg-popover text-popover-foreground",
        className,
      )}
      {...props}
    />
  );
}

function CommandInput({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Input>) {
  return (
    <div className="flex items-center border-b px-3">
      <Search className="mr-2 size-4 shrink-0 opacity-50" aria-hidden />
      <CommandPrimitive.Input
        className={cn(
          "flex h-11 w-full rounded-md bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        {...props}
      />
    </div>
  );
}

function CommandList({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.List>) {
  return (
    <CommandPrimitive.List
      className={cn(
        "max-h-64 overflow-y-auto overflow-x-hidden overscroll-contain",
        className,
      )}
      {...props}
    />
  );
}

function CommandEmpty(
  props: React.ComponentProps<typeof CommandPrimitive.Empty>,
) {
  return (
    <CommandPrimitive.Empty
      className="py-6 text-center text-sm text-muted-foreground"
      {...props}
    />
  );
}

function CommandGroup({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      className={cn(
        "overflow-hidden p-1 text-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

function CommandItem({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      className={cn(
        "relative flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-2 text-sm outline-none data-[disabled=true]:pointer-events-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground data-[disabled=true]:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export {
  Command,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
};
__TRAVEX_FILE_EOF__
mkdir -p "components/ui"
cat > "components/ui/input.tsx" <<'__TRAVEX_FILE_EOF__'
import * as React from "react";
import { cn } from "@/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      className={cn(
        "flex h-10 w-full rounded-md border border-input bg-background/40 px-3 py-2 text-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
__TRAVEX_FILE_EOF__
mkdir -p "components/ui"
cat > "components/ui/label.tsx" <<'__TRAVEX_FILE_EOF__'
import * as React from "react";
import { cn } from "@/lib/utils";

function Label({ className, ...props }: React.ComponentProps<"label">) {
  return (
    <label
      className={cn("text-sm font-medium leading-none", className)}
      {...props}
    />
  );
}

export { Label };
__TRAVEX_FILE_EOF__
mkdir -p "components/ui"
cat > "components/ui/popover.tsx" <<'__TRAVEX_FILE_EOF__'
"use client";

import * as React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { cn } from "@/lib/utils";

const Popover = PopoverPrimitive.Root;
const PopoverTrigger = PopoverPrimitive.Trigger;

function PopoverContent({
  className,
  align = "center",
  sideOffset = 6,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        className={cn(
          "z-50 w-72 rounded-md border bg-popover p-4 text-popover-foreground shadow-xl shadow-black/40 outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2",
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}

export { Popover, PopoverTrigger, PopoverContent };
__TRAVEX_FILE_EOF__
mkdir -p "components/ui"
cat > "components/ui/tabs.tsx" <<'__TRAVEX_FILE_EOF__'
"use client";

import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cn } from "@/lib/utils";

const Tabs = TabsPrimitive.Root;

function TabsList({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={cn(
        "inline-flex h-10 w-full items-center rounded-lg bg-muted/60 p-1 text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

function TabsTrigger({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "inline-flex h-8 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow [&_svg]:size-4",
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      className={cn(
        "focus-visible:outline-none data-[state=active]:animate-in data-[state=active]:fade-in-0",
        className,
      )}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
__TRAVEX_FILE_EOF__
mkdir -p "components/ui"
cat > "components/ui/tooltip.tsx" <<'__TRAVEX_FILE_EOF__'
"use client";

import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";

const TooltipProvider = TooltipPrimitive.Provider;
const Tooltip = TooltipPrimitive.Root;
const TooltipTrigger = TooltipPrimitive.Trigger;

function TooltipContent({
  className,
  sideOffset = 8,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        sideOffset={sideOffset}
        className={cn(
          "z-50 overflow-hidden rounded-md border border-white/10 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 shadow-lg animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95",
          className,
        )}
        {...props}
      />
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider };
__TRAVEX_FILE_EOF__
mkdir -p "lib"
cat > "lib/countries.ts" <<'__TRAVEX_FILE_EOF__'
import {
  getCountries,
  getCountryCallingCode,
  type CountryCode,
} from "libphonenumber-js/mobile";

export interface CountryOption {
  /** ISO 3166-1 alpha-2 code, e.g. "CM". */
  code: CountryCode;
  /** Localised country name, e.g. "Cameroon". */
  name: string;
  /** International dial code including the plus sign, e.g. "+237". */
  dialCode: string;
  /** Flag emoji derived from the ISO code, e.g. "🇨🇲". */
  flag: string;
}

/** Travex launches in Central Africa, so Cameroon is the default region. */
export const DEFAULT_COUNTRY: CountryCode = "CM";

/** Countries pinned to the top of the dropdown under "Suggested". */
export const PINNED_COUNTRIES: readonly CountryCode[] = ["CM"];

/** Convert an ISO alpha-2 code into its regional-indicator flag emoji. */
export function flagEmoji(code: string): string {
  const REGIONAL_INDICATOR_A = 0x1f1e6;
  const points = Array.from(code.toUpperCase(), (char) =>
    REGIONAL_INDICATOR_A + char.charCodeAt(0) - "A".charCodeAt(0),
  );
  return String.fromCodePoint(...points);
}

let cachedOptions: CountryOption[] | null = null;

/**
 * Every country supported by libphonenumber-js, sorted by name.
 * Built from the library's metadata so dial codes never drift from the
 * validator used on the server.
 */
export function getCountryOptions(locale: string = "en"): CountryOption[] {
  if (cachedOptions) return cachedOptions;

  const regionNames = new Intl.DisplayNames([locale], { type: "region" });

  cachedOptions = getCountries()
    .map<CountryOption>((code) => ({
      code,
      name: regionNames.of(code) ?? code,
      dialCode: `+${getCountryCallingCode(code)}`,
      flag: flagEmoji(code),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));

  return cachedOptions;
}
__TRAVEX_FILE_EOF__
mkdir -p "lib"
cat > "lib/fleet.ts" <<'__TRAVEX_FILE_EOF__'
export interface FleetSummary {
  totalLivestock: number;
  /** Animals added to the herd in the last 7 days. */
  newThisWeek: number;
  sensorsOnline: number;
  sensorsTotal: number;
  lowBatteryUnits: number;
  /** Battery percentage under which a unit counts as "low". */
  lowBatteryThresholdPct: number;
  geofenceBreaches: number;
  breachWindowHours: number;
}

/**
 * Aggregated herd metrics for one tenant.
 *
 * Phase 1 returns a fixture. Phase 2 reads from the telemetry store and MUST
 * filter by `tenantId` so one tenant can never see another tenant's herd.
 */
export async function getFleetSummary(
  tenantId: string,
): Promise<FleetSummary> {
  void tenantId;

  return {
    totalLivestock: 1248,
    newThisWeek: 12,
    sensorsOnline: 1215,
    sensorsTotal: 1248,
    lowBatteryUnits: 23,
    lowBatteryThresholdPct: 20,
    geofenceBreaches: 4,
    breachWindowHours: 24,
  };
}
__TRAVEX_FILE_EOF__
mkdir -p "lib"
cat > "lib/session.ts" <<'__TRAVEX_FILE_EOF__'
export type TenantRole = "owner" | "admin" | "manager" | "viewer";
export type TenantPlan = "starter" | "professional" | "enterprise";

export interface TenantSession {
  user: {
    id: string;
    name: string;
    email: string;
    role: TenantRole;
    initials: string;
  };
  tenant: {
    id: string;
    slug: string;
    name: string;
    plan: TenantPlan;
  };
  /** Unread alerts for this user, scoped to the tenant. */
  unreadAlerts: number;
}

export const ROLE_LABELS: Record<TenantRole, string> = {
  owner: "Owner",
  admin: "Admin",
  manager: "Manager",
  viewer: "Viewer",
};

export const PLAN_LABELS: Record<TenantPlan, string> = {
  starter: "Starter",
  professional: "Professional",
  enterprise: "Enterprise",
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/**
 * Resolves the authenticated user and the tenant they are acting in.
 *
 * Phase 1 returns a fixture. Phase 2 replaces the body with a lookup of the
 * session cookie; every data-access function must then receive
 * `session.tenant.id` so queries are always tenant-scoped.
 */
export async function getTenantSession(): Promise<TenantSession> {
  const name = "Amina Tchoua";

  return {
    user: {
      id: "usr_01HXAMPLE",
      name,
      email: "amina@bamendaranch.example",
      role: "owner",
      initials: getInitials(name),
    },
    tenant: {
      id: "ten_01HXAMPLE",
      slug: "bamenda-ranch-co",
      name: "Bamenda Ranch Co.",
      plan: "professional",
    },
    unreadAlerts: 4,
  };
}
__TRAVEX_FILE_EOF__
mkdir -p "lib"
cat > "lib/utils.ts" <<'__TRAVEX_FILE_EOF__'
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Merge conditional class names and resolve Tailwind conflicts. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
__TRAVEX_FILE_EOF__
mkdir -p "lib/validation"
cat > "lib/validation/register.ts" <<'__TRAVEX_FILE_EOF__'
import {
  getCountries,
  isValidPhoneNumber,
  type CountryCode,
} from "libphonenumber-js/mobile";

export type RegistrationMethod = "email" | "phone";

export interface RegisterInput {
  method: RegistrationMethod;
  fullName: string;
  /** Tenant display name (farm, ranch, cooperative or company). */
  organisation: string;
  email: string;
  phoneCountry: CountryCode;
  /** National part of the phone number as typed by the user. */
  phoneNational: string;
  password: string;
  acceptTerms: boolean;
}

export type RegisterField =
  | "fullName"
  | "organisation"
  | "email"
  | "phone"
  | "password"
  | "acceptTerms";

export type RegisterFieldErrors = Partial<Record<RegisterField, string>>;

export type RegisterResult =
  | { ok: true; tenantSlug: string; redirectTo: string }
  | { ok: false; errors: RegisterFieldErrors; formError?: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const KNOWN_COUNTRIES: ReadonlySet<string> = new Set<string>(getCountries());

/** URL-safe tenant identifier derived from the organisation name. */
export function slugifyTenant(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

/**
 * Runtime shape check for untrusted input (server actions are public HTTP
 * endpoints, so compile-time types alone are not enough).
 */
export function parseRegisterInput(raw: unknown): RegisterInput | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as Record<string, unknown>;

  const { method, fullName, organisation, email } = value;
  const { phoneCountry, phoneNational, password, acceptTerms } = value;

  if (method !== "email" && method !== "phone") return null;
  if (
    typeof fullName !== "string" ||
    typeof organisation !== "string" ||
    typeof email !== "string" ||
    typeof phoneNational !== "string" ||
    typeof password !== "string" ||
    typeof acceptTerms !== "boolean"
  ) {
    return null;
  }
  if (typeof phoneCountry !== "string" || !KNOWN_COUNTRIES.has(phoneCountry)) {
    return null;
  }

  return {
    method,
    fullName,
    organisation,
    email,
    phoneCountry: phoneCountry as CountryCode,
    phoneNational,
    password,
    acceptTerms,
  };
}

/**
 * Pure validation shared by the client form (instant feedback) and the
 * server action (the source of truth).
 */
export function validateRegistration(
  input: RegisterInput,
): RegisterFieldErrors {
  const errors: RegisterFieldErrors = {};

  const fullName = input.fullName.trim();
  if (fullName.length < 2) {
    errors.fullName = "Enter your full name.";
  } else if (fullName.length > 80) {
    errors.fullName = "Name must be 80 characters or fewer.";
  }

  const organisation = input.organisation.trim();
  if (organisation.length < 2) {
    errors.organisation = "Enter your organisation or farm name.";
  } else if (organisation.length > 80) {
    errors.organisation = "Name must be 80 characters or fewer.";
  } else if (slugifyTenant(organisation).length < 2) {
    errors.organisation = "Use letters or numbers in the organisation name.";
  }

  if (input.method === "email") {
    const email = input.email.trim();
    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      errors.email = "Enter a valid email address.";
    }
  } else if (!isValidPhoneNumber(input.phoneNational, input.phoneCountry)) {
    errors.phone = "Enter a valid mobile number for the selected country.";
  }

  if (input.password.length < 8) {
    errors.password = "Use at least 8 characters.";
  } else if (input.password.length > 128) {
    errors.password = "Password must be 128 characters or fewer.";
  } else if (!/[A-Za-z]/.test(input.password) || !/\d/.test(input.password)) {
    errors.password = "Include at least one letter and one number.";
  }

  if (!input.acceptTerms) {
    errors.acceptTerms = "Accept the terms to create your workspace.";
  }

  return errors;
}
__TRAVEX_FILE_EOF__
cat > "next.config.ts" <<'__TRAVEX_FILE_EOF__'
import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Pin the project root so a stray package-lock.json in a parent folder
  // (for example C:\\Users\\you\\package-lock.json) cannot confuse Turbopack.
  turbopack: { root: path.resolve(process.cwd()) },
};

export default nextConfig;
__TRAVEX_FILE_EOF__
cat > "postcss.config.mjs" <<'__TRAVEX_FILE_EOF__'
const config = {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};

export default config;
__TRAVEX_FILE_EOF__
cat > "tailwind.config.ts" <<'__TRAVEX_FILE_EOF__'
import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";
import { fontFamily } from "tailwindcss/defaultTheme";

const config: Config = {
  darkMode: ["class"],
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-geist-sans)", ...fontFamily.sans],
        mono: ["var(--font-geist-mono)", ...fontFamily.mono],
      },
      colors: {
        border: "hsl(var(--border) / <alpha-value>)",
        input: "hsl(var(--input) / <alpha-value>)",
        ring: "hsl(var(--ring) / <alpha-value>)",
        background: "hsl(var(--background) / <alpha-value>)",
        foreground: "hsl(var(--foreground) / <alpha-value>)",
        primary: {
          DEFAULT: "hsl(var(--primary) / <alpha-value>)",
          foreground: "hsl(var(--primary-foreground) / <alpha-value>)",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary) / <alpha-value>)",
          foreground: "hsl(var(--secondary-foreground) / <alpha-value>)",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive) / <alpha-value>)",
          foreground: "hsl(var(--destructive-foreground) / <alpha-value>)",
        },
        muted: {
          DEFAULT: "hsl(var(--muted) / <alpha-value>)",
          foreground: "hsl(var(--muted-foreground) / <alpha-value>)",
        },
        accent: {
          DEFAULT: "hsl(var(--accent) / <alpha-value>)",
          foreground: "hsl(var(--accent-foreground) / <alpha-value>)",
        },
        popover: {
          DEFAULT: "hsl(var(--popover) / <alpha-value>)",
          foreground: "hsl(var(--popover-foreground) / <alpha-value>)",
        },
        card: {
          DEFAULT: "hsl(var(--card) / <alpha-value>)",
          foreground: "hsl(var(--card-foreground) / <alpha-value>)",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
    },
  },
  plugins: [animate],
};

export default config;
__TRAVEX_FILE_EOF__

echo "==> 4/5  Cleaning build cache"
rm -rf .next

if [ -f prisma/schema.prisma ]; then
  echo "==> Generating Prisma Client (your prisma/schema.prisma was found)"
  npx prisma generate
fi

echo "==> 5/5  Verifying: imports, types, production build"
bash check-imports.sh
npx tsc --noEmit
npm run build

echo
echo "DONE. Start the app with:  npm run dev   then open http://localhost:3000"}

interface PhoneInputProps {
  type CountryOption,
} from "@/lib/countries";
  /** National number exactly as typed (digits and light formatting only). */
import { cn } from "@/lib/utils";

  country: CountryCode;

