import { getOptionalSession } from "@/lib/session";
import { proxyQgis, readQgisConfig } from "@/lib/qgis/proxy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/qgis?SERVICE=WMS&REQUEST=GetMap&LAYERS=geofences,animals&...
 * The farm is taken from the session cookie; nothing in the URL can select another farm's project.
 */
export async function GET(request: Request): Promise<Response> {
  const session = await getOptionalSession();
  if (!session) {
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
    });
  }
  return proxyQgis({
    config: readQgisConfig(),
    farmId: session.tenant.id,
    userId: session.user.id,
    search: new URL(request.url).search,
  });
}
