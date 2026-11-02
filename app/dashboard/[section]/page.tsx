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
