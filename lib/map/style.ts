import type { StyleSpecification } from "maplibre-gl";

/**
 * Basemap configuration. Everything is overridable by environment so the same
 * build works with a hosted tile service, a self-hosted tile server (for
 * example one fed from QGIS-prepared data), or no network at all.
 *
 *  NEXT_PUBLIC_MAP_STYLE_URL           full MapLibre style JSON (wins over everything)
 *  NEXT_PUBLIC_MAP_TILES_URL           raster tile template, e.g. https://tiles.example.com/{z}/{x}/{y}.png
 *  NEXT_PUBLIC_MAP_SATELLITE_TILES_URL optional second raster template, enables the satellite toggle
 *  NEXT_PUBLIC_MAP_ATTRIBUTION         attribution text for the tiles above
 *  NEXT_PUBLIC_QGIS_OVERLAY_LAYERS     comma list of QGIS layers (geofences,tracks,alerts,animals) drawn over the basemap by QGIS Server
 *                                      through the authenticated /api/qgis proxy (needs QGIS_SERVER_URL on the server)
 *  NEXT_PUBLIC_MAP_GLYPHS_URL          font server for on-map text labels, e.g. https://example.com/fonts/{fontstack}/{range}.pbf
 *                                      (default: none, so no text is drawn on the map and no third party is contacted)
 *
 * With nothing set it uses OpenStreetMap's public tiles, darkened to fit the
 * interface. OSM's tile servers are for light use only: set your own tile
 * source before real traffic (see docs/MAPS-AND-QGIS.md).
 */
const OSM_TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const OSM_ATTRIBUTION = "© OpenStreetMap contributors";

export type BaseLayerId = "dark" | "satellite";

export interface MapConfig {
  styleUrl: string | null;
  tilesUrl: string;
  satelliteUrl: string | null;
  attribution: string;
  /** Font files for on-map text labels (only used with the built-in style); null = no labels. */
  glyphsUrl: string | null;
  /** QGIS layer names to overlay as server-rendered raster tiles; empty = none. */
  qgisOverlayLayers: string[];
}

const OVERLAY_NAMES = new Set(["geofences", "animals", "tracks", "alerts"]);

/** Keeps only known layer names, once each, in the order given. */
export function parseOverlayLayers(raw: string | undefined): string[] {
  const out: string[] = [];
  for (const name of (raw ?? "").split(",").map((n) => n.trim())) {
    if (OVERLAY_NAMES.has(name) && !out.includes(name)) out.push(name);
  }
  return out;
}

/** MapLibre raster tile template that asks the authenticated QGIS proxy for one 256px tile (EPSG:3857). */
export function qgisOverlayTileUrl(layers: string[]): string | null {
  if (layers.length === 0) return null;
  const query = [
    "SERVICE=WMS", "VERSION=1.3.0", "REQUEST=GetMap", `LAYERS=${layers.join(",")}`, "STYLES=",
    "CRS=EPSG:3857", "BBOX={bbox-epsg-3857}", "WIDTH=256", "HEIGHT=256", "FORMAT=image/png", "TRANSPARENT=TRUE",
  ].join("&");
  return `/api/qgis?${query}`;
}

/**
 * Next.js only inlines NEXT_PUBLIC_* values into browser code where they are written as the literal
 * `process.env.NEXT_PUBLIC_NAME`. Passing `process.env` around as an object yields nothing in the browser,
 * so every key is spelled out here (a unit test keeps this list in step with what readMapConfig reads).
 */
export const PUBLIC_MAP_ENV: Record<string, string | undefined> = {
  NEXT_PUBLIC_MAP_STYLE_URL: process.env.NEXT_PUBLIC_MAP_STYLE_URL,
  NEXT_PUBLIC_MAP_TILES_URL: process.env.NEXT_PUBLIC_MAP_TILES_URL,
  NEXT_PUBLIC_MAP_SATELLITE_TILES_URL: process.env.NEXT_PUBLIC_MAP_SATELLITE_TILES_URL,
  NEXT_PUBLIC_MAP_ATTRIBUTION: process.env.NEXT_PUBLIC_MAP_ATTRIBUTION,
  NEXT_PUBLIC_MAP_GLYPHS_URL: process.env.NEXT_PUBLIC_MAP_GLYPHS_URL,
  NEXT_PUBLIC_QGIS_OVERLAY_LAYERS: process.env.NEXT_PUBLIC_QGIS_OVERLAY_LAYERS,
};

export function readMapConfig(env: Record<string, string | undefined> = PUBLIC_MAP_ENV): MapConfig {
  return {
    styleUrl: env.NEXT_PUBLIC_MAP_STYLE_URL?.trim() || null,
    tilesUrl: env.NEXT_PUBLIC_MAP_TILES_URL?.trim() || OSM_TILES,
    satelliteUrl: env.NEXT_PUBLIC_MAP_SATELLITE_TILES_URL?.trim() || null,
    attribution: env.NEXT_PUBLIC_MAP_ATTRIBUTION?.trim() || OSM_ATTRIBUTION,
    glyphsUrl: env.NEXT_PUBLIC_MAP_GLYPHS_URL?.trim() || null,
    qgisOverlayLayers: parseOverlayLayers(env.NEXT_PUBLIC_QGIS_OVERLAY_LAYERS),
  };
}

/** Dark "mission control" base: a deep navy background with darkened raster tiles on top. */
export function buildStyle(config: MapConfig, base: BaseLayerId = "dark"): StyleSpecification | string {
  if (config.styleUrl) return config.styleUrl;

  const satellite = base === "satellite" && config.satelliteUrl !== null;
  const tiles = satellite ? config.satelliteUrl! : config.tilesUrl;

  return {
    version: 8,
    ...(config.glyphsUrl ? { glyphs: config.glyphsUrl } : {}),
    sources: {
      basemap: {
        type: "raster",
        tiles: [tiles],
        tileSize: 256,
        maxzoom: 19,
        attribution: config.attribution,
      },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#050b16" } },
      {
        id: "basemap",
        type: "raster",
        source: "basemap",
        paint: satellite
          ? { "raster-brightness-max": 0.85, "raster-saturation": -0.25, "raster-contrast": 0.1 }
          : {
              "raster-brightness-min": 0.02,
              "raster-brightness-max": 0.42,
              "raster-saturation": -0.75,
              "raster-contrast": 0.25,
              "raster-hue-rotate": 200,
              "raster-fade-duration": 150,
            },
      },
    ],
  };
}

/** Where the map starts when there is nothing to fit: Cameroon's north-west highlands. */
export const DEFAULT_CENTER: [number, number] = [10.15, 5.96];
export const DEFAULT_ZOOM = 12;
