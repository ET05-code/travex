"use server";

import { RecoveryError, verifyEmail } from "@/lib/auth/recovery";
import { db } from "@/lib/db";

export interface VerifyState {
  done: boolean;
  message: string | null;
}

export async function verifyEmailAction(token: string): Promise<VerifyState> {
  try {
    await verifyEmail(db, token);
    return { done: true, message: "Thanks, your email is confirmed." };
  } catch (error) {
    if (error instanceof RecoveryError) return { done: false, message: error.message };
    console.error("verifyEmailAction failed:", error);
    return { done: false, message: "We couldn't confirm your email. Please try again." };
  }
}
