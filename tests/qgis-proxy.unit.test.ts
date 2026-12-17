import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { buildUpstreamUrl, readQgisConfig, type QgisProxyConfig } from "../lib/qgis/request";

const FARM = "24df0f0c-ffe5-45d4-9790-646a3b899c5c";
const OTHER = "11111111-2222-3333-4444-555555555555";
const config: QgisProxyConfig = { serverUrl: "http://qgis.internal:8080/ows/", projectTemplate: "/projects/{farmId}.qgs" };

function ok(search: string, farm = FARM) {
  const out = buildUpstreamUrl(config, farm, search);
  assert.equal(out.ok, true, out.ok ? "" : out.message);
  return out.ok ? out.url : new URL("http://unreachable");
}
function refused(search: string, farm = FARM): string {
  const out = buildUpstreamUrl(config, farm, search);
  assert.equal(out.ok, false, `expected refusal for ${search}`);
  return out.ok ? "" : out.message;
}

const MAP_QUERY = "SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=geofences,animals&STYLES=&CRS=EPSG:3857&BBOX=1,2,3,4&WIDTH=600&HEIGHT=400&FORMAT=image/png&TRANSPARENT=TRUE";

describe("QGIS config", () => {
  it("is off unless both values are set and the template names the farm", () => {
    assert.equal(readQgisConfig({}), null);
    assert.equal(readQgisConfig({ QGIS_SERVER_URL: "http://q/ows/" }), null);
    assert.equal(readQgisConfig({ QGIS_SERVER_URL: "http://q/ows/", QGIS_PROJECT_TEMPLATE: "/projects/shared.qgs" }), null, "one project for every farm is refused");
    assert.equal(readQgisConfig({ QGIS_SERVER_URL: "ftp://q/", QGIS_PROJECT_TEMPLATE: "/p/{farmId}.qgs" }), null);
    assert.equal(readQgisConfig({ QGIS_SERVER_URL: "not a url", QGIS_PROJECT_TEMPLATE: "/p/{farmId}.qgs" }), null);
    assert.deepEqual(readQgisConfig({ QGIS_SERVER_URL: " http://q/ows/ ", QGIS_PROJECT_TEMPLATE: "/p/{farmId}.qgs" }), { serverUrl: "http://q/ows/", projectTemplate: "/p/{farmId}.qgs" });
  });
  it("answers 404 when disabled", () => {
    const out = buildUpstreamUrl(null, FARM, MAP_QUERY);
    assert.equal(out.ok, false);
    if (!out.ok) assert.equal(out.status, 404);
  });
});

describe("QGIS request building", () => {
  it("passes a normal GetMap and pins MAP to the session's farm", () => {
    const url = ok(MAP_QUERY);
    assert.equal(url.origin + url.pathname, "http://qgis.internal:8080/ows/");
    assert.equal(url.searchParams.get("MAP"), `/projects/${FARM}.qgs`);
    assert.equal(url.searchParams.get("LAYERS"), "geofences,animals");
    assert.equal(url.searchParams.get("BBOX"), "1,2,3,4");
  });
  it("is case-insensitive about parameter names", () => {
    const url = ok("service=wms&request=GetMap&layers=animals&crs=EPSG:4326&bbox=0,0,1,1&width=10&height=10&format=image/png");
    assert.equal(url.searchParams.get("LAYERS"), "animals");
  });
  it("uses the farm id it is given, so two farms never share a project", () => {
    assert.equal(ok(MAP_QUERY, FARM).searchParams.get("MAP"), `/projects/${FARM}.qgs`);
    assert.equal(ok(MAP_QUERY, OTHER).searchParams.get("MAP"), `/projects/${OTHER}.qgs`);
  });
  it("cannot be steered to another project with MAP or a path trick", () => {
    assert.match(refused(`${MAP_QUERY}&MAP=/projects/${OTHER}.qgs`), /MAP is not allowed/);
    assert.match(refused(`${MAP_QUERY}&map=/etc/passwd`), /MAP is not allowed/);
    assert.match(refused(MAP_QUERY, "../../etc/passwd"), /Invalid farm/);
    assert.match(refused(MAP_QUERY, `${FARM}/../x`), /Invalid farm/);
  });
  it("refuses the same parameter twice, in any letter case (parameter pollution)", () => {
    assert.match(refused(`${MAP_QUERY}&WIDTH=900`), /given twice/);
    assert.match(refused(`${MAP_QUERY}&width=900`), /given twice/);
  });
  it("refuses every parameter that could read or run something it should not", () => {
    for (const extra of [
      "SLD=http://evil.example/x.sld", "SLD_BODY=%3CStyledLayerDescriptor/%3E", "FILTER=animals:1%3D1", "EXP_FILTER=1%3D1",
      "FILTER_GEOM=POINT(0 0)", "SELECTION=animals:1", "HIGHLIGHT_GEOM=POINT(0 0)", "FILE=/etc/passwd", "LAYERFONTFAMILY=x",
      "MAP0:LAYERS=animals", "ATLAS_PK=1", "REQUEST_BODY=x", "WITH_GEOMETRY=true",
    ]) {
      assert.match(refused(`${MAP_QUERY}&${extra}`), /not allowed/, extra);
    }
  });
  it("only allows the right requests for the right service", () => {
    assert.match(refused("SERVICE=WMS&REQUEST=GetFeature&TYPENAME=animals"), /REQUEST must be one of/);
    assert.match(refused("SERVICE=WFS&REQUEST=GetMap&LAYERS=animals"), /REQUEST must be one of/);
    assert.match(refused("SERVICE=WFS&REQUEST=Transaction"), /REQUEST must be one of/);
    assert.match(refused("SERVICE=WCS&REQUEST=GetCapabilities"), /SERVICE must be one of/);
    assert.match(refused("REQUEST=GetMap"), /SERVICE and REQUEST are required/);
    ok("SERVICE=WMS&REQUEST=GetCapabilities");
    ok("SERVICE=WFS&REQUEST=DescribeFeatureType&TYPENAME=animals");
  });
  it("only allows published layers", () => {
    assert.match(refused(MAP_QUERY.replace("geofences,animals", "geofences,secret")), /layer that is not published/);
    assert.match(refused(MAP_QUERY.replace("geofences,animals", "")), /LAYERS/);
    assert.match(refused(MAP_QUERY.replace("geofences,animals", "a,b,c,d,e,f,g,h,i,j,k")), /LAYERS/);
  });
  it("bounds render size and counts", () => {
    assert.match(refused(MAP_QUERY.replace("WIDTH=600", "WIDTH=9000")), /WIDTH/);
    assert.match(refused(MAP_QUERY.replace("WIDTH=600", "WIDTH=0")), /WIDTH/);
    assert.match(refused(MAP_QUERY.replace("WIDTH=600", "WIDTH=-5")), /WIDTH/);
    assert.match(refused(MAP_QUERY.replace("BBOX=1,2,3,4", "BBOX=1,2,3")), /BBOX/);
    assert.match(refused(MAP_QUERY.replace("BBOX=1,2,3,4", "BBOX=a,b,c,d")), /BBOX/);
    assert.match(refused(`SERVICE=WMS&REQUEST=GetFeatureInfo&QUERY_LAYERS=animals&LAYERS=animals&CRS=EPSG:4326&BBOX=0,0,1,1&WIDTH=10&HEIGHT=10&I=1&J=1&FEATURE_COUNT=5000`), /FEATURE_COUNT/);
  });
  it("never allows HTML back (script injection through feature info) or odd formats", () => {
    assert.match(refused("SERVICE=WMS&REQUEST=GetFeatureInfo&INFO_FORMAT=text/html&QUERY_LAYERS=animals"), /INFO_FORMAT/);
    assert.match(refused(MAP_QUERY.replace("image/png", "image/svg+xml")), /FORMAT/);
    assert.match(refused(MAP_QUERY.replace("EPSG:3857", "EPSG:3857;DROP")), /CRS/);
  });
  it("bounds WFS dumps even when the caller forgets to", () => {
    assert.equal(ok("SERVICE=WFS&REQUEST=GetFeature&TYPENAME=animals&OUTPUTFORMAT=application/json").searchParams.get("MAXFEATURES"), "5000");
    assert.equal(ok("SERVICE=WFS&REQUEST=GetFeature&TYPENAME=animals&MAXFEATURES=10").searchParams.get("MAXFEATURES"), "10");
    assert.match(refused("SERVICE=WFS&REQUEST=GetFeature&TYPENAME=animals&MAXFEATURES=500000"), /MAXFEATURES/);
  });
  it("supports GetPrint map-item parameters and nothing else with a MAPn: prefix", () => {
    const url = ok("SERVICE=WMS&VERSION=1.3.0&REQUEST=GetPrint&TEMPLATE=Farm map&FORMAT=pdf&LAYERS=geofences,animals&CRS=EPSG:3857&map0:EXTENT=1,2,3,4&map0:SCALE=5000");
    assert.equal(url.searchParams.get("MAP0:EXTENT"), "1,2,3,4");
    assert.match(refused("SERVICE=WMS&REQUEST=GetPrint&TEMPLATE=x&MAP0:LAYERS=animals"), /not allowed/);
    assert.match(refused("SERVICE=WMS&REQUEST=GetPrint&TEMPLATE=../../x"), /TEMPLATE/);
  });
  it("refuses control characters, oversized queries and a smuggled second query string", () => {
    assert.match(refused(`${MAP_QUERY}&TEMPLATE=a%0d%0aHost:evil`), /TEMPLATE|invalid characters/);
    assert.match(refused(`${MAP_QUERY}&X=${"1".repeat(5000)}`), /too long/);
    assert.match(refused(MAP_QUERY.replace("TRANSPARENT=TRUE", "TRANSPARENT=TRUE%26MAP%3D/x")), /TRANSPARENT/);
  });
  it("does not carry the configured server's own query string into the request", () => {
    const withQuery: QgisProxyConfig = { serverUrl: "http://q/ows/?MAP=/projects/other.qgs", projectTemplate: "/projects/{farmId}.qgs" };
    const out = buildUpstreamUrl(withQuery, FARM, MAP_QUERY);
    assert.equal(out.ok, true);
    if (out.ok) assert.deepEqual(out.url.searchParams.getAll("MAP"), [`/projects/${FARM}.qgs`]);
  });
});

describe("map overlay tile URL vs the proxy allowlist", () => {
  it("every tile request the map would make is accepted", async () => {
    const { qgisOverlayTileUrl } = await import("../lib/map/style");
    const template = qgisOverlayTileUrl(["geofences", "animals", "tracks", "alerts"])!;
    const filled = template.replace("{bbox-epsg-3857}", "1126000.5,660000.25,1140000,672000");
    ok(new URL(filled, "http://x").search);
  });
});
