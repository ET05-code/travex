import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, hashToken } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getInitials, type TenantPlan, type TenantRole, type TenantSession } from "@/lib/tenant";
import { getFarmKpis } from "@/lib/spatial/locations";

/**
 * The signed-in user and the farm they act in, or null. `cache` makes the
 * layout and the page share one lookup per request.
 *
 * Every data-access function must receive `session.tenant.id` from here, never
 * an id taken from the URL or request body, so queries stay tenant-scoped.
 */
export const getOptionalSession = cache(async (): Promise<TenantSession | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const row = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { include: { farm: true } } },
  });
  if (!row || row.expiresAt <= new Date()) return null;

  const { user } = row;
  const kpis = await getFarmKpis(db, user.farmId);

  return {
    user: {
      id: user.id,
      name: user.fullName,
      email: user.email ?? user.phone ?? "",
      role: user.role.toLowerCase() as TenantRole,
      initials: getInitials(user.fullName),
    },
    tenant: {
      id: user.farm.id,
      slug: user.farm.slug,
      name: user.farm.name,
      plan: user.farm.plan.toLowerCase() as TenantPlan,
    },
    unreadAlerts: kpis.geofenceBreaches,
  };
});

/** For pages that require sign-in: redirects to /login otherwise. */
export async function getTenantSession(): Promise<TenantSession> {
  const session = await getOptionalSession();
  if (!session) redirect("/login");
  return session;
}
