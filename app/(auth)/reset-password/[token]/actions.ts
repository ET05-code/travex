"use server";

import { redirect } from "next/navigation";
import { RecoveryError, resetPassword } from "@/lib/auth/recovery";
import { createSession } from "@/lib/auth/session";
import { db } from "@/lib/db";

export interface ResetState {
  message: string | null;
}

export async function resetPasswordAction(token: string, _previous: ResetState, formData: FormData): Promise<ResetState> {
  const password = formData.get("password");
  const confirm = formData.get("confirm");
  if (typeof password !== "string" || typeof confirm !== "string") return { message: "We couldn't read that request. Please try again." };
  if (password !== confirm) return { message: "The two passwords do not match." };

  let who: { userId: string; farmId: string };
  try {
    who = await resetPassword(db, token, password);
  } catch (error) {
    if (error instanceof RecoveryError) return { message: error.message };
    console.error("resetPasswordAction failed:", error);
    return { message: "We couldn't change your password. Please try again." };
  }
  // Every old session was ended; this one is the only way in now.
  await createSession(who.userId, who.farmId);
  redirect("/dashboard");
}
