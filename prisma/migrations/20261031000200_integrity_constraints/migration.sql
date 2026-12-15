-- Integrity constraints that Prisma's schema language cannot express.
-- Prisma ignores CHECK constraints when diffing, so these never cause drift.
--
-- SQL semantics: a CHECK passes when its expression is NULL, so nullable
-- columns (batteryLevel, lastLocation, accuracyMeters, speedKmh) are only
-- validated when they actually hold a value.

-- Farm: slug is a URL-safe tenant identifier, country is an upper-case ISO alpha-2 code.
ALTER TABLE "Farm"
  ADD CONSTRAINT "Farm_slug_format_chk"
    CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  ADD CONSTRAINT "Farm_country_format_chk"
    CHECK ("country" ~ '^[A-Z]{2}$');

-- Sensor: canonical MAC (AA:BB:CC:DD:EE:FF), battery percentage, sane coordinates.
-- geometry(Point,4326) fixes the SRID but NOT the coordinate range, so enforce it.
ALTER TABLE "Sensor"
  ADD CONSTRAINT "Sensor_macAddress_format_chk"
    CHECK ("macAddress" ~ '^([0-9A-F]{2}:){5}[0-9A-F]{2}$'),
  ADD CONSTRAINT "Sensor_batteryLevel_range_chk"
    CHECK ("batteryLevel" BETWEEN 0 AND 100),
  ADD CONSTRAINT "Sensor_lastLocation_range_chk"
    CHECK (ST_X("lastLocation") BETWEEN -180 AND 180 AND ST_Y("lastLocation") BETWEEN -90 AND 90);

-- LocationHistory: coordinates inside WGS 84 bounds, non-negative measurements.
ALTER TABLE "LocationHistory"
  ADD CONSTRAINT "LocationHistory_location_range_chk"
    CHECK (ST_X("location") BETWEEN -180 AND 180 AND ST_Y("location") BETWEEN -90 AND 90),
  ADD CONSTRAINT "LocationHistory_accuracyMeters_chk"
    CHECK ("accuracyMeters" >= 0),
  ADD CONSTRAINT "LocationHistory_speedKmh_chk"
    CHECK ("speedKmh" >= 0);

-- Geofence: reject self-intersecting or empty polygons at write time, so a
-- broken fence can never silently produce wrong containment results.
ALTER TABLE "Geofence"
  ADD CONSTRAINT "Geofence_boundary_valid_chk"
    CHECK (ST_IsValid("boundary") AND NOT ST_IsEmpty("boundary"));
