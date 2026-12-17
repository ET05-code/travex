"use server";

import { redirect } from "next/navigation";
import { createSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { TeamError, acceptInvitation } from "@/lib/team/members";

export interface AcceptState {
  message: string | null;
  /** Echoed back because React clears uncontrolled fields after every form action. */
  fullName?: string;
}

export async function acceptInviteAction(token: string, _previous: AcceptState, formData: FormData): Promise<AcceptState> {
  const fullName = formData.get("fullName");
  const password = formData.get("password");
  if (typeof fullName !== "string" || typeof password !== "string") return { message: "We couldn't read that request. Please try again." };

  let created: { userId: string; farmId: string };
  try {
    created = await acceptInvitation(db, token, { fullName, password });
  } catch (error) {
    if (error instanceof TeamError) return { message: error.message, fullName };
    console.error("acceptInviteAction failed:", error);
    return { message: "We couldn't create your account. Please try again.", fullName };
  }
  await createSession(created.userId, created.farmId);
  redirect("/dashboard"); // outside try/catch: redirect works by throwing
}
