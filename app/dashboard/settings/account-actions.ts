"use server";

import { revalidatePath } from "next/cache";
import { sendVerificationEmail, type VerificationSendOutcome } from "@/lib/auth/recovery";
import { db } from "@/lib/db";
import { getAppUrl, getMailer } from "@/lib/mail/shared";
import { getTenantSession } from "@/lib/session";

const WORDS: Record<VerificationSendOutcome, string> = {
  sent: "We sent a confirmation link to your email.",
  not_configured: "This server does not send email, so your address cannot be confirmed here.",
  already_verified: "Your email is already confirmed.",
  no_email: "Your account uses a phone number, so there is no email to confirm.",
  rate_limited: "Too many requests. Try again in a while.",
};

export async function resendVerificationAction(): Promise<{ message: string }> {
  const session = await getTenantSession();
  let outcome: VerificationSendOutcome;
  try {
    outcome = await sendVerificationEmail(db, getMailer(), getAppUrl(), session.user.id);
  } catch (error) {
    console.error("resend verification failed:", error instanceof Error ? error.message : error);
    return { message: "We couldn't send the email. Please try again later." };
  }
  revalidatePath("/dashboard/settings");
  return { message: WORDS[outcome] };
}
