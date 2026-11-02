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
