import { takeToken, type BucketSpec } from "@/lib/ratelimit";
import { buildUpstreamUrl, type QgisProxyConfig } from "@/lib/qgis/request";

export { PUBLISHED_LAYERS, buildUpstreamUrl, readQgisConfig, type BuildResult, type QgisProxyConfig } from "@/lib/qgis/request";

/** See request.ts for what is allowed through; this file does the fetching, limiting and response hygiene. */
export const QGIS_LIMIT: BucketSpec = { capacity: 120, refillPerSecond: 20 };
export const QGIS_MAX_RESPONSE_BYTES = 25 * 1024 * 1024;
export const QGIS_TIMEOUT_MS = 15_000;

const PASS_THROUGH_TYPES = [/^image\/(png|jpeg)(;|$)/i, /^application\/(json|pdf|xml|vnd\.ogc\.[a-z.+_]+)(;|$)/i, /^text\/(xml|plain)(;|$)/i];

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  // Even if a response were rendered as a page, it could run nothing and reach nothing.
  "Content-Security-Policy": "default-src 'none'; sandbox",
} as const;

function reply(status: number, body: BodyInit | null, extra: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { ...PRIVATE_HEADERS, ...extra } });
}

function problem(status: number, message: string, extra: Record<string, string> = {}): Response {
  return reply(status, JSON.stringify({ error: message }), { "Content-Type": "application/json", ...extra });
}

async function readLimited(res: Response, limit: number): Promise<Uint8Array | null> {
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > limit) return null;
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export interface ProxyInput {
  config: QgisProxyConfig | null;
  farmId: string;
  userId: string;
  search: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/** The whole proxy decision, independent of Next.js so it can be tested directly. */
export async function proxyQgis(input: ProxyInput): Promise<Response> {
  const built = buildUpstreamUrl(input.config, input.farmId, input.search);
  if (!built.ok) return problem(built.status, built.message);

  const taken = await takeToken(`qgis:${input.userId}`, QGIS_LIMIT);
  if (!taken.allowed) return problem(429, "Too many map requests.", { "Retry-After": String(taken.retryAfterSeconds) });

  const doFetch = input.fetchImpl ?? fetch;
  let upstream: Response;
  try {
    upstream = await doFetch(built.url, {
      method: "GET",
      headers: { Accept: "*/*" }, // nothing of the browser's (cookies, auth) is forwarded
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(input.timeoutMs ?? QGIS_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return problem(timedOut ? 504 : 502, timedOut ? "The map server took too long." : "The map server is unavailable.");
  }

  const contentType = upstream.headers.get("content-type") ?? "";
  const body = await readLimited(upstream, QGIS_MAX_RESPONSE_BYTES).catch(() => null);
  if (body === null) return problem(502, "The map server's answer was too large.");

  // QGIS reports bad requests as XML with a 4xx/5xx; pass the status on but never a type we don't recognise.
  const status = upstream.ok ? 200 : upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502;
  const safeType = PASS_THROUGH_TYPES.some((re) => re.test(contentType)) ? contentType : "application/octet-stream";
  return reply(status, body as unknown as BodyInit, { "Content-Type": safeType });
}
