import { NextResponse, type NextRequest } from "next/server";
import { PUBLIC_MAP_ENV } from "@/lib/map/style";
import { buildCsp, originsOf, staticSecurityHeaders } from "@/lib/security/headers";

const isDev = process.env.NODE_ENV !== "production";
const mapOrigins = originsOf([
  PUBLIC_MAP_ENV.NEXT_PUBLIC_MAP_STYLE_URL,
  PUBLIC_MAP_ENV.NEXT_PUBLIC_MAP_TILES_URL,
  PUBLIC_MAP_ENV.NEXT_PUBLIC_MAP_SATELLITE_TILES_URL,
  PUBLIC_MAP_ENV.NEXT_PUBLIC_MAP_GLYPHS_URL,
  "https://tile.openstreetmap.org", // the default basemap
]);

export function middleware(request: NextRequest): NextResponse {
  // A fresh, unguessable value per request. Next.js reads it from the CSP header below and stamps it on its scripts.
  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp({ nonce, isDev, mapOrigins });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  for (const [name, value] of Object.entries(staticSecurityHeaders(!isDev))) response.headers.set(name, value);
  return response;
}

export const config = {
  // Everything except Next's static assets and the vendored map worker.
  matcher: [{ source: "/((?!_next/static|_next/image|favicon.ico|maplibre/).*)" }],
};
