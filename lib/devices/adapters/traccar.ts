import {
  AdapterError,
  KNOTS_TO_KMH,
  asNumber,
  batteryPercent,
  firstDefined,
  isObject,
  type AdapterParse,
  type Json,
} from "@/lib/devices/adapters/types";

/**
 * Traccar position forwarding (`forward.type=json`, or the default URL type).
 *
 * JSON body:   { "position": { latitude, longitude, fixTime, speed, accuracy, valid,
 *                              attributes: { batteryLevel } },
 *                "device":   { uniqueId, name, ... } }
 * URL type:    ?id={uniqueId}&lat={latitude}&lon={longitude}&timestamp={fixTime}&speed={speed}...
 *
 * Traccar reports speed in KNOTS (always), converted here to km/h.
 * The device is identified by Traccar's `uniqueId`; register that same value as the
 * device's hardware id in Travex.
 */
export function parseTraccarJson(body: unknown): AdapterParse {
  if (!isObject(body)) throw new AdapterError("Expected a JSON object from Traccar.");
  const device = body.device;
  const position = body.position;

  // Event forwarding sends { event, position, device }; an event with no position carries nothing we store.
  if (!isObject(position)) {
    if (isObject(body.event)) return { kind: "ignored", reason: "Traccar event without a position." };
    throw new AdapterError("No position in the request. Use position forwarding with forward.type=json.");
  }
  if (!isObject(device) || typeof device.uniqueId !== "string" || device.uniqueId.trim() === "") {
    throw new AdapterError("No device.uniqueId in the request.");
  }
  const hardwareId = device.uniqueId;

  if (position.valid === false) return { kind: "ignored", reason: "Traccar marked the position invalid (no GPS fix)." };

  const attributes = isObject(position.attributes) ? position.attributes : {};
  return {
    kind: "fix",
    hardwareId,
    fix: buildFix({
      lat: position.latitude,
      lng: position.longitude,
      time: firstDefined(position, ["fixTime", "deviceTime", "serverTime"]),
      speedKnots: position.speed,
      accuracy: position.accuracy,
      battery: attributes.batteryLevel,
    }),
  };
}

export function parseTraccarQuery(query: URLSearchParams): AdapterParse {
  const get = (...names: string[]): string | undefined => {
    for (const name of names) {
      const value = query.get(name);
      if (value !== null && value !== "") return value;
    }
    return undefined;
  };
  const hardwareId = get("uniqueId", "id");
  if (!hardwareId) throw new AdapterError("No id or uniqueId parameter in the request.");
  if (get("valid") === "false") return { kind: "ignored", reason: "Traccar marked the position invalid (no GPS fix)." };

  return {
    kind: "fix",
    hardwareId,
    fix: buildFix({
      lat: get("lat", "latitude"),
      lng: get("lon", "lng", "longitude"),
      time: get("fixTime", "timestamp", "deviceTime"),
      speedKnots: get("speed"),
      accuracy: get("accuracy", "hdop"),
      battery: get("batteryLevel", "batt"),
    }),
  };
}

function buildFix(input: {
  lat: unknown;
  lng: unknown;
  time: unknown;
  speedKnots: unknown;
  accuracy: unknown;
  battery: unknown;
}): Json {
  const fix: Json = { lat: input.lat, lng: input.lng };
  if (input.time !== undefined) fix.ts = input.time;
  const knots = asNumber(input.speedKnots);
  if (knots !== null) fix.speed = Math.round(knots * KNOTS_TO_KMH * 10) / 10;
  const accuracy = asNumber(input.accuracy);
  if (accuracy !== null && accuracy >= 0) fix.acc = accuracy;
  const battery = batteryPercent(input.battery);
  if (battery !== null) fix.battery = battery;
  return fix;
}
