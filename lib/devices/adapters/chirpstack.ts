import {
  AdapterError,
  asNumber,
  batteryPercent,
  firstDefined,
  isObject,
  type AdapterParse,
  type Json,
} from "@/lib/devices/adapters/types";

/**
 * ChirpStack v4 HTTP integration (JSON encoding). The event type arrives as `?event=`.
 *
 *  up        Uplink. A position is read from the decoded `object` (only present when the
 *            device profile has a codec that decodes your tracker's payload). Without a
 *            position the uplink still counts as a sign of life.
 *  status    Device status: `batteryLevel` (percent) and `margin`.
 *  location  Position from ChirpStack's geolocation solver: `location.latitude/longitude`.
 *  others    (join, ack, txack, log, integration, ...) are acknowledged and ignored.
 *
 * `deviceInfo.devEui` identifies the device; register that DevEUI as the hardware id.
 * The gateway's own position (`rxInfo[].location`) is NEVER used: it is where the antenna is,
 * not where the animal is.
 */
const LAT_NAMES = ["latitude", "lat"] as const;
const LNG_NAMES = ["longitude", "lng", "lon", "long"] as const;
const BATTERY_NAMES = ["batteryLevel", "battery", "batt", "bat"] as const;
const NESTED_POSITION_KEYS = ["gps", "location", "position", "coords"] as const;

function devEui(body: Json): string {
  const info = body.deviceInfo;
  const eui = isObject(info) ? info.devEui : undefined;
  if (typeof eui !== "string" || eui.trim() === "") throw new AdapterError("No deviceInfo.devEui in the event.");
  return eui;
}

/** Finds latitude/longitude in a codec object, at the top level or in a nested gps/location object. */
function findCoordinates(object: Json): { lat: unknown; lng: unknown; accuracy: unknown } | null {
  const sources: Json[] = [object];
  for (const key of NESTED_POSITION_KEYS) {
    const nested = object[key];
    if (isObject(nested)) sources.push(nested);
  }
  for (const source of sources) {
    const lat = firstDefined(source, LAT_NAMES);
    const lng = firstDefined(source, LNG_NAMES);
    if (lat !== undefined && lng !== undefined) {
      return { lat, lng, accuracy: firstDefined(source, ["accuracy", "acc", "hdop"]) };
    }
  }
  return null;
}

export function parseChirpstackEvent(event: string | null, body: unknown): AdapterParse {
  if (!isObject(body)) throw new AdapterError("Expected a JSON object from ChirpStack.");
  const type = (event ?? "").toLowerCase();

  switch (type) {
    case "up": {
      const hardwareId = devEui(body);
      const object = isObject(body.object) ? body.object : null;
      const battery = object ? batteryPercent(firstDefined(object, BATTERY_NAMES)) : null;
      const coords = object ? findCoordinates(object) : null;
      if (!coords) return { kind: "heartbeat", hardwareId, batteryLevel: battery };

      const fix: Json = { lat: coords.lat, lng: coords.lng };
      if (body.time !== undefined) fix.ts = body.time;
      const accuracy = asNumber(coords.accuracy);
      if (accuracy !== null && accuracy >= 0) fix.acc = accuracy;
      if (battery !== null) fix.battery = battery;
      return { kind: "fix", hardwareId, fix };
    }
    case "status": {
      const hardwareId = devEui(body);
      const unavailable = body.batteryLevelUnavailable === true;
      return { kind: "heartbeat", hardwareId, batteryLevel: unavailable ? null : batteryPercent(body.batteryLevel) };
    }
    case "location": {
      const hardwareId = devEui(body);
      const location = body.location;
      if (!isObject(location)) throw new AdapterError("No location in the event.");
      const fix: Json = { lat: location.latitude, lng: location.longitude };
      if (body.time !== undefined) fix.ts = body.time;
      const accuracy = asNumber(location.accuracy);
      if (accuracy !== null && accuracy >= 0) fix.acc = accuracy;
      return { kind: "fix", hardwareId, fix };
    }
    case "":
      throw new AdapterError("Missing ?event= parameter. Use ChirpStack's HTTP integration, which adds it.");
    default:
      return { kind: "ignored", reason: `ChirpStack event "${type}" is not used.` };
  }
}
