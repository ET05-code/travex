"use server";

import { Prisma, type Sex, type Species } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getTenantSession } from "@/lib/session";
import { canWrite } from "@/lib/tenant";
import { assertUuid, SpatialInputError } from "@/lib/spatial/geo";
import { reconcileAlerts } from "@/lib/spatial/alerts";

export interface AnimalFormState {
  ok: boolean;
  message: string | null;
}

const SPECIES: readonly Species[] = ["CATTLE", "SHEEP", "GOAT", "PIG", "HORSE", "CAMEL", "OTHER"];
const SEXES: readonly Sex[] = ["MALE", "FEMALE", "UNKNOWN"];
const TAG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,31}$/;

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/** Adds one animal to the signed-in farm, optionally wearing an unassigned device. */
export async function createAnimalAction(
  _previous: AnimalFormState,
  formData: FormData,
): Promise<AnimalFormState> {
  const session = await getTenantSession();
  if (!canWrite(session.user.role)) return { ok: false, message: "Your role cannot add animals." };

  const tagNumber = text(formData, "tag");
  const name = text(formData, "name");
  const breed = text(formData, "breed");
  const species = text(formData, "species") as Species;
  const sex = (text(formData, "sex") || "UNKNOWN") as Sex;
  const sensorId = text(formData, "sensorId");

  if (!TAG_PATTERN.test(tagNumber)) {
    return { ok: false, message: "Tag must be 1 to 32 characters: letters, digits, space, . _ / -" };
  }
  if (!SPECIES.includes(species)) return { ok: false, message: "Choose a species." };
  if (!SEXES.includes(sex)) return { ok: false, message: "Choose a valid sex." };
  if (name.length > 60 || breed.length > 60) return { ok: false, message: "Name and breed are limited to 60 characters." };

  try {
    if (sensorId) assertUuid(sensorId, "sensorId");
    await db.livestock.create({
      data: {
        farmId: session.tenant.id,
        tagNumber,
        name: name || null,
        breed: breed || null,
        species,
        sex,
        sensorId: sensorId || null,
      },
    });
    if (sensorId) await reconcileAlerts(db, session.tenant.id);
  } catch (error) {
    if (error instanceof SpatialInputError) return { ok: false, message: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        const target = JSON.stringify(error.meta ?? {});
        return {
          ok: false,
          message: target.includes("sensorId")
            ? "That device is already on another animal."
            : `An animal with tag ${tagNumber} already exists on this farm.`,
        };
      }
      if (error.code === "P2003") return { ok: false, message: "That device was not found on this farm." };
    }
    console.error("createAnimalAction failed:", error);
    return { ok: false, message: "Could not add the animal. Please try again." };
  }

  revalidatePath("/dashboard", "layout");
  return { ok: true, message: `Added ${tagNumber}.` };
}
