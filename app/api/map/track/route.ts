import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getOptionalSession } from "@/lib/session";
import { assertUuid, SpatialInputError } from "@/lib/spatial/geo";
import { getTrack } from "@/lib/spatial/locations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/** Movement trail of one animal on the signed-in farm, oldest point first. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });

  const animalId = request.nextUrl.searchParams.get("animalId") ?? "";
  const hoursParam = Number(request.nextUrl.searchParams.get("hours") ?? "24");
  const hours = Number.isFinite(hoursParam) ? Math.min(Math.max(hoursParam, 1), 24 * 14) : 24;

  try {
    assertUuid(animalId, "animalId");
    const to = new Date();
    const from = new Date(to.getTime() - hours * 3_600_000);
    // farmId comes from the session: another farm's animal id simply returns no points.
    const points = await getTrack(db, session.tenant.id, animalId, { from, to, limit: 2000 });
    return NextResponse.json(
      { points: points.reverse().map((p) => ({ lng: p.lng, lat: p.lat, t: p.recordedAt })) },
      { headers: NO_STORE },
    );
  } catch (error) {
    if (error instanceof SpatialInputError) {
      return NextResponse.json({ error: "bad_request", message: error.message }, { status: 400, headers: NO_STORE });
    }
    console.error("track failed", error);
    return NextResponse.json({ error: "server_error" }, { status: 500, headers: NO_STORE });
  }
}
