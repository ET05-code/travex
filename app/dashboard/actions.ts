"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getTenantSession } from "@/lib/session";
import { canWrite } from "@/lib/tenant";
import { seedDemoHerd } from "@/lib/demo/sample-herd";

export type ActionResult = { ok: true } | { ok: false; message: string };

/**
 * Adds a sample herd to the signed-in user's own farm (never another's: the
 * farm id comes from the session). Development aid, disabled in production.
 */
export async function loadSampleHerdAction(): Promise<ActionResult> {
  const session = await getTenantSession();
  if (process.env.NODE_ENV === "production") {
    return { ok: false, message: "Sample data is disabled in production." };
  }
  if (!canWrite(session.user.role)) {
    return { ok: false, message: "Your role cannot add data." };
  }

  const farmId = session.tenant.id;
  const existing = await db.livestock.count({ where: { farmId } });
  if (existing > 0) {
    return { ok: false, message: "This farm already has livestock." };
  }

  try {
    // One transaction: either the whole herd is created or nothing is.
    await db.$transaction((tx) => seedDemoHerd(tx, farmId), { timeout: 30_000 });
  } catch (error) {
    console.error("loadSampleHerdAction failed:", error);
    return { ok: false, message: "Could not load the sample herd. Please try again." };
  }

  revalidatePath("/dashboard", "layout");
  return { ok: true };
}
