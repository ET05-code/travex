import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { authenticateDevice } from "@/lib/devices/registry";
import { ingestFixes } from "@/lib/devices/ingest";
import { readDeviceKey } from "@/lib/devices/keys";
import { MAX_FIXES_PER_REQUEST, PayloadError, parseIngestBody } from "@/lib/devices/payload";
import { takeDeviceToken } from "@/lib/devices/throttle";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 512 * 1024;
const NO_STORE = { "Cache-Control": "no-store" } as const;

function unauthorized(): NextResponse {
  return NextResponse.json(
    { ok: false, error: "invalid_key", message: "Missing or invalid device key." },
    { status: 401, headers: { ...NO_STORE, "WWW-Authenticate": 'Bearer realm="travex-device"' } },
  );
}

/** Connectivity check: a tracker can confirm its key works and read the server clock. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const key = readDeviceKey(request.headers);
  const device = key ? await authenticateDevice(db, key) : null;
  if (!device) return unauthorized();
  return NextResponse.json(
    {
      ok: true,
      device: { macAddress: device.macAddress },
      serverTime: new Date().toISOString(),
      limits: { maxFixesPerRequest: MAX_FIXES_PER_REQUEST },
    },
    { headers: NO_STORE },
  );
}

/** Receives one or many GPS fixes from a tracker. See docs/DEVICE-INTEGRATION.md. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const key = readDeviceKey(request.headers);
  const device = key ? await authenticateDevice(db, key) : null;
  if (!device) return unauthorized();

  const wait = await takeDeviceToken(device.sensorId);
  if (wait > 0) {
    return NextResponse.json(
      { ok: false, error: "rate_limited", message: "Too many requests. Batch fixes into one request." },
      { status: 429, headers: { ...NO_STORE, "Retry-After": String(wait) } },
    );
  }

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false, error: "too_large" }, { status: 413, headers: NO_STORE });
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false, error: "too_large" }, { status: 413, headers: NO_STORE });
  }

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json(
      { ok: false, error: "bad_request", message: "Body is not valid JSON." },
      { status: 400, headers: NO_STORE },
    );
  }

  try {
    const parsed = parseIngestBody(body);
    const summary = await ingestFixes(db, device, parsed);
    const nothingAccepted = parsed.fixes.length === 0;
    return NextResponse.json(
      { ok: !nothingAccepted, ...summary, serverTime: new Date().toISOString() },
      { status: nothingAccepted ? 422 : 200, headers: NO_STORE },
    );
  } catch (error) {
    if (error instanceof PayloadError) {
      return NextResponse.json(
        { ok: false, error: "bad_request", message: error.message },
        { status: 400, headers: NO_STORE },
      );
    }
    console.error("ingest failed", error);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500, headers: NO_STORE });
  }
}
