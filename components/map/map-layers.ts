import type { GeoJSONSource, LayerSpecification, Map as MapLibreMap } from "maplibre-gl";
import type { FeatureCollection } from "geojson";

/** Colours shared by the map layers, the legend and the herd list. */
export const STATUS_COLORS = {
  ok: "#34d399",
  breach: "#ff4d6d",
  offline: "#64748b",
  low_battery: "#fbbf24",
} as const;

export const FENCE_COLORS = { KEEP_IN: "#34d399", KEEP_OUT: "#fb7185" } as const;
export const ACCENT = "#22d3ee";

export const SOURCE_IDS = ["fences", "animals", "trail", "draw"] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

const statusColor = [
  "match",
  ["get", "status"],
  "breach", STATUS_COLORS.breach,
  "offline", STATUS_COLORS.offline,
  "low_battery", STATUS_COLORS.low_battery,
  STATUS_COLORS.ok,
] as const;

const fenceColor = ["match", ["get", "type"], "KEEP_OUT", FENCE_COLORS.KEEP_OUT, FENCE_COLORS.KEEP_IN] as const;

function layers(withLabels: boolean): LayerSpecification[] {
  const list: LayerSpecification[] = [
    {
      id: "fences-fill", type: "fill", source: "fences",
      paint: { "fill-color": fenceColor as never, "fill-opacity": ["case", ["get", "active"], 0.13, 0.04] },
    },
    {
      id: "fences-glow", type: "line", source: "fences", filter: ["==", ["get", "active"], true],
      paint: { "line-color": fenceColor as never, "line-width": 8, "line-blur": 6, "line-opacity": 0.35 },
    },
    {
      id: "fences-line", type: "line", source: "fences", filter: ["==", ["get", "active"], true],
      paint: { "line-color": fenceColor as never, "line-width": 2 },
    },
    {
      id: "fences-line-inactive", type: "line", source: "fences", filter: ["==", ["get", "active"], false],
      paint: { "line-color": fenceColor as never, "line-width": 1.5, "line-dasharray": [2, 2], "line-opacity": 0.6 },
    },
    {
      id: "trail-glow", type: "line", source: "trail",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ACCENT, "line-width": 8, "line-blur": 6, "line-opacity": 0.35 },
    },
    {
      id: "trail-line", type: "line", source: "trail",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ACCENT, "line-width": 2.5, "line-opacity": 0.9 },
    },
    {
      id: "animals-halo", type: "circle", source: "animals",
      paint: { "circle-radius": 15, "circle-color": statusColor as never, "circle-opacity": 0.2, "circle-blur": 0.8 },
    },
    {
      id: "animals-pulse", type: "circle", source: "animals", filter: ["==", ["get", "status"], "breach"],
      paint: {
        "circle-radius": 10, "circle-color": "rgba(0,0,0,0)",
        "circle-stroke-color": STATUS_COLORS.breach, "circle-stroke-width": 2, "circle-stroke-opacity": 0.6,
      },
    },
    {
      id: "animals-selected", type: "circle", source: "animals", filter: ["==", ["get", "selected"], true],
      paint: { "circle-radius": 14, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": ACCENT, "circle-stroke-width": 2.5 },
    },
    {
      id: "animals-dot", type: "circle", source: "animals",
      paint: {
        "circle-radius": ["case", ["==", ["get", "status"], "breach"], 7.5, 6],
        "circle-color": statusColor as never,
        "circle-stroke-color": "#020617", "circle-stroke-width": 2,
      },
    },
    {
      id: "draw-fill", type: "fill", source: "draw", filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "fill-color": ACCENT, "fill-opacity": 0.14 },
    },
    {
      id: "draw-line", type: "line", source: "draw", filter: ["==", ["geometry-type"], "LineString"],
      paint: { "line-color": ACCENT, "line-width": 2.5, "line-dasharray": [2, 1.5] },
    },
    {
      id: "draw-points", type: "circle", source: "draw", filter: ["==", ["geometry-type"], "Point"],
      paint: {
        "circle-radius": ["case", ["==", ["get", "first"], true], 7, 5],
        "circle-color": "#f8fafc", "circle-stroke-color": ACCENT, "circle-stroke-width": 2,
      },
    },
  ];

  if (withLabels) {
    list.splice(list.findIndex((l) => l.id === "draw-fill"), 0, {
      id: "animals-label", type: "symbol", source: "animals", minzoom: 14,
      layout: {
        "text-field": ["get", "tag"], "text-font": ["Open Sans Regular"], "text-size": 11,
        "text-offset": [0, 1.5], "text-anchor": "top", "text-allow-overlap": false,
      },
      paint: { "text-color": "#e2e8f0", "text-halo-color": "#020617", "text-halo-width": 1.5 },
    });
  }
  return list;
}

/** Idempotent: safe to call again after a style change wipes the map. */
export function installLayers(map: MapLibreMap, withLabels: boolean): void {
  for (const id of SOURCE_IDS) {
    if (!map.getSource(id)) map.addSource(id, { type: "geojson", data: EMPTY });
  }
  for (const layer of layers(withLabels)) {
    if (!map.getLayer(layer.id)) map.addLayer(layer);
  }
}

/** Idempotent. Drawn under the app's own layers so live markers and fences stay on top. */
export function installQgisOverlay(map: MapLibreMap, tileUrl: string | null): void {
  if (!tileUrl) return;
  if (!map.getSource("qgis-overlay")) {
    map.addSource("qgis-overlay", { type: "raster", tiles: [tileUrl], tileSize: 256, maxzoom: 19 });
  }
  if (!map.getLayer("qgis-overlay")) {
    const firstAppLayer = layers(false)[0]?.id;
    map.addLayer({ id: "qgis-overlay", type: "raster", source: "qgis-overlay", paint: { "raster-opacity": 0.9 } },
      firstAppLayer && map.getLayer(firstAppLayer) ? firstAppLayer : undefined);
  }
}

export function setSourceData(map: MapLibreMap, id: SourceId, data: FeatureCollection): void {
  (map.getSource(id) as GeoJSONSource | undefined)?.setData(data);
}

export const INTERACTIVE_ANIMAL_LAYER = "animals-dot";
export const FENCE_LAYER = "fences-fill";

/**
 * The top feature of one app layer under a screen point, or undefined.
 * Pointer events can arrive before our layers exist (the first style is still loading) or while a
 * basemap switch has wiped them; MapLibre logs an error for a layer that is not in the style, so ask first.
 */
export function topFeatureAt(
  map: MapLibreMap,
  point: Parameters<MapLibreMap["queryRenderedFeatures"]>[0],
  layerId: string,
): ReturnType<MapLibreMap["queryRenderedFeatures"]>[number] | undefined {
  if (!map.getLayer(layerId)) return undefined;
  return map.queryRenderedFeatures(point, { layers: [layerId] })[0];
}
