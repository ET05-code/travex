import type { Metadata } from "next";
import { LiveMap } from "@/components/map/live-map";
import { getLiveSnapshot } from "@/lib/map/snapshot";
import { getTenantSession } from "@/lib/session";
import { canWrite } from "@/lib/tenant";

export const metadata: Metadata = {
  title: "Command Map",
};

export default async function CommandCenterPage() {
  const session = await getTenantSession();
  const initial = await getLiveSnapshot(session.tenant.id);
  const writable = canWrite(session.user.role);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <LiveMap initial={initial} canEdit={writable} canLoadSample={process.env.NODE_ENV !== "production" && writable} />
    </div>
  );
}
