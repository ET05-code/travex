import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { buildCsp, originsOf, staticSecurityHeaders } from "../lib/security/headers";

const NONCE = "dGVzdC1ub25jZS12YWx1ZS0xMjM0NTY=";
const directive = (csp: string, name: string): string[] =>
  (csp.split("; ").find((d) => d.startsWith(`${name} `) || d === name)?.split(" ").slice(1)) ?? [];

describe("Content-Security-Policy", () => {
  const prod = buildCsp({ nonce: NONCE, isDev: false, mapOrigins: ["https://tile.openstreetmap.org"] });

  it("runs only this request's scripts, never inline or eval, in production", () => {
    const scripts = directive(prod, "script-src");
    assert.ok(scripts.includes(`'nonce-${NONCE}'`));
    assert.ok(scripts.includes("'strict-dynamic'"));
    assert.equal(scripts.includes("'unsafe-inline'"), false);
    assert.equal(scripts.includes("'unsafe-eval'"), false);
    assert.equal(scripts.includes("https:"), false, "no blanket https: script source");
  });

  it("allows eval only in development", () => {
    assert.ok(directive(buildCsp({ nonce: NONCE, isDev: true, mapOrigins: [] }), "script-src").includes("'unsafe-eval'"));
    assert.equal(prod.includes("unsafe-eval"), false);
  });

  it("blocks plugins, framing, base-tag and form-target tricks", () => {
    assert.deepEqual(directive(prod, "object-src"), ["'none'"]);
    assert.deepEqual(directive(prod, "frame-ancestors"), ["'none'"]);
    assert.deepEqual(directive(prod, "base-uri"), ["'self'"]);
    assert.deepEqual(directive(prod, "form-action"), ["'self'"]);
    assert.ok(prod.split("; ").includes("upgrade-insecure-requests"));
  });

  it("lets the map load tiles and run its worker, and nothing else reach out", () => {
    assert.deepEqual(directive(prod, "connect-src"), ["'self'", "https://tile.openstreetmap.org"]);
    assert.ok(directive(prod, "worker-src").includes("blob:"));
    assert.ok(directive(prod, "img-src").includes("https:"));
  });

  it("only permits websockets in development (hot reload)", () => {
    assert.equal(directive(prod, "connect-src").includes("ws:"), false);
    assert.ok(directive(buildCsp({ nonce: NONCE, isDev: true, mapOrigins: [] }), "connect-src").includes("ws:"));
  });

  it("refuses a weak nonce rather than emitting a guessable policy", () => {
    assert.throws(() => buildCsp({ nonce: "abc", isDev: false, mapOrigins: [] }));
    assert.throws(() => buildCsp({ nonce: "has space and ;semicolon;", isDev: false, mapOrigins: [] }));
  });

  it("different nonces give different policies", () => {
    assert.notEqual(prod, buildCsp({ nonce: NONCE.replace("d", "e"), isDev: false, mapOrigins: ["https://tile.openstreetmap.org"] }));
  });
});

describe("map origins", () => {
  it("extracts origins from tile templates, ignores junk and non-http schemes", () => {
    assert.deepEqual(
      originsOf(["https://tiles.example.com/{z}/{x}/{y}.png", "https://a.tile.example.com/{z}/{x}/{y}.png?key=1", "javascript:alert(1)", "not a url", "", null, undefined, "http://localhost:8080/style.json", "https://tiles.example.com/other"]),
      ["http://localhost:8080", "https://a.tile.example.com", "https://tiles.example.com"],
    );
  });
});

describe("other security headers", () => {
  it("always sends the basics", () => {
    const h = staticSecurityHeaders(false);
    assert.equal(h["X-Content-Type-Options"], "nosniff");
    assert.equal(h["X-Frame-Options"], "DENY");
    assert.match(h["Permissions-Policy"]!, /geolocation=\(\)/);
    assert.equal(h["Cross-Origin-Opener-Policy"], "same-origin");
  });
  it("promises HSTS only in production", () => {
    assert.equal("Strict-Transport-Security" in staticSecurityHeaders(false), false);
    assert.match(staticSecurityHeaders(true)["Strict-Transport-Security"]!, /max-age=63072000/);
  });
});
