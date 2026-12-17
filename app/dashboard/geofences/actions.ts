"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getTenantSession } from "@/lib/session";
import { canWrite } from "@/lib/tenant";
import { assertUuid, SpatialInputError } from "@/lib/spatial/geo";
import { buildRing, type Vertex } from "@/lib/map/draw";
import { reconcileAlerts } from "@/lib/spatial/alerts";
import { createGeofence, deleteGeofence, updateGeofence } from "@/lib/spatial/geofences";
import { auditFor } from "@/lib/audit/session";

export interface CreateFenceState {
  ok: boolean;
  message: string | null;
}

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function coordinate(formData: FormData, name: string): number {
  const raw = field(formData, name);
  return raw === "" ? Number.NaN : Number(raw);
}

/** Creates a rectangular fence from its south-west and north-east corners. */
export async function createRectangleFenceAction(
  _previous: CreateFenceState,
  formData: FormData,
): Promise<CreateFenceState> {
  const session = await getTenantSession();
  if (!canWrite(session.user.role)) {
    return { ok: false, message: "Your role cannot change geofences." };
  }

  const name = field(formData, "name");
  const type = field(formData, "type") === "KEEP_OUT" ? "KEEP_OUT" : "KEEP_IN";
  const south = coordinate(formData, "south");
  const west = coordinate(formData, "west");
  const north = coordinate(formData, "north");
  const east = coordinate(formData, "east");

  if (name.length === 0) return { ok: false, message: "Give the fence a name." };
  if (![south, west, north, east].every(Number.isFinite)) {
    return { ok: false, message: "Enter all four corner coordinates as numbers." };
  }
  if (north <= south || east <= west) {
    return { ok: false, message: "North must be greater than south, and east greater than west." };
  }

  try {
    await createGeofence(db, session.tenant.id, {
      name,
      type,
      boundary: {
        type: "Polygon",
        coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
      },
    });
    await reconcileAlerts(db, session.tenant.id);
  } catch (error) {
    if (error instanceof SpatialInputError) return { ok: false, message: error.message };
    console.error("createRectangleFenceAction failed:", error);
    return { ok: false, message: "Could not create the fence. Please try again." };
  }

  await auditFor(session, "geofence.created", { summary: `Created ${type === "KEEP_OUT" ? "keep-out" : "keep-in"} fence “${name}”`, targetType: "geofence" });
  revalidatePath("/dashboard", "layout");
  return { ok: true, message: `Created “${name}”.` };
}

export interface DrawnFenceInput {
  name: string;
  type: "KEEP_IN" | "KEEP_OUT";
  /** Clicked corners as [longitude, latitude]; the ring may or may not be closed. */
  vertices: Array<[number, number]>;
}

/** Saves a fence drawn on the command map. The browser's geometry is re-validated here. */
export async function createDrawnFenceAction(input: DrawnFenceInput): Promise<CreateFenceState> {
  const session = await getTenantSession();
  if (!canWrite(session.user.role)) {
    return { ok: false, message: "Your role cannot change geofences." };
  }

  const name = typeof input?.name === "string" ? input.name.trim() : "";
  if (name.length === 0 || name.length > 80) return { ok: false, message: "Give the fence a name (up to 80 characters)." };
  const type = input.type === "KEEP_OUT" ? "KEEP_OUT" : "KEEP_IN";

  const raw = Array.isArray(input.vertices) ? input.vertices : [];
  const vertices: Vertex[] = raw.every((v) => Array.isArray(v) && v.length === 2 && typeof v[0] === "number" && typeof v[1] === "number")
    ? (raw as Vertex[])
    : [];
  // Drop a repeated closing point if the caller sent a closed ring.
  const first = vertices[0];
  const last = vertices[vertices.length - 1];
  const open = first && last && vertices.length > 3 && first[0] === last[0] && first[1] === last[1] ? vertices.slice(0, -1) : vertices;

  const ring = buildRing(open);
  if (!ring.ok) return { ok: false, message: ring.message };

  try {
    await createGeofence(db, session.tenant.id, {
      name,
      type,
      boundary: { type: "Polygon", coordinates: [ring.ring] },
    });
    await reconcileAlerts(db, session.tenant.id);
  } catch (error) {
    if (error instanceof SpatialInputError) return { ok: false, message: error.message };
    console.error("createDrawnFenceAction failed:", error);
    return { ok: false, message: "Could not save the fence. Please try again." };
  }

  await auditFor(session, "geofence.created", { summary: `Drew ${type === "KEEP_OUT" ? "keep-out" : "keep-in"} fence “${name}”`, targetType: "geofence" });
  revalidatePath("/dashboard", "layout");
  return { ok: true, message: `Saved “${name}”.` };
}

/** Form action: flips a fence between active and inactive. */
export async function toggleGeofenceAction(formData: FormData): Promise<void> {
  const session = await getTenantSession();
  if (!canWrite(session.user.role)) return;

  const id = field(formData, "id");
  assertUuid(id, "id");
  await updateGeofence(db, session.tenant.id, id, { isActive: field(formData, "next") === "true" });
  await reconcileAlerts(db, session.tenant.id);
  await auditFor(session, "geofence.toggled", { summary: `Turned a fence ${field(formData, "next") === "true" ? "on" : "off"}`, targetType: "geofence", targetId: id });
  revalidatePath("/dashboard", "layout");
}

/** Form action: deletes a fence (only from the signed-in user's own farm). */
export async function deleteGeofenceAction(formData: FormData): Promise<void> {
  const session = await getTenantSession();
  if (!canWrite(session.user.role)) return;

  const id = field(formData, "id");
  assertUuid(id, "id");
  await deleteGeofence(db, session.tenant.id, id);
  await auditFor(session, "geofence.deleted", { summary: "Deleted a fence", targetType: "geofence", targetId: id });
  revalidatePath("/dashboard", "layout");
}
