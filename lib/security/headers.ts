/**
 * Browser security headers, built from pure functions so they can be tested without a server.
 *
 * The Content-Security-Policy is the main defence against cross-site scripting: even if attacker-supplied text
 * ever reached the page as markup, the browser would refuse to run it unless it carries this request's nonce.
 * `'strict-dynamic'` lets the scripts Next.js itself loads (which carry the nonce) load their own chunks.
 *
 * Deliberate trade-offs, so nobody has to rediscover them:
 *  - `style-src 'unsafe-inline'`: Tailwind/Next and MapLibre set inline styles. Style injection is a much weaker
 *    attack than script injection, and nonces cannot cover styles set from JavaScript.
 *  - `img-src https:`: map tiles and satellite imagery come from whichever provider you configure.
 *  - `connect-src` lists only the origins your map settings actually use (plus this site).
 */

export interface CspOptions {
  nonce: string;
  /** Next's dev server needs eval for hot reload. Never true in production. */
  isDev: boolean;
  /** Extra origins the map talks to (tile servers, style, fonts), derived from the map settings. */
  mapOrigins: readonly string[];
}

/** Origins (scheme + host) of the URLs in the map settings; anything unparsable or non-http(s) is dropped. */
export function originsOf(urls: ReadonlyArray<string | null | undefined>): string[] {
  const out = new Set<string>();
  for (const raw of urls) {
    if (!raw) continue;
    try {
      // Tile templates contain {z}/{x}/{y} and {a-c}-style subdomains; only the origin matters.
      const url = new URL(raw.replace(/\{[^}]*\}/g, "x"));
      if (url.protocol === "https:" || url.protocol === "http:") out.add(url.origin);
    } catch {
      // not a URL: ignore
    }
  }
  return [...out].sort();
}

export function buildCsp({ nonce, isDev, mapOrigins }: CspOptions): string {
  if (!/^[A-Za-z0-9+/=_-]{16,}$/.test(nonce)) throw new Error("CSP nonce must be at least 16 URL-safe characters");
  const directives: Array<[string, string[]]> = [
    ["default-src", ["'self'"]],
    ["script-src", ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(isDev ? ["'unsafe-eval'"] : [])]],
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "data:", "blob:", "https:"]],
    ["font-src", ["'self'", "data:"]],
    ["connect-src", ["'self'", ...mapOrigins, ...(isDev ? ["ws:", "wss:"] : [])]],
    ["worker-src", ["'self'", "blob:"]],
    ["child-src", ["'self'", "blob:"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
    ["frame-ancestors", ["'none'"]],
    ...(isDev ? [] : ([["upgrade-insecure-requests", []]] as Array<[string, string[]]>)),
  ];
  return directives.map(([name, values]) => (values.length ? `${name} ${values.join(" ")}` : name)).join("; ");
}

/** Headers that do not depend on the request. */
export function staticSecurityHeaders(isProd: boolean): Record<string, string> {
  return {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY", // for browsers that predate frame-ancestors
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    // Only meaningful (and only safe to promise) over HTTPS.
    ...(isProd ? { "Strict-Transport-Security": "max-age=63072000; includeSubDomains" } : {}),
  };
}
