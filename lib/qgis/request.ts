/**
 * Read-only, tenant-scoped proxy in front of QGIS Server (WMS and WFS).
 *
 * Why a proxy rather than exposing QGIS Server: the browser never learns the project path, so it cannot ask
 * for another farm's project (`MAP=`), and every request is checked against an allowlist before it reaches
 * QGIS (no SLD, no filters, no WFS transactions, no oversized renders). The farm comes from the session.
 * The database role behind each project is also farm-limited (see provision.ts): two independent locks.
 *
 * Environment:
 *   QGIS_SERVER_URL        base URL of QGIS Server's OWS endpoint, e.g. http://qgis:8080/ows/ (unset = disabled)
 *   QGIS_PROJECT_TEMPLATE  path of the farm's project as QGIS Server sees it, e.g. /projects/{farmId}.qgs
 *                          (required: the same server may hold many farms)
 */

export interface QgisProxyConfig {
  serverUrl: string;
  projectTemplate: string;
}

export function readQgisConfig(env: Record<string, string | undefined> = process.env): QgisProxyConfig | null {
  const serverUrl = env.QGIS_SERVER_URL?.trim();
  const projectTemplate = env.QGIS_PROJECT_TEMPLATE?.trim();
  if (!serverUrl || !projectTemplate) return null;
  if (!projectTemplate.includes("{farmId}")) return null; // one shared project for all farms would defeat isolation
  try {
    const parsed = new URL(serverUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  } catch {
    return null;
  }
  return { serverUrl, projectTemplate };
}

const MAX_QUERY_LENGTH = 4_000;
const MAX_PIXELS = 2_048;
const MAX_WFS_FEATURES = 5_000;

/** Layers a farm project publishes (see scripts/qgis/make_project.py). */
export const PUBLISHED_LAYERS = ["geofences", "animals", "tracks", "alerts", "Basemap"] as const;
const LAYER_SET = new Set<string>(PUBLISHED_LAYERS);

type Validator = (value: string, all: ReadonlyMap<string, string>) => string | null; // error message or null

const int = (min: number, max: number): Validator => (v) =>
  /^\d{1,6}$/.test(v) && Number(v) >= min && Number(v) <= max ? null : `must be a whole number from ${min} to ${max}`;
const oneOf = (...allowed: string[]): Validator => {
  const lower = new Set(allowed.map((a) => a.toLowerCase()));
  return (v) => (lower.has(v.toLowerCase()) ? null : `must be one of: ${allowed.join(", ")}`);
};
const NUM = "-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?";
const bbox: Validator = (v) => (new RegExp(`^${NUM}(?:,${NUM}){3}$`).test(v) ? null : "must be four comma-separated numbers");
const number: Validator = (v) => (new RegExp(`^${NUM}$`).test(v) ? null : "must be a number");
const layers: Validator = (v) => {
  const names = v.split(",");
  if (names.length === 0 || names.length > 10) return "must list 1 to 10 layers";
  return names.every((n) => LAYER_SET.has(n)) ? null : "names a layer that is not published";
};
const crs: Validator = (v) => (/^(?:EPSG:\d{4,6}|urn:ogc:def:crs:EPSG::\d{4,6})$/i.test(v) ? null : "must be an EPSG code");

const WMS_REQUESTS = ["GetCapabilities", "GetMap", "GetFeatureInfo", "GetLegendGraphic", "GetPrint"];
const WFS_REQUESTS = ["GetCapabilities", "DescribeFeatureType", "GetFeature"];

/** Every accepted parameter and how its value is checked. Keys are compared case-insensitively. */
const RULES: Record<string, Validator> = {
  SERVICE: oneOf("WMS", "WFS"),
  VERSION: (v) => (/^\d+\.\d+(?:\.\d+)?$/.test(v) ? null : "must look like 1.3.0"),
  REQUEST: (v, all) => {
    const allowed = all.get("SERVICE")?.toUpperCase() === "WFS" ? WFS_REQUESTS : WMS_REQUESTS;
    return oneOf(...allowed)(v, all);
  },
  LAYERS: layers,
  LAYER: layers,
  QUERY_LAYERS: layers,
  TYPENAME: layers,
  TYPENAMES: layers,
  STYLES: (v) => (/^[A-Za-z0-9_,]*$/.test(v) ? null : "must be empty or style names"),
  CRS: crs,
  SRS: crs,
  SRSNAME: crs,
  BBOX: bbox,
  WIDTH: int(1, MAX_PIXELS),
  HEIGHT: int(1, MAX_PIXELS),
  FORMAT: oneOf("image/png", "image/png; mode=8bit", "image/jpeg", "application/pdf", "png", "jpeg", "pdf"),
  TRANSPARENT: oneOf("true", "false"),
  BGCOLOR: (v) => (/^0x[0-9A-Fa-f]{6}$/.test(v) ? null : "must look like 0xFFFFFF"),
  TILED: oneOf("true", "false"),
  DPI: int(36, 600),
  I: int(0, MAX_PIXELS),
  J: int(0, MAX_PIXELS),
  X: int(0, MAX_PIXELS),
  Y: int(0, MAX_PIXELS),
  INFO_FORMAT: oneOf("application/json", "text/xml", "text/plain", "application/vnd.ogc.gml"), // never text/html
  FEATURE_COUNT: int(1, 100),
  MAXFEATURES: int(1, MAX_WFS_FEATURES),
  COUNT: int(1, MAX_WFS_FEATURES),
  OUTPUTFORMAT: oneOf("application/json", "GeoJSON", "GML2", "GML3", "text/xml; subtype=gml/3.1.1", "text/xml; subtype=gml/2.1.2"),
  TEMPLATE: (v) => (/^[A-Za-z0-9 _.-]{1,64}$/.test(v) ? null : "must be a layout name"),
};
// GetPrint map-item parameters: MAP0:EXTENT, MAP0:SCALE, MAP0:ROTATION
const MAP_ITEM = /^MAP\d{1,2}:(EXTENT|SCALE|ROTATION)$/;
const MAP_ITEM_RULES: Record<string, Validator> = { EXTENT: bbox, SCALE: number, ROTATION: number };

export type BuildResult = { ok: true; url: URL } | { ok: false; status: 400 | 404; message: string };

/**
 * Turns the browser's query string into the upstream request, or explains why it is refused.
 * Unknown parameters are refused rather than dropped, so a probe is visible and not silently "working".
 */
export function buildUpstreamUrl(config: QgisProxyConfig | null, farmId: string, search: string): BuildResult {
  if (!config) return { ok: false, status: 404, message: "QGIS is not configured for this installation." };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(farmId)) {
    return { ok: false, status: 400, message: "Invalid farm." };
  }
  if (search.length > MAX_QUERY_LENGTH) return { ok: false, status: 400, message: "Query is too long." };

  const incoming = new URLSearchParams(search);
  const params = new Map<string, string>();
  for (const [rawKey, value] of incoming) {
    const key = rawKey.toUpperCase();
    if (params.has(key)) return { ok: false, status: 400, message: `Parameter ${key} is given twice.` };
    params.set(key, value);
  }
  if (!params.has("SERVICE") || !params.has("REQUEST")) {
    return { ok: false, status: 400, message: "SERVICE and REQUEST are required." };
  }

  for (const [key, value] of params) {
    const mapItem = MAP_ITEM.exec(key);
    const rule = mapItem ? MAP_ITEM_RULES[mapItem[1]!] : RULES[key];
    if (!rule) return { ok: false, status: 400, message: `Parameter ${key} is not allowed.` };
    if (/[\u0000-\u001f\u007f]/.test(value)) return { ok: false, status: 400, message: `Parameter ${key} has invalid characters.` };
    const problem = rule(value, params);
    if (problem) return { ok: false, status: 400, message: `Parameter ${key} ${problem}.` };
  }

  // A WFS feature dump must always be bounded.
  if (params.get("SERVICE")!.toUpperCase() === "WFS" && params.get("REQUEST")!.toLowerCase() === "getfeature") {
    if (!params.has("MAXFEATURES") && !params.has("COUNT")) params.set("MAXFEATURES", String(MAX_WFS_FEATURES));
  }

  const upstream = new URL(config.serverUrl);
  upstream.search = "";
  // The farm's project, chosen by the server from the session: there is no way to pass MAP from outside.
  upstream.searchParams.set("MAP", config.projectTemplate.replaceAll("{farmId}", farmId.toLowerCase()));
  for (const [key, value] of params) upstream.searchParams.set(key, value);
  return { ok: true, url: upstream };
}

