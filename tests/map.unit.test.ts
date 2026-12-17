import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { MAX_VERTICES, buildRing, isSimplePolygon, type Vertex } from "../lib/map/draw";
import { animalsToGeoJSON, boundsOf, fencesToGeoJSON, trackToGeoJSON } from "../lib/map/geojson";
import { buildStyle, parseOverlayLayers, qgisOverlayTileUrl, readMapConfig } from "../lib/map/style";
import type { MapAnimal, MapFence } from "../lib/map/types";

const square: Vertex[] = [[0, 0], [2, 0], [2, 2], [0, 2]];
const bowtie: Vertex[] = [[0, 0], [2, 2], [2, 0], [0, 2]];

describe("fence drawing geometry", () => {
  it("accepts a simple polygon and closes the ring", () => {
    const out = buildRing(square);
    assert.equal(out.ok, true);
    if (out.ok) {
      assert.equal(out.ring.length, 5);
      assert.deepEqual(out.ring[0], out.ring[4]);
    }
  });
  it("accepts concave shapes", () => {
    assert.equal(isSimplePolygon([[0, 0], [4, 0], [4, 4], [2, 1], [0, 4]]), true);
  });
  it("rejects a self-crossing outline", () => {
    assert.equal(isSimplePolygon(bowtie), false);
    const out = buildRing(bowtie);
    assert.equal(out.ok, false);
    // The symmetric bow-tie has zero signed area; the user must still be told it crosses itself.
    assert.match(out.ok ? "" : out.message, /crosses itself/);
  });
  it("rejects too few points, no area, too many points and bad coordinates", () => {
    assert.equal(buildRing([[0, 0], [1, 1]]).ok, false);
    assert.equal(buildRing([[0, 0], [1, 1], [2, 2]]).ok, false);
    assert.equal(buildRing(Array.from({ length: MAX_VERTICES + 1 }, (_, i) => [i / 1000, (i % 2) / 1000] as Vertex)).ok, false);
    assert.equal(buildRing([[0, 0], [200, 0], [0, 5]]).ok, false);
    assert.equal(buildRing([[0, 0], [Number.NaN, 0], [0, 5]]).ok, false);
  });
});

const animal: MapAnimal = {
  id: "a1", tag: "CM-1", name: null, species: "CATTLE", lng: 10.1, lat: 5.9,
  batteryLevel: 50, lastPingAt: null, status: "ok",
};
const fence: MapFence = {
  id: "f1", name: "North", type: "KEEP_IN", isActive: true, areaHectares: 4,
  ring: [[10, 5], [11, 5], [11, 6], [10, 6], [10, 5]],
};

describe("GeoJSON conversion", () => {
  it("marks the selected animal and keeps [lng, lat] order", () => {
    const fc = animalsToGeoJSON([animal], "a1");
    assert.deepEqual(fc.features[0]?.geometry.coordinates, [10.1, 5.9]);
    assert.equal(fc.features[0]?.properties?.selected, true);
    assert.equal(animalsToGeoJSON([animal], null).features[0]?.properties?.selected, false);
  });
  it("skips degenerate fences", () => {
    assert.equal(fencesToGeoJSON([fence]).features.length, 1);
    assert.equal(fencesToGeoJSON([{ ...fence, ring: [[0, 0], [1, 1]] }]).features.length, 0);
  });
  it("needs two points for a trail", () => {
    assert.equal(trackToGeoJSON([{ lng: 1, lat: 1 }]).features.length, 0);
    assert.equal(trackToGeoJSON([{ lng: 1, lat: 1 }, { lng: 2, lat: 2 }]).features.length, 1);
  });
  it("computes bounds over animals and fence vertices, or null when empty", () => {
    assert.deepEqual(boundsOf([animal], [fence]), { minLng: 10, minLat: 5, maxLng: 11, maxLat: 6 });
    assert.equal(boundsOf([], []), null);
  });
});

describe("map style", () => {
  it("defaults to darkened OSM and works with no environment", () => {
    const cfg = readMapConfig({});
    const style = buildStyle(cfg);
    assert.equal(typeof style, "object");
    assert.ok(JSON.stringify(style).includes("tile.openstreetmap.org"));
  });
  it("contacts no third party for fonts unless a glyph server is configured", () => {
    const none = JSON.stringify(buildStyle(readMapConfig({})));
    assert.ok(!none.includes("glyphs") && !none.includes("demotiles"));
    const own = buildStyle(readMapConfig({ NEXT_PUBLIC_MAP_GLYPHS_URL: "https://f.test/{fontstack}/{range}.pbf" }));
    assert.ok(typeof own === "object" && own.glyphs === "https://f.test/{fontstack}/{range}.pbf");
  });
  it("lets a style URL or tile URL override the default", () => {
    assert.equal(buildStyle(readMapConfig({ NEXT_PUBLIC_MAP_STYLE_URL: "https://x.test/style.json" })), "https://x.test/style.json");
    const custom = JSON.stringify(buildStyle(readMapConfig({ NEXT_PUBLIC_MAP_TILES_URL: "https://t.test/{z}/{x}/{y}.png" })));
    assert.ok(custom.includes("t.test") && !custom.includes("openstreetmap"));
  });
  it("only offers satellite when a satellite source is configured", () => {
    const without = JSON.stringify(buildStyle(readMapConfig({}), "satellite"));
    assert.ok(without.includes("openstreetmap"));
    const withSat = JSON.stringify(buildStyle(readMapConfig({ NEXT_PUBLIC_MAP_SATELLITE_TILES_URL: "https://s.test/{z}/{x}/{y}.jpg" }), "satellite"));
    assert.ok(withSat.includes("s.test"));
  });
});

describe("QGIS overlay config", () => {
  it("keeps only known layers, once, in order", () => {
    assert.deepEqual(parseOverlayLayers(" geofences, tracks ,geofences,evil,"), ["geofences", "tracks"]);
    assert.deepEqual(parseOverlayLayers(undefined), []);
    assert.deepEqual(readMapConfig({ NEXT_PUBLIC_QGIS_OVERLAY_LAYERS: "alerts" }).qgisOverlayLayers, ["alerts"]);
    assert.deepEqual(readMapConfig({}).qgisOverlayLayers, []);
  });
  it("builds a tile URL that the proxy's allowlist accepts, and none when no layers", () => {
    assert.equal(qgisOverlayTileUrl([]), null);
    const url = qgisOverlayTileUrl(["geofences", "tracks"])!;
    assert.ok(url.startsWith("/api/qgis?"));
    assert.ok(url.includes("BBOX={bbox-epsg-3857}"));
    assert.ok(url.includes("LAYERS=geofences,tracks"));
  });
});

describe("browser-side env access", () => {
  it("spells out every NEXT_PUBLIC variable literally, because Next.js only inlines those", () => {
    const source = readFileSync(new URL("../lib/map/style.ts", import.meta.url), "utf8");
    const read = new Set([...source.matchAll(/env\.(NEXT_PUBLIC_[A-Z_]+)/g)].map((m) => m[1]));
    const inlined = new Set([...source.matchAll(/process\.env\.(NEXT_PUBLIC_[A-Z_]+)/g)].map((m) => m[1]));
    assert.ok(read.size >= 6);
    for (const name of read) assert.ok(inlined.has(name!), `${name} must appear as process.env.${name} so the browser build includes it`);
  });
});
