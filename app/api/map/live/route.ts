import { NextResponse } from "next/server";
import { getSnapshotForRequest } from "@/lib/map/request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Live snapshot for the signed-in farm. The farm comes from the session cookie, never the URL. */
export async function GET(): Promise<NextResponse> {
  const snapshot = await getSnapshotForRequest();
  if (!snapshot) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json(snapshot, { headers: { "Cache-Control": "no-store" } });
}
