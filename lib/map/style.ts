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
 *  NEXT_PUBLIC_MAP_GLYPHS_URL          font server for map labels (default: MapLibre's demo fonts)
 *
 * With nothing set it uses OpenStreetMap's public tiles, darkened to fit the
 * interface. OSM's tile servers are for light use only: set your own tile
 * source before real traffic (see docs/MAPS-AND-QGIS.md).
 */
const OSM_TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const OSM_ATTRIBUTION = "© OpenStreetMap contributors";
const DEFAULT_GLYPHS = "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf";

export type BaseLayerId = "dark" | "satellite";

export interface MapConfig {
  styleUrl: string | null;
  tilesUrl: string;
  satelliteUrl: string | null;
  attribution: string;
  /** Font files for map labels (only used with the built-in style). */
  glyphsUrl: string;
}

export function readMapConfig(env: Record<string, string | undefined> = process.env): MapConfig {
  return {
    styleUrl: env.NEXT_PUBLIC_MAP_STYLE_URL?.trim() || null,
    tilesUrl: env.NEXT_PUBLIC_MAP_TILES_URL?.trim() || OSM_TILES,
    satelliteUrl: env.NEXT_PUBLIC_MAP_SATELLITE_TILES_URL?.trim() || null,
    attribution: env.NEXT_PUBLIC_MAP_ATTRIBUTION?.trim() || OSM_ATTRIBUTION,
    glyphsUrl: env.NEXT_PUBLIC_MAP_GLYPHS_URL?.trim() || DEFAULT_GLYPHS,
  };
}

/** Dark "mission control" base: a deep navy background with darkened raster tiles on top. */
export function buildStyle(config: MapConfig, base: BaseLayerId = "dark"): StyleSpecification | string {
  if (config.styleUrl) return config.styleUrl;

  const satellite = base === "satellite" && config.satelliteUrl !== null;
  const tiles = satellite ? config.satelliteUrl! : config.tilesUrl;

  return {
    version: 8,
    glyphs: config.glyphsUrl,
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
