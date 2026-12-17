"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import {
  DeviceError,
  assignDevice,
  decommissionDevice,
  registerDevice,
  rotateDeviceKey,
} from "@/lib/devices/registry";
import type { DeviceActionState } from "./state";
import { getTenantSession } from "@/lib/session";
import { canWrite } from "@/lib/tenant";
import { assertUuid, SpatialInputError } from "@/lib/spatial/geo";
import { reconcileAlerts } from "@/lib/spatial/alerts";
import { auditFor } from "@/lib/audit/session";

const READ_ONLY: DeviceActionState = { ok: false, message: "Your role cannot change devices." };

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function failure(error: unknown, fallback: string): DeviceActionState {
  if (error instanceof DeviceError || error instanceof SpatialInputError) {
    return { ok: false, message: error.message };
  }
  console.error(fallback, error);
  return { ok: false, message: fallback };
}

export async function registerDeviceAction(
  _previous: DeviceActionState,
  formData: FormData,
): Promise<DeviceActionState> {
  const session = await getTenantSession();
  if (!canWrite(session.user.role)) return READ_ONLY;

  try {
    const device = await registerDevice(db, session.tenant.id, {
      macAddress: text(formData, "mac"),
      model: text(formData, "model").slice(0, 80) || null,
    });
    await auditFor(session, "device.registered", { summary: `Registered device ${device.macAddress}`, targetType: "device", targetId: device.id });
    revalidatePath("/dashboard", "layout");
    return {
      ok: true,
      message: "Device registered.",
      apiKey: device.apiKey,
      macAddress: device.macAddress,
    };
  } catch (error) {
    return failure(error, "Could not register the device. Please try again.");
  }
}

/** Issues a new key for one device; the old key stops working immediately. */
export async function rotateKeyAction(sensorId: string): Promise<DeviceActionState> {
  const session = await getTenantSession();
  if (!canWrite(session.user.role)) return READ_ONLY;

  try {
    assertUuid(sensorId, "sensorId");
    const rotated = await rotateDeviceKey(db, session.tenant.id, sensorId);
    if (!rotated) return { ok: false, message: "That device was not found." };
    await auditFor(session, "device.key_rotated", { summary: `Rotated the key of device ${rotated.macAddress}`, targetType: "device", targetId: sensorId });
    revalidatePath("/dashboard/devices");
    return { ok: true, message: "New key issued. The old one no longer works.", apiKey: rotated.apiKey, macAddress: rotated.macAddress };
  } catch (error) {
    return failure(error, "Could not rotate the key. Please try again.");
  }
}

export async function assignDeviceAction(
  _previous: DeviceActionState,
  formData: FormData,
): Promise<DeviceActionState> {
  const session = await getTenantSession();
  if (!canWrite(session.user.role)) return READ_ONLY;

  try {
    const sensorId = text(formData, "sensorId");
    const livestockId = text(formData, "livestockId");
    assertUuid(sensorId, "sensorId");
    assertUuid(livestockId, "livestockId");
    await assignDevice(db, session.tenant.id, livestockId, sensorId);
    await reconcileAlerts(db, session.tenant.id);
    await auditFor(session, "device.assigned", { summary: "Assigned a device to an animal", targetType: "device", targetId: sensorId });
    revalidatePath("/dashboard", "layout");
    return { ok: true, message: "Device assigned." };
  } catch (error) {
    return failure(error, "Could not assign the device. Please try again.");
  }
}

export async function unassignDeviceAction(
  _previous: DeviceActionState,
  formData: FormData,
): Promise<DeviceActionState> {
  const session = await getTenantSession();
  if (!canWrite(session.user.role)) return READ_ONLY;

  try {
    const livestockId = text(formData, "livestockId");
    assertUuid(livestockId, "livestockId");
    await assignDevice(db, session.tenant.id, livestockId, null);
    await reconcileAlerts(db, session.tenant.id);
    await auditFor(session, "device.unassigned", { summary: "Removed a device from an animal", targetType: "device" });
    revalidatePath("/dashboard", "layout");
    return { ok: true, message: "Device removed from the animal." };
  } catch (error) {
    return failure(error, "Could not remove the device. Please try again.");
  }
}

export async function retireDeviceAction(
  _previous: DeviceActionState,
  formData: FormData,
): Promise<DeviceActionState> {
  const session = await getTenantSession();
  if (!canWrite(session.user.role)) return READ_ONLY;

  try {
    const sensorId = text(formData, "sensorId");
    assertUuid(sensorId, "sensorId");
    const done = await decommissionDevice(db, session.tenant.id, sensorId);
    if (!done) return { ok: false, message: "That device was not found." };
    await reconcileAlerts(db, session.tenant.id);
    await auditFor(session, "device.retired", { summary: "Retired a device", targetType: "device", targetId: sensorId });
    revalidatePath("/dashboard", "layout");
    return { ok: true, message: "Device retired." };
  } catch (error) {
    return failure(error, "Could not retire the device. Please try again.");
  }
}
