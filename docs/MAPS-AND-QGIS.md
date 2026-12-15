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

## 2. QGIS Desktop on the Travex database

Tables of interest: `"Geofence"` (polygons), `"Sensor"."lastLocation"`, `"LocationHistory"."location"`
and `"GeofenceAlert"."location"`, all `EPSG:4326`.

**Important: QGIS connects to PostgreSQL directly and bypasses Travex's tenant checks.**
Everyone who can connect with a role that can read the base tables can read every farm.
Never hand customers or staff the application's database role.

Safe pattern: one read-only role per farm that can only see per-farm views.

```sql
-- run as a superuser, once per farm; replace the UUID literal (do not use a session variable)
CREATE ROLE qgis_farm_a LOGIN PASSWORD 'change-me' NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE SCHEMA qgis_farm_a AUTHORIZATION postgres;

CREATE VIEW qgis_farm_a.geofences AS
  SELECT "id", "name", "type", "isActive", "boundary"
  FROM public."Geofence" WHERE "farmId" = '00000000-0000-0000-0000-000000000000';

CREATE VIEW qgis_farm_a.animals AS
  SELECT l."id", l."tagNumber", l."name", l."species", s."batteryLevel", s."lastPingAt", s."lastLocation"
  FROM public."Livestock" l JOIN public."Sensor" s ON s."id" = l."sensorId"
  WHERE l."farmId" = '00000000-0000-0000-0000-000000000000';

CREATE VIEW qgis_farm_a.tracks AS
  SELECT h."id", l."tagNumber", h."recordedAt", h."location"
  FROM public."LocationHistory" h JOIN public."Livestock" l ON l."id" = h."livestockId"
  WHERE h."farmId" = '00000000-0000-0000-0000-000000000000';

GRANT USAGE ON SCHEMA qgis_farm_a TO qgis_farm_a;
GRANT SELECT ON ALL TABLES IN SCHEMA qgis_farm_a TO qgis_farm_a;
-- public stays on the path only so the PostGIS functions and geometry type resolve.
-- The role has no privileges on any table in public (tested below).
ALTER ROLE qgis_farm_a SET search_path = qgis_farm_a, public;
```

Test it before trusting it. Connected as that role, `SELECT * FROM animals` must return only that
farm's animals, and `SELECT * FROM public."Farm"` (also `"User"`, `"Session"`, `"Sensor"`, `"Livestock"`)
must fail with "permission denied". This was checked against PostgreSQL 16 + PostGIS 3.4 while building
this guide. Views run with the owner's rights, which is what makes this work, so never grant the
role the base tables or `CREATE` rights. If your cluster is older than PostgreSQL 15, also run
`REVOKE CREATE ON SCHEMA public FROM PUBLIC`.

In QGIS: *Layer → Add Layer → Add PostGIS Layers*, host/port/database, the farm role, tick
"Also list tables with no geometry" off. Put the password in the QGIS authentication store.
Editing fences in QGIS needs a separate write path; the views above are read-only on purpose.
Edit fences in the Travex app (the app validates polygons and recomputes alerts).

Not yet done: a script that provisions these roles and views automatically, and row-level security
as an alternative. A "settable session variable" approach is **not** safe, as the client can change it.

## 3. QGIS Server

Run QGIS Server (`qgis/qgis-server` image) against a `.qgz` project that uses a farm's read-only role.
Never expose it directly: put it behind a Travex route handler or a reverse proxy that checks the
session cookie and maps the user to *their* farm's project. Publish WMS/WFS/WMTS and, if wanted, an
Atlas/print layout to produce a PDF map of the herd. This is optional and is not wired into the app yet.
