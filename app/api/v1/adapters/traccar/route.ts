import { handleAdapterRequest } from "@/lib/devices/adapters/handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** traccar bridge endpoint. See docs/DEVICE-INTEGRATION.md. */
export function POST(request: Request): Promise<Response> {
  return handleAdapterRequest("TRACCAR", request);
}

/** Traccar's default URL-style forwarding sends GET with query parameters. */
export function GET(request: Request): Promise<Response> {
  return handleAdapterRequest("TRACCAR", request);
}
