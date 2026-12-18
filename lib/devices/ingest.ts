import { recordLocation, recordLocationBatch } from "@/lib/spatial/locations";
import type { Db } from "@/lib/spatial/geo";
import type { AuthenticatedDevice } from "@/lib/devices/registry";
import type { ParsedPayload } from "@/lib/devices/payload";

export interface IngestSummary {
  received: number;
  stored: number;
  duplicates: number;
  /** The device is not on an animal yet, so its fixes were not stored. */
  unassigned: number;
  rejected: Array<{ index: number; reason: string }>;
  alertsOpened: number;
  alertsResolved: number;
}

/**
 * Applies parsed fixes for one authenticated device. The farm and sensor come
 * from the device record, never from the payload. Fixes arrive oldest-first,
 * so the newest one decides the "latest position" and the alerts.
 */
export async function ingestFixes(
  db: Db,
  device: AuthenticatedDevice,
  parsed: ParsedPayload,
): Promise<IngestSummary> {
  const summary: IngestSummary = {
    received: parsed.fixes.length + parsed.rejected.length,
    stored: 0,
    duplicates: 0,
    unassigned: 0,
    rejected: [...parsed.rejected],
    alertsOpened: 0,
    alertsResolved: 0,
  };

  // Many fixes at once (a tracker that buffered while offline): one statement for the lot. If that fails for any
  // reason, fall back to storing them one by one so a single bad fix cannot take the rest down with it.
  if (parsed.fixes.length > 1) {
    try {
      const batch = await recordLocationBatch(db, device.farmId, device.sensorId, parsed.fixes.map(({ fix }) => ({
        recordedAt: fix.recordedAt, lng: fix.lng, lat: fix.lat,
        accuracyMeters: fix.accuracyMeters, speedKmh: fix.speedKmh, batteryLevel: fix.batteryLevel,
      })));
      if (batch.unassigned) summary.unassigned = parsed.fixes.length;
      else {
        summary.stored = batch.inserted;
        summary.duplicates = batch.duplicates;
      }
      summary.alertsOpened = batch.alertsOpened;
      summary.alertsResolved = batch.alertsResolved;
      summary.rejected.sort((a, b) => a.index - b.index);
      return summary;
    } catch (error) {
      console.error("ingest: batch failed, retrying one by one", { sensorId: device.sensorId, error });
    }
  }

  for (const { index, fix } of parsed.fixes) {
    try {
      const result = await recordLocation(db, device.farmId, {
        sensorId: device.sensorId,
        recordedAt: fix.recordedAt,
        lng: fix.lng,
        lat: fix.lat,
        accuracyMeters: fix.accuracyMeters,
        speedKmh: fix.speedKmh,
        batteryLevel: fix.batteryLevel,
      });
      if (result.status === "inserted") summary.stored += 1;
      else if (result.status === "duplicate") summary.duplicates += 1;
      else summary.unassigned += 1;
      summary.alertsOpened += result.alertsOpened;
      summary.alertsResolved += result.alertsResolved;
    } catch (error) {
      console.error("ingest: fix failed", { sensorId: device.sensorId, index, error });
      summary.rejected.push({ index, reason: "Could not be stored." });
    }
  }
  summary.rejected.sort((a, b) => a.index - b.index);
  return summary;
}
