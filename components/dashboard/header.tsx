"use client";

import { useEffect, useRef, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, LogOut, Menu, Search } from "lucide-react";
import { logoutAction } from "@/app/(auth)/logout/actions";
import { ROLE_LABELS, type TenantSession } from "@/lib/tenant";

interface HeaderProps {
  session: TenantSession;
  onOpenNav: () => void;
}

export function Header({ session, onOpenNav }: HeaderProps) {
  const router = useRouter();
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
    // Searches the signed-in farm's herd; the page itself is tenant-scoped.
    const query = searchRef.current?.value.trim() ?? "";
    router.push(query ? `/dashboard/livestock?q=${encodeURIComponent(query)}` : "/dashboard/livestock");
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
          name="q"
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
        <Link
          href="/dashboard/geofences"
          prefetch={false}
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
        </Link>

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

        <form action={logoutAction}>
          <button
            type="submit"
            aria-label="Sign out"
            title="Sign out"
            className="flex size-10 items-center justify-center rounded-lg text-slate-300 outline-none transition-colors hover:bg-white/5 hover:text-white focus-visible:ring-2 focus-visible:ring-emerald-400/60"
          >
            <LogOut className="size-5" aria-hidden="true" />
          </button>
        </form>
      </div>
    </header>
  );
}
