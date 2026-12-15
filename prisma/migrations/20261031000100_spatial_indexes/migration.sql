-- Spatial (GiST) indexes
--
-- A GiST index over a PostGIS geometry stores each shape's bounding box in a
-- balanced R-tree, so "what is inside / near / intersecting this area?" is
-- answered by walking a few index pages instead of scanning the table.
--
-- Index names and definitions match what the Prisma schema declares via
-- `@@index([...], type: Gist, map: "...")`. Keep them identical, otherwise the
-- next `prisma migrate dev` reports drift and tries to drop/recreate them.
--
-- NOTE: these run inside a transaction, which is fine while the tables are
-- empty. On a large, live LocationHistory table create the index in its own
-- migration file containing ONLY:
--   CREATE INDEX CONCURRENTLY "LocationHistory_location_gist_idx"
--     ON "LocationHistory" USING GIST ("location")
-- (CONCURRENTLY cannot run inside a transaction block.)

-- Latest known position per sensor. Serves the command-map viewport query:
--   WHERE "lastLocation" && ST_MakeEnvelope(west, south, east, north, 4326)
-- CreateIndex
CREATE INDEX "Sensor_lastLocation_gist_idx" ON "Sensor" USING GIST ("lastLocation");

-- Every historical GPS fix. Serves "which animals were inside this area?"
-- (ST_Intersects / ST_Within / && against a polygon or envelope).
-- CreateIndex
CREATE INDEX "LocationHistory_location_gist_idx" ON "LocationHistory" USING GIST ("location");

-- Fence polygons. Serves breach evaluation for each incoming ping:
--   WHERE ST_Covers("boundary", <ping point>)
-- CreateIndex
CREATE INDEX "Geofence_boundary_gist_idx" ON "Geofence" USING GIST ("boundary");
