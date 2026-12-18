import { strict as assert } from "node:assert";
import { createServer, type Server } from "node:net";
import { describe, it } from "node:test";
import { TOKEN_PREFIX, hashAuthToken, looksLikeAuthToken } from "../lib/auth/tokens";
import { appUrl, mailerFromEnv, resetEmail, verifyEmailMessage } from "../lib/mail";

describe("appUrl", () => {
  it("accepts an https origin and trims a trailing slash", () => {
    assert.equal(appUrl({ APP_URL: "https://travex.example.com/" }), "https://travex.example.com");
    assert.equal(appUrl({ APP_URL: "https://example.com/app/" }), "https://example.com/app");
  });
  it("allows plain http only for localhost", () => {
    assert.equal(appUrl({ APP_URL: "http://localhost:3000" }), "http://localhost:3000");
    assert.equal(appUrl({ APP_URL: "http://travex.example.com" }), null);
  });
  it("refuses anything that could smuggle something into a link", () => {
    for (const bad of ["", "not a url", "https://user:pw@example.com", "https://example.com/?x=1", "https://example.com/#frag", "javascript:alert(1)", "ftp://example.com"]) {
      assert.equal(appUrl({ APP_URL: bad }), null, bad);
    }
    assert.equal(appUrl({}), null);
  });
});

describe("mailerFromEnv", () => {
  it("is off unless SMTP_URL, MAIL_FROM and a valid APP_URL are all set", () => {
    assert.equal(mailerFromEnv({}), null);
    assert.equal(mailerFromEnv({ SMTP_URL: "smtp://127.0.0.1:2525", MAIL_FROM: "a@b.co" }), null);
    assert.equal(mailerFromEnv({ SMTP_URL: "smtp://127.0.0.1:2525", APP_URL: "https://x.example" }), null);
    assert.notEqual(mailerFromEnv({ SMTP_URL: "smtp://127.0.0.1:2525", MAIL_FROM: "a@b.co", APP_URL: "https://x.example" }), null);
  });

  it("refuses a line break in the address or subject (header injection)", async () => {
    const mailer = mailerFromEnv({ SMTP_URL: "smtp://127.0.0.1:1", MAIL_FROM: "a@b.co", APP_URL: "https://x.example" })!;
    await assert.rejects(mailer.send({ to: "a@b.co\r\nBcc: evil@x.co", subject: "s", text: "t" }), /line break/);
    await assert.rejects(mailer.send({ to: "a@b.co", subject: "s\nBcc: evil@x.co", text: "t" }), /line break/);
  });

  it("delivers a message over real SMTP (a tiny local server stands in for the provider)", async () => {
    const received: string[] = [];
    const server: Server = createServer((socket) => {
      let data = false;
      let buffer = "";
      socket.write("220 test ESMTP\r\n");
      socket.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        if (data) {
          if (buffer.endsWith("\r\n.\r\n")) { received.push(buffer); buffer = ""; data = false; socket.write("250 queued\r\n"); }
          return;
        }
        let index: number;
        while ((index = buffer.indexOf("\r\n")) >= 0) {
          const line = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          const verb = line.slice(0, 4).toUpperCase();
          if (verb === "EHLO" || verb === "HELO") socket.write("250 test\r\n");
          else if (verb === "MAIL" || verb === "RCPT") socket.write("250 ok\r\n");
          else if (verb === "DATA") { socket.write("354 go\r\n"); data = true; break; }
          else if (verb === "QUIT") { socket.write("221 bye\r\n"); socket.end(); }
          else socket.write("250 ok\r\n");
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    try {
      const mailer = mailerFromEnv({ SMTP_URL: `smtp://127.0.0.1:${port}`, MAIL_FROM: "Travex <no-reply@x.example>", APP_URL: "https://x.example" })!;
      const message = resetEmail("https://x.example/reset-password/tvx_rst_abc");
      await mailer.send({ to: "amina@example.com", ...message });
      assert.equal(received.length, 1);
      assert.match(received[0]!, /Subject: Reset your Travex password/);
      assert.match(received[0]!, /To: amina@example\.com/);
      assert.match(received[0]!, /From: Travex <no-reply@x\.example>/);
      assert.match(received[0]!, /https:\/\/x\.example\/reset-password\/tvx_rst_abc/);
      assert.equal(/<html/i.test(received[0]!), false, "plain text only");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("messages tell the reader what to do if it was not them", () => {
    assert.match(resetEmail("L").text, /ignore this email/);
    assert.match(verifyEmailMessage("L").text, /ignore this email/);
  });
});

describe("auth token shape", () => {
  const good = (purpose: "PASSWORD_RESET" | "EMAIL_VERIFY") => `${TOKEN_PREFIX[purpose]}${"a".repeat(43)}`;
  it("recognises only the right prefix and length for each purpose", () => {
    assert.equal(looksLikeAuthToken("PASSWORD_RESET", good("PASSWORD_RESET")), true);
    assert.equal(looksLikeAuthToken("EMAIL_VERIFY", good("PASSWORD_RESET")), false);
    assert.equal(looksLikeAuthToken("PASSWORD_RESET", good("PASSWORD_RESET") + "x"), false);
    assert.equal(looksLikeAuthToken("PASSWORD_RESET", `${TOKEN_PREFIX.PASSWORD_RESET}${"a".repeat(42)}!`), false);
    assert.equal(looksLikeAuthToken("PASSWORD_RESET", ""), false);
  });
  it("hashes to 64 hex characters, differently for different tokens", () => {
    assert.match(hashAuthToken(good("PASSWORD_RESET")), /^[0-9a-f]{64}$/);
    assert.notEqual(hashAuthToken(good("PASSWORD_RESET")), hashAuthToken(good("EMAIL_VERIFY")));
  });
});
