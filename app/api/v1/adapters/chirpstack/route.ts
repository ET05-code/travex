import { handleAdapterRequest } from "@/lib/devices/adapters/handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** chirpstack bridge endpoint. See docs/DEVICE-INTEGRATION.md. */
export function POST(request: Request): Promise<Response> {
  return handleAdapterRequest("CHIRPSTACK", request);
}
