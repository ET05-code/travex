import type { FeatureCollection, LineString, Point, Polygon } from "geojson";
import type { MapAnimal, MapFence } from "@/lib/map/types";

/** Pure converters from our snapshot types to GeoJSON for the map sources. */

export function animalsToGeoJSON(
  animals: readonly MapAnimal[],
  selectedId: string | null,
): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: animals.map((animal) => ({
      type: "Feature",
      id: animal.id,
      geometry: { type: "Point", coordinates: [animal.lng, animal.lat] },
      properties: {
        id: animal.id,
        tag: animal.tag,
        name: animal.name ?? "",
        status: animal.status,
        selected: animal.id === selectedId,
      },
    })),
  };
}

export function fencesToGeoJSON(fences: readonly MapFence[]): FeatureCollection<Polygon> {
  return {
    type: "FeatureCollection",
    features: fences
      .filter((fence) => fence.ring.length >= 4)
      .map((fence) => ({
        type: "Feature",
        id: fence.id,
        geometry: { type: "Polygon", coordinates: [fence.ring] },
        properties: {
          id: fence.id,
          name: fence.name,
          type: fence.type,
          active: fence.isActive,
        },
      })),
  };
}

export function trackToGeoJSON(points: ReadonlyArray<{ lng: number; lat: number }>): FeatureCollection<LineString> {
  return {
    type: "FeatureCollection",
    features:
      points.length >= 2
        ? [
            {
              type: "Feature",
              geometry: { type: "LineString", coordinates: points.map((p) => [p.lng, p.lat]) },
              properties: {},
            },
          ]
        : [],
  };
}

export interface Bounds {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
}

/** Smallest box around every animal and fence vertex, or null if there is nothing to show. */
export function boundsOf(animals: readonly MapAnimal[], fences: readonly MapFence[]): Bounds | null {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  const add = (lng: number, lat: number): void => {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  };
  for (const animal of animals) add(animal.lng, animal.lat);
  for (const fence of fences) for (const [lng, lat] of fence.ring) add(lng, lat);
  return Number.isFinite(minLng) ? { minLng, minLat, maxLng, maxLat } : null;
}
