# Maps and QGIS

Travex uses three map roles. Each does the job it is best at.

| Role | Tool | Used for |
|---|---|---|
| Live operations map | MapLibre GL JS in the dashboard | Live positions, alerts, drawing fences |
| Analysis and cartography | QGIS Desktop on the PostGIS database | Terrain, pasture planning, printed maps, bulk fence editing |
| Published layers (optional) | QGIS Server | WMS/WFS/WMTS and PDF map layouts for other systems |

## 1. Basemap for the live map

The default is darkened OpenStreetMap raster tiles. The public OSM tile server is meant for light
use; before real customers, pick one of:

* a hosted tile provider (set `NEXT_PUBLIC_MAP_STYLE_URL` or `NEXT_PUBLIC_MAP_TILES_URL`);
* **tiles rendered in QGIS** for your region: *Processing → Raster tools → Generate XYZ tiles (Directory)*
  from a styled project (satellite imagery, your own farm boundaries, terrain). Serve the folder
  from any static host and set `NEXT_PUBLIC_MAP_TILES_URL="https://tiles.example.com/{z}/{x}/{y}.png"`.
  This also gives an offline or low-bandwidth basemap.
* QGIS Server WMTS, same variable.

Respect each imagery provider's licence and set `NEXT_PUBLIC_MAP_ATTRIBUTION` accordingly.

## 2. QGIS on the Travex database: one locked-down role per farm

QGIS connects to PostgreSQL directly, so it bypasses Travex's tenant checks. Anyone holding a role that can
read the base tables can read **every** farm. Never give customers or staff the application's database role.

Travex provisions a separate login per farm. Nothing is hand-written SQL any more:

```bash
npm run qgis:provision -- create <farm-id | owner-email>     # prints the password ONCE
npm run qgis:provision -- create <farm-id> --rotate-password
npm run qgis:provision -- revoke <farm-id>                   # drops the role, schema and views
npm run qgis:provision -- list
```

(Set `QGIS_ADMIN_DATABASE_URL` to a role that may CREATE ROLE if the app's own role cannot.)

What it creates for farm `F` (everything named `qgis_<uuid without dashes>`):

* a role with `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT CONNECTION LIMIT 8`, read-only by default
  (`default_transaction_read_only = on`), `statement_timeout = 30s`, and no privilege on any table in `public`;
* a schema with four views of that farm only: `geofences`, `animals` (with a computed `online`), `tracks`, `alerts`.
  Each view has the farm's UUID written into it as a literal, so there is no session variable a client could change.

### Correction to an earlier version of this guide

The first version of this document gave plain views and said they were "tested for isolation". That was incomplete.
Plain views returned the right rows, but a role could still **observe other farms' rows** by running a function
with a very low `COST` in a query over the view: PostgreSQL may evaluate a user function on rows *before* the
view's `WHERE` filters them. In the test, a role for a farm with 6 animals saw all 145 animals of every farm in the
function's input, while its own query still returned only 6.

The fix is `WITH (security_barrier = true)` on every view, which is what the provisioning code now does. A regression
test signs in as the provisioned role, tries exactly that attack and fails if it sees a single foreign row
(`tests/qgis.integration.test.ts`); removing the barrier makes two tests fail. If you created views by hand from the
old SQL, drop them and run `npm run qgis:provision -- create <farm-id>`.

### Connecting QGIS Desktop

Use a PostgreSQL *service* entry so no password lives in a project file. In `pg_service.conf`:

```ini
[travex_farm]
host=db.example.com
port=5432
dbname=travex
user=qgis_<uuid without dashes>
password=<printed once by qgis:provision>
```

Then *Layer → Add Layer → Add PostGIS Layers → New* and enter only the service name. The views are read-only on
purpose: edit fences in the Travex app, which validates polygons and recomputes alerts.

## 3. A ready-made farm project and QGIS Server

`scripts/qgis/make_project.py` builds a styled project (fences by type, animals online/offline with tag labels,
alerts, tracks, an A4 layout named "Farm map") that refers to the database **only by service name**:

```bash
QT_QPA_PLATFORM=offscreen /usr/bin/python3.12 scripts/qgis/make_project.py \
  --farm-id <uuid> --service travex_farm --out /srv/qgis/projects/<uuid>.qgs \
  [--basemap-xyz https://tile.example.com/{z}/{x}/{y}.png] [--public-url https://maps.example.com/ows]
```

PyQGIS needs the interpreter your QGIS packages were built for (on Ubuntu 24.04 that is `python3.12`, not a newer
default). Publishing is read-only: WFS transactions are refused by QGIS (`No capabilities to do WFS changes`).

Run QGIS Server (the `qgis/qgis-server` image or `qgis-server` package) with the project directory mounted and the
same `pg_service.conf` available (`PGSERVICEFILE`). **Do not expose it to the internet.** Reach it only through the
Travex proxy below.

### The authenticated proxy: `/api/qgis`

```bash
QGIS_SERVER_URL="http://qgis:8080/ows/"
QGIS_PROJECT_TEMPLATE="/srv/qgis/projects/{farmId}.qgs"   # must contain {farmId}
```

* The farm comes from the session cookie. `MAP=` is set by Travex; a request that supplies its own `MAP` is refused.
* Only `GET`; only WMS (`GetCapabilities, GetMap, GetFeatureInfo, GetLegendGraphic, GetPrint`) and WFS
  (`GetCapabilities, DescribeFeatureType, GetFeature`). Anything else is refused, not ignored: `SLD`, `SLD_BODY`,
  `FILTER`, `SELECTION`, `FILE`, WFS-T and `INFO_FORMAT=text/html` all return 400.
* Render sizes, feature counts and response size (25 MB) are capped; `GetFeature` is always bounded.
* Redirects are not followed; cookies and credentials are never forwarded; responses are `private, no-store` with
  `nosniff` and a `sandbox` CSP, and any content type other than PNG/JPEG/PDF/JSON/XML/text is served as an opaque
  download.
* 120 requests burst, 20/s sustained, per user (shared PostgreSQL limiter).
* The proxy and the per-farm database role are two independent locks: a bug in one does not open the other.

Two separate protections also exist for the data itself: even if the proxy were bypassed, the project's database
role can only read its own farm (section 2).

### Showing QGIS layers on the live map

```bash
NEXT_PUBLIC_QGIS_OVERLAY_LAYERS="geofences,tracks,alerts"
```

QGIS Server renders these as 256 px tiles through `/api/qgis` and the map draws them under the live markers.
Leave `animals` out: QGIS draws its labels per tile, so they are cut off at tile edges, and the live map already
draws animals itself.

Note: `NEXT_PUBLIC_*` values reach the browser only when written as `process.env.NEXT_PUBLIC_NAME`. An earlier
version passed the whole `process.env` object around, so **none of the `NEXT_PUBLIC_MAP_*` settings took effect in
the browser**. That is fixed and a test guards it.

### Tested, and not tested

Tested here: provisioning against PostgreSQL 16 + PostGIS 3.4; project generation with QGIS 3.34; real QGIS Server
answering `GetCapabilities`, `GetMap` (PNG with drawn pixels), WFS `GetFeature` (only the farm's own animals),
`GetFeatureInfo`, `GetPrint` (PDF) through the proxy; a refused write; the overlay in a real browser.
Not tested: the `qgis/qgis-server` container with a web server in front (the tests use QGIS's own development
server, which treats `MAP` the same way), other QGIS versions, and any real imagery provider.
