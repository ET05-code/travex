# Connecting trackers and sensors

Every tracker reports to one HTTPS endpoint with its own secret key. Travex decides
which farm and which animal the data belongs to from the key, never from what the
device claims.

## 1. Register the device

1. Sign in as an owner or manager and open **Devices**.
2. Enter the hardware ID printed on the collar or box: a MAC, a LoRaWAN DevEUI, an IMEI or any unique ID of 4 to 32 letters, digits and `._:-`
   and press **Register**.
3. Copy the key shown (`tvx_live_…`). It is shown **once**; Travex stores only a hash.
   If it is lost, use **Rotate key**; the old key stops working at once.
4. Assign the device to an animal (Devices page, or when adding the animal).
   A device that is not on an animal still reports battery and last position,
   but its fixes are not saved to history.

## 2. Send a fix

```bash
curl -X POST https://YOUR-DOMAIN/api/v1/ingest \
  -H "Authorization: Bearer tvx_live_XXXXXXXX" \
  -H "Content-Type: application/json" \
  -d '{"lat": 5.9631, "lng": 10.1498, "battery": 87}'
```

`GET /api/v1/ingest` returns the server time and is a safe connectivity check.
The key can instead be sent as `X-Device-Key: tvx_live_…`.

### Payload

One fix, `{"fixes": [ … ]}`, or a bare array. Up to 500 fixes and 512 KB per request,
so a device that buffered while out of coverage can upload everything at once.

| Field | Accepted names | Notes |
|---|---|---|
| latitude | `lat`, `latitude` | −90 to 90 |
| longitude | `lng`, `lon`, `long`, `longitude` | −180 to 180 |
| time | `ts`, `timestamp`, `time`, `recordedAt` | epoch seconds, epoch milliseconds, or ISO 8601. If missing, the server clock is used. Not more than 5 minutes in the future or 30 days old. |
| accuracy (m) | `acc`, `accuracy`, `accuracyMeters` | optional |
| speed (km/h) | `speed`, `speedKmh`, `speed_kmh` | optional |
| battery (%) | `battery`, `batt`, `batteryLevel` | 0 to 100, optional |

Exactly (0, 0) is rejected as "no GPS fix". Sending the same fix twice is harmless.

### Responses

| Status | Meaning |
|---|---|
| 200 | Processed. Body lists `stored`, `duplicates`, `unassigned`, `rejected` (per fix, with a reason), `alertsOpened`, `alertsResolved`. |
| 400 | Body is not valid JSON or has no usable fix shape. |
| 401 | Unknown, rotated or retired key. Stop retrying; re-provision the device. |
| 413 | Body over 512 KB. Split it. |
| 422 | Every fix in the request was rejected. |
| 429 | Rate limit (60 requests burst, then 1 per second per device; shared across server instances). Honour `Retry-After`. |
| 500 | Server error. Retry with back-off; fixes are idempotent. |

## 3. Examples

**Python**
```python
import requests, time
requests.post("https://YOUR-DOMAIN/api/v1/ingest",
  headers={"Authorization": "Bearer tvx_live_XXXX"},
  json={"fixes": [{"ts": int(time.time()), "lat": 5.9631, "lng": 10.1498, "battery": 87}]},
  timeout=15).raise_for_status()
```

**ESP32 (Arduino, WiFiClientSecure + HTTPClient)**
```cpp
HTTPClient http;
http.begin(client, "https://YOUR-DOMAIN/api/v1/ingest");
http.addHeader("Authorization", "Bearer tvx_live_XXXX");
http.addHeader("Content-Type", "application/json");
String body = String("{\"lat\":") + String(lat, 6) + ",\"lng\":" + String(lng, 6) +
              ",\"battery\":" + battery + "}";
int code = http.POST(body);   // 200 = stored
http.end();
```
Use the server's root certificate (or the CA bundle) for TLS; do not disable verification.
For a cellular module, send the same JSON through its HTTP/AT command stack.

## 4. Try it without hardware

```bash
npm run simulate -- --email you@example.com          # moves the sample herd
npm run simulate -- --key tvx_live_XXXX --lat 5.96 --lng 10.15   # one real registered device
npm run simulate -- --email you@example.com --escape # animals drift out of their fence
```
The `--email` mode only touches collars whose model is "Demo Collar" (the sample herd)
and rotates their keys. Real devices are never altered.

## 5. Bridges: Traccar and ChirpStack (LoRaWAN)

If you already run a Traccar server or a ChirpStack network, connect it once instead of configuring every tracker.

1. **Devices → Bridges**, choose the bridge, name it, **Create connection**. Copy the key (`tvx_gw_…`); it is shown once.
2. **Register each tracker first** (Devices page), using the ID the bridge reports: Traccar's *identifier* (usually the
   IMEI) or ChirpStack's **DevEUI**. IDs are matched per farm, case-insensitively, and MAC-like IDs are normalised
   (`aa-bb-cc-dd-ee-ff` equals `AA:BB:CC:DD:EE:FF`). An ID that is not registered is acknowledged with
   `200 unknown_device` and dropped, so the bridge does not retry forever.
3. Paste the generated snippet into the bridge.

| Bridge | Endpoint | Auth |
|---|---|---|
| Traccar (`forward.type=json`, also URL-style GET) | `POST/GET /api/v1/adapters/traccar` | `Authorization: Bearer tvx_gw_…` (or `X-Gateway-Key`) |
| ChirpStack v4 HTTP integration | `POST /api/v1/adapters/chirpstack` | same header; or `?key=tvx_gw_…` |

Things to know:

* A key only works on its own bridge's endpoint (a ChirpStack key on the Traccar endpoint is `401`), and only for its farm.
* **Header versus `?key=`:** URLs end up in access logs, so use the header whenever the bridge allows it. I could not
  confirm from documentation that ChirpStack's HTTP integration can set custom headers, which is why the query-string
  form exists. Check your ChirpStack version; revoke and re-create the key if it ever appears in a log you do not control.
* Traccar reports speed in **knots**; Travex converts to km/h. Positions marked `valid: false` are ignored.
* ChirpStack: `up` events produce a position only if your device profile's codec decodes coordinates (top-level
  `latitude/longitude` or a nested `gps`/`location`/`position`/`coords` object); the **gateway's** own location is never
  used as the animal's. `status` events update battery. `location` events are used when present. Other events are ignored.
* Success is `200` even when a record is ignored, unknown or a duplicate (the body says which), so bridges stop retrying.
  Unreadable bodies are `400`, bad key `401`, rate limit `429` (300 burst, 30/s per bridge), body over 1 MB `413`.
* Keys are revoked from the same panel; the bridge then gets `401` immediately.

Tested with simulated requests built from the documented payload shapes, through the real endpoints, database and
browser. **Not tested against a running Traccar or ChirpStack server.** Expect to adjust field names on first contact.

## What this does and does not cover

* **Covered:** HTTPS JSON from devices or gateways you control, per-device keys, Traccar and ChirpStack bridges,
  batching, shared rate limiting, geofence alerts, online/offline detection (a device is offline after 15 minutes of silence).
* **Not built yet:** MQTT, TTN/other LoRaWAN network servers, and vendor clouds. A small bridge script that forwards
  their messages to `/api/v1/ingest` works today.
* **Rate limits** are stored in PostgreSQL (one atomic statement per request), so every server instance shares them.
  Set `RATE_LIMIT_STORE=memory` to keep them per process (single instance, or local work). The same limiter also
  protects sign-in (8 attempts, then one more every 112 s per account) and the QGIS proxy.
* Alerts follow the **newest** fix. A late buffered fix is stored in history but does not
  change alert state.
