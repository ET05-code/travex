/**
 * Geometry rules for drawing a fence on the map. Pure, so they are unit-tested
 * and shared with the server action (which re-checks everything: the server
 * never trusts the browser).
 */
export type Vertex = [number, number];

export const MIN_VERTICES = 3;
export const MAX_VERTICES = 200;

function orientation(a: Vertex, b: Vertex, c: Vertex): number {
  const value = (b[1] - a[1]) * (c[0] - b[0]) - (b[0] - a[0]) * (c[1] - b[1]);
  if (Math.abs(value) < 1e-12) return 0;
  return value > 0 ? 1 : 2;
}

function onSegment(a: Vertex, b: Vertex, c: Vertex): boolean {
  return (
    b[0] <= Math.max(a[0], c[0]) + 1e-12 &&
    b[0] >= Math.min(a[0], c[0]) - 1e-12 &&
    b[1] <= Math.max(a[1], c[1]) + 1e-12 &&
    b[1] >= Math.min(a[1], c[1]) - 1e-12
  );
}

function segmentsIntersect(p1: Vertex, q1: Vertex, p2: Vertex, q2: Vertex): boolean {
  const o1 = orientation(p1, q1, p2);
  const o2 = orientation(p1, q1, q2);
  const o3 = orientation(p2, q2, p1);
  const o4 = orientation(p2, q2, q1);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(p1, p2, q1)) return true;
  if (o2 === 0 && onSegment(p1, q2, q1)) return true;
  if (o3 === 0 && onSegment(p2, p1, q2)) return true;
  if (o4 === 0 && onSegment(p2, q1, q2)) return true;
  return false;
}

/** True when no two non-adjacent edges of the (open) vertex list cross or touch. */
export function isSimplePolygon(vertices: readonly Vertex[]): boolean {
  const n = vertices.length;
  if (n < MIN_VERTICES) return false;
  for (let i = 0; i < n; i += 1) {
    const a1 = vertices[i]!;
    const a2 = vertices[(i + 1) % n]!;
    for (let j = i + 1; j < n; j += 1) {
      const adjacent = j === i + 1 || (i === 0 && j === n - 1);
      if (adjacent) continue;
      const b1 = vertices[j]!;
      const b2 = vertices[(j + 1) % n]!;
      if (segmentsIntersect(a1, a2, b1, b2)) return false;
    }
  }
  return true;
}

/** Shoelace area in square degrees: only used to reject degenerate (zero-area) shapes. */
export function signedArea(vertices: readonly Vertex[]): number {
  let sum = 0;
  for (let i = 0; i < vertices.length; i += 1) {
    const [x1, y1] = vertices[i]!;
    const [x2, y2] = vertices[(i + 1) % vertices.length]!;
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

export type RingCheck = { ok: true; ring: Vertex[] } | { ok: false; message: string };

/** Validates an OPEN list of clicked vertices and returns a closed GeoJSON ring. */
export function buildRing(vertices: readonly Vertex[]): RingCheck {
  if (vertices.length < MIN_VERTICES) return { ok: false, message: `Click at least ${MIN_VERTICES} points.` };
  if (vertices.length > MAX_VERTICES) return { ok: false, message: `Use at most ${MAX_VERTICES} points.` };
  for (const [lng, lat] of vertices) {
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || lng < -180 || lng > 180 || lat < -90 || lat > 90) {
      return { ok: false, message: "A point is outside the valid coordinate range." };
    }
  }
  // Crossing first: a symmetric bow-tie has zero signed area, and "crosses itself" is the useful message.
  if (!isSimplePolygon(vertices)) return { ok: false, message: "The outline crosses itself. Undo a point and try again." };
  if (Math.abs(signedArea(vertices)) < 1e-12) return { ok: false, message: "The shape has no area." };
  return { ok: true, ring: [...vertices, vertices[0]!] };
}
