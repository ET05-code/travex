import nodemailer from "nodemailer";

/**
 * Outgoing email, optional by design. With no SMTP_URL the app still works: invitation and reset links are
 * handed to a workspace admin to deliver, exactly as before. Messages are plain text only (no HTML to inject into).
 *
 *   SMTP_URL   smtp://user:pass@host:587  or  smtps://user:pass@host:465
 *   MAIL_FROM  "Travex <no-reply@your-domain>"
 *   APP_URL    https://travex.your-domain   (links in emails are built from this, never from request headers)
 */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

type Env = Readonly<Record<string, string | undefined>>;

/** The public address of this deployment, or null when it is not set or not safe to put in an email. */
export function appUrl(env: Env = process.env): string | null {
  const raw = env.APP_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null; // no plain-http links to a real host
    if (url.username || url.password || url.search || url.hash) return null;
    return url.origin + url.pathname.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function mailerFromEnv(env: Env = process.env): Mailer | null {
  const smtp = env.SMTP_URL?.trim();
  const from = env.MAIL_FROM?.trim();
  if (!smtp || !from || appUrl(env) === null) return null; // all three, or nothing is sent
  const transport = nodemailer.createTransport(smtp, { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 });
  return {
    async send(message) {
      // Header injection guard: addresses and subjects are one line.
      if (/[\r\n]/.test(message.to) || /[\r\n]/.test(message.subject)) throw new Error("Refusing to send: line break in a header");
      await transport.sendMail({ from, to: message.to, subject: message.subject, text: message.text });
    },
  };
}

export function resetEmail(link: string): { subject: string; text: string } {
  return {
    subject: "Reset your Travex password",
    text: `Someone asked to reset the password for this Travex account.\n\nTo choose a new password, open this link within 1 hour:\n${link}\n\nIf this was not you, ignore this email. Your password stays the same.\n`,
  };
}

export function verifyEmailMessage(link: string): { subject: string; text: string } {
  return {
    subject: "Confirm your email for Travex",
    text: `Confirm that this email address belongs to you by opening this link within 3 days:\n${link}\n\nIf you did not create a Travex account, ignore this email.\n`,
  };
}
