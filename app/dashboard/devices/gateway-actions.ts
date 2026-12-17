"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { GatewayError, createGatewayKey, revokeGatewayKey } from "@/lib/devices/gateways";
import { SpatialInputError } from "@/lib/spatial/geo";
import { getTenantSession } from "@/lib/session";
import { canWrite } from "@/lib/tenant";
import type { GatewayActionState } from "./state";

const READ_ONLY: GatewayActionState = { ok: false, message: "Your role cannot change connections." };

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function createGatewayAction(
  _previous: GatewayActionState,
  formData: FormData,
): Promise<GatewayActionState> {
  const session = await getTenantSession();
  if (!canWrite(session.user.role)) return READ_ONLY;

  const kind = text(formData, "kind");
  if (kind !== "TRACCAR" && kind !== "CHIRPSTACK") return { ok: false, message: "Choose Traccar or ChirpStack." };

  try {
    const created = await createGatewayKey(db, session.tenant.id, { kind, name: text(formData, "name") });
    revalidatePath("/dashboard/devices");
    return { ok: true, message: "Connection created.", apiKey: created.apiKey, kind, name: text(formData, "name") };
  } catch (error) {
    if (error instanceof GatewayError) return { ok: false, message: error.message };
    console.error("createGatewayAction failed:", error);
    return { ok: false, message: "Could not create the connection. Please try again." };
  }
}

export async function revokeGatewayAction(
  _previous: GatewayActionState,
  formData: FormData,
): Promise<GatewayActionState> {
  const session = await getTenantSession();
  if (!canWrite(session.user.role)) return READ_ONLY;
  try {
    const done = await revokeGatewayKey(db, session.tenant.id, text(formData, "gatewayId"));
    revalidatePath("/dashboard/devices");
    return done ? { ok: true, message: "Connection revoked." } : { ok: false, message: "That connection was not found." };
  } catch (error) {
    if (error instanceof SpatialInputError) return { ok: false, message: error.message };
    console.error("revokeGatewayAction failed:", error);
    return { ok: false, message: "Could not revoke the connection. Please try again." };
  }
}
