"use server";

import { requestPasswordReset } from "@/lib/auth/recovery";
import { db } from "@/lib/db";
import { getAppUrl, getMailer } from "@/lib/mail/shared";

export interface ForgotState {
  message: string | null;
  tone: "info" | "error";
}

export async function forgotPasswordAction(_previous: ForgotState, formData: FormData): Promise<ForgotState> {
  const email = formData.get("email");
  if (typeof email !== "string") return { message: "We couldn't read that request. Please try again.", tone: "error" };
  const outcome = await requestPasswordReset(db, getMailer(), getAppUrl(), email);
  if (outcome === "not_configured") {
    return {
      tone: "info",
      message: "This server does not send email. Ask the owner or an admin of your workspace to create a reset link for you.",
    };
  }
  // Same words whether or not the address has an account.
  return { tone: "info", message: "If that address has an account, a reset link is on its way. It works once, for 1 hour." };
}
