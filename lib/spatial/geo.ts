import type { Prisma } from "@prisma/client";

/**
 * Anything that can run raw SQL: the shared `db` client or the `tx` handed to
 * a `db.$transaction(async (tx) => ...)` callback.
 */
export type Db = Prisma.TransactionClient;

/** WGS 84 coordinate. GeoJSON and PostGIS order is (longitude, latitude). */
export interface LngLat {
  lng: number;
  lat: number;
}

/** GeoJSON position: [longitude, latitude]. */
export type Position = [number, number];

export interface GeoJSONPolygon {
  type: "Polygon";
  /** First ring is the outer boundary; further rings are holes. */
  coordinates: Position[][];
}

export interface BoundingBox {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
}

/** Thrown for caller mistakes (bad coordinates, invalid ids, unusable polygons). */
export class SpatialInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SpatialInputError";
  }
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Rejects non-UUIDs early so Postgres never fails a `::uuid` cast mid-query. */
export function assertUuid(value: string, label: string): void {
  if (!UUID_PATTERN.test(value)) {
    throw new SpatialInputError(`${label} must be a UUID.`);
  }
}

function inRange(value: number, min: number, max: number): boolean {
  return Number.isFinite(value) && value >= min && value <= max;
}

export function assertLngLat(point: LngLat): void {
  if (!inRange(point.lng, -180, 180) || !inRange(point.lat, -90, 90)) {
    throw new SpatialInputError(
      "Coordinates must be finite, with longitude in [-180, 180] and latitude in [-90, 90].",
    );
  }
}

export function assertBoundingBox(box: BoundingBox): void {
  assertLngLat({ lng: box.minLng, lat: box.minLat });
  assertLngLat({ lng: box.maxLng, lat: box.maxLat });
  if (box.minLng > box.maxLng || box.minLat > box.maxLat) {
    throw new SpatialInputError("Bounding box minimums must not exceed maximums.");
  }
}

function isPosition(value: unknown): value is Position {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number"
  );
}

/**
 * Validates untrusted input (an API body, a drawn shape) and returns it typed.
 * This checks the SHAPE (closed rings, coordinate ranges). Self-intersection
 * is checked by PostGIS itself through the `Geofence_boundary_valid_chk`
 * constraint, which is the source of truth.
 */
export function parsePolygon(raw: unknown): GeoJSONPolygon {
  if (typeof raw !== "object" || raw === null) {
    throw new SpatialInputError("Boundary must be a GeoJSON Polygon.");
  }
  const { type, coordinates } = raw as { type?: unknown; coordinates?: unknown };
  if (type !== "Polygon" || !Array.isArray(coordinates) || coordinates.length === 0) {
    throw new SpatialInputError("Boundary must be a GeoJSON Polygon.");
  }

  const rings: Position[][] = [];
  for (const ring of coordinates as unknown[]) {
    if (!Array.isArray(ring) || ring.length < 4 || !ring.every(isPosition)) {
      throw new SpatialInputError(
        "Each polygon ring needs at least 4 [longitude, latitude] positions.",
      );
    }
    const positions = ring as Position[];
    for (const [lng, lat] of positions) {
      assertLngLat({ lng, lat });
    }
    const first = positions[0];
    const last = positions[positions.length - 1];
    if (!first || !last || first[0] !== last[0] || first[1] !== last[1]) {
      throw new SpatialInputError("Each polygon ring must end where it starts.");
    }
    rings.push(positions);
  }

  return { type: "Polygon", coordinates: rings };
}

/** Postgres error text, whichever shape the Prisma engine wraps it in. */
export function errorText(error: unknown): string {
  if (error instanceof Error) {
    const meta = (error as { meta?: unknown }).meta;
    return `${error.message} ${meta === undefined ? "" : JSON.stringify(meta)}`;
  }
  return String(error);
}

/** True when a database error was raised by the named constraint. */
export function violatesConstraint(error: unknown, constraint: string): boolean {
  return errorText(error).includes(constraint);
}
