import { randomBytes } from "node:crypto";
import type { Species } from "@prisma/client";
import { createGeofence } from "@/lib/spatial/geofences";
import { recordLocation } from "@/lib/spatial/locations";
import type { Db, Position } from "@/lib/spatial/geo";

export const DEMO_FARM_SLUG = "bamenda-ranch-co";

/** Square paddock around the demo ranch, centred on Bamenda, Cameroon. */
export const PADDOCK: Position[] = [
  [10.14, 5.95],
  [10.16, 5.95],
  [10.16, 5.97],
  [10.14, 5.97],
  [10.14, 5.95],
];

interface DemoAnimal {
  tag: string;
  name: string;
  species: Species;
  lng: number;
  lat: number;
  battery: number;
}

const ANIMALS: readonly DemoAnimal[] = [
  { tag: "CM-0412", name: "Ngozi", species: "CATTLE", lng: 10.145, lat: 5.955, battery: 87 },
  { tag: "CM-0188", name: "Bobe", species: "CATTLE", lng: 10.152, lat: 5.962, battery: 64 },
  { tag: "CM-0305", name: "Tanda", species: "GOAT", lng: 10.158, lat: 5.966, battery: 91 },
  { tag: "CM-0571", name: "Mbah", species: "SHEEP", lng: 10.149, lat: 5.968, battery: 73 },
  // Low battery.
  { tag: "CM-0933", name: "Fon", species: "CATTLE", lng: 10.155, lat: 5.958, battery: 12 },
  // Outside the paddock: a KEEP_IN breach.
  { tag: "CM-0740", name: "Wanderer", species: "CATTLE", lng: 10.175, lat: 5.985, battery: 58 },
];

/** Hardware addresses are globally unique, so every sample herd gets fresh ones. */
function randomMac(): string {
  const tail = randomBytes(3).toString("hex").toUpperCase();
  return `A4:C1:38:${tail.slice(0, 2)}:${tail.slice(2, 4)}:${tail.slice(4, 6)}`;
}

/**
 * Adds a sample herd (animals, sensors, a paddock, a short trail of GPS fixes)
 * to an EXISTING farm. Used by the dashboard's "Load sample herd" button.
 */
export async function seedDemoHerd(db: Db, farmId: string): Promise<void> {
  await createGeofence(db, farmId, {
    name: "North Pasture",
    description: "Main grazing paddock. Animals must stay inside.",
    type: "KEEP_IN",
    boundary: { type: "Polygon", coordinates: [PADDOCK] },
  });

  const now = Date.now();
  for (const animal of ANIMALS) {
    const sensor = await db.sensor.create({
      data: { farmId, macAddress: randomMac(), model: "Demo Collar" },
    });
    await db.livestock.create({
      data: {
        farmId,
        tagNumber: animal.tag,
        name: animal.name,
        species: animal.species,
        sensorId: sensor.id,
      },
    });
    // A short trail of fixes, oldest first, ending at the demo position.
    for (let step = 3; step >= 0; step -= 1) {
      await recordLocation(db, farmId, {
        sensorId: sensor.id,
        recordedAt: new Date(now - step * 5 * 60_000),
        lng: animal.lng - step * 0.0004,
        lat: animal.lat - step * 0.0003,
        accuracyMeters: 4.5,
        speedKmh: step === 0 ? 0 : 1.2,
        batteryLevel: animal.battery,
      });
    }
  }
}

/**
 * Inserts a demo farm with a sample herd. Safe to run twice: it does nothing
 * if the demo farm already exists.
 */
export async function seedDemoData(
  db: Db,
): Promise<{ farmId: string; created: boolean }> {
  const existing = await db.farm.findUnique({ where: { slug: DEMO_FARM_SLUG } });
  if (existing) return { farmId: existing.id, created: false };

  const farm = await db.farm.create({
    data: { name: "Bamenda Ranch Co.", slug: DEMO_FARM_SLUG, plan: "PROFESSIONAL" },
  });
  await seedDemoHerd(db, farm.id);
  return { farmId: farm.id, created: true };
}
