import type { GatewayKind } from "@prisma/client";
import { db } from "@/lib/db";
import { parseChirpstackEvent } from "@/lib/devices/adapters/chirpstack";
import { parseTraccarJson, parseTraccarQuery } from "@/lib/devices/adapters/traccar";
import { AdapterError, type AdapterParse } from "@/lib/devices/adapters/types";
import { authenticateGateway } from "@/lib/devices/gateways";
import { ingestFixes } from "@/lib/devices/ingest";
import { readGatewayKey } from "@/lib/devices/keys";
import { PayloadError, parseIngestBody } from "@/lib/devices/payload";
import { findDeviceByHardwareId, recordHeartbeat } from "@/lib/devices/registry";
import { takeToken, type BucketSpec } from "@/lib/ratelimit";

/**
 * Shared request handling for bridges (Traccar, ChirpStack):
 *   key -> gateway (farm comes from the key) -> rate limit -> parse -> device in that farm -> store.
 *
 * Status codes are chosen for forwarders that RETRY on errors:
 *   401 bad key (stop), 429 slow down (retry later), 400 unreadable request (a bug in the setup),
 *   200 for everything else, including a position that was rejected or a device we do not know:
 *   retrying those can never succeed, so the reason is in the body instead.
 */
const MAX_BODY_BYTES = 1_000_000;
const NO_STORE = { "Cache-Control": "no-store" } as const;
export const GATEWAY_LIMIT: BucketSpec = { capacity: 300, refillPerSecond: 30 };

function json(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { ...NO_STORE, ...extra } });
}

/** The JSON body, or undefined when there is none (Traccar's URL type sends only a query string). */
async function readOptionalJson(request: Request): Promise<unknown> {
  if (request.method === "GET") return undefined;
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) throw new AdapterError("Request body is too large.");
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new AdapterError("Request body is too large.");
  if (text.trim() === "") return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new AdapterError("Body is not valid JSON.");
  }
}

function parseRequest(kind: GatewayKind, url: URL, body: unknown): AdapterParse {
  if (kind === "CHIRPSTACK") return parseChirpstackEvent(url.searchParams.get("event"), body);
  return body === undefined ? parseTraccarQuery(url.searchParams) : parseTraccarJson(body);
}

export async function handleAdapterRequest(kind: GatewayKind, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const key = readGatewayKey(request.headers, url);
  const gateway = key ? await authenticateGateway(db, key) : null;
  // A key of the other kind is refused the same way as an unknown key.
  if (!gateway || gateway.kind !== kind) {
    return json({ ok: false, error: "unauthorized", message: "Missing, wrong or revoked gateway key." }, 401, {
      "WWW-Authenticate": 'Bearer realm="travex-gateway"',
    });
  }

  const limit = await takeToken(`gateway:${gateway.gatewayId}`, GATEWAY_LIMIT);
  if (!limit.allowed) {
    return json({ ok: false, error: "rate_limited" }, 429, { "Retry-After": String(limit.retryAfterSeconds) });
  }

  try {
    const body = await readOptionalJson(request);
    const parsed = parseRequest(kind, url, body);

    if (parsed.kind === "ignored") return json({ ok: true, status: "ignored", reason: parsed.reason }, 200);

    const device = await findDeviceByHardwareId(db, gateway.farmId, parsed.hardwareId);
    if (!device) {
      return json({ ok: true, status: "unknown_device", message: "No device with this id is registered on this farm." }, 200);
    }

    if (parsed.kind === "heartbeat") {
      await recordHeartbeat(db, device, parsed.batteryLevel);
      return json({ ok: true, status: "heartbeat" }, 200);
    }

    let payload;
    try {
      payload = parseIngestBody(parsed.fix);
    } catch (error) {
      if (error instanceof PayloadError) return json({ ok: true, status: "rejected", reason: error.message }, 200);
      throw error;
    }
    const summary = await ingestFixes(db, device, payload);
    return json({ ok: true, status: summary.stored > 0 ? "stored" : summary.duplicates > 0 ? "duplicate" : summary.unassigned > 0 ? "unassigned" : "rejected", ...summary }, 200);
  } catch (error) {
    if (error instanceof AdapterError) return json({ ok: false, error: "bad_request", message: error.message }, 400);
    console.error("adapter request failed:", error);
    return json({ ok: false, error: "server_error" }, 500);
  }
}
