"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Map as MapIcon,
  PanelLeftClose,
  PanelLeftOpen,
  PawPrint,
  Radio,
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
import { PLAN_LABELS, type TenantSession } from "@/lib/tenant";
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
  { href: "/dashboard/devices", label: "Devices", icon: Radio },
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
