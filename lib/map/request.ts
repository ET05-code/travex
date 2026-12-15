import { getOptionalSession } from "@/lib/session";
import { getLiveSnapshot } from "@/lib/map/snapshot";
import type { LiveSnapshot } from "@/lib/map/types";

/** The live snapshot for the signed-in user's farm, or null when not signed in. */
export async function getSnapshotForRequest(): Promise<LiveSnapshot | null> {
  const session = await getOptionalSession();
  if (!session) return null;
  return getLiveSnapshot(session.tenant.id);
}
