import { appUrl, mailerFromEnv, type Mailer } from "@/lib/mail";

/** One mailer per server process (it holds a connection pool). Null when email is not configured. */
const globalForMail = globalThis as unknown as { travexMailer?: { value: Mailer | null } };

export function getMailer(): Mailer | null {
  return (globalForMail.travexMailer ??= { value: mailerFromEnv() }).value;
}

export const getAppUrl = (): string | null => appUrl();
