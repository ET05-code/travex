# Connecting trackers and sensors

Every tracker reports to one HTTPS endpoint with its own secret key. Travex decides
which farm and which animal the data belongs to from the key, never from what the
device claims.

## 1. Register the device

1. Sign in as an owner or manager and open **Devices**.
2. Enter the hardware address printed on the collar or box (a MAC, IMEI or any unique ID)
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
| 429 | Rate limit (60 requests burst, then 1 per second per device). Honour `Retry-After`. |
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

## What this does and does not cover

* **Covered:** HTTPS JSON from devices or gateways you control, per-device keys,
  batching, rate limiting, geofence alerts, online/offline detection (a device is offline
  after 15 minutes of silence).
* **Not built yet:** adapters for Traccar, ChirpStack/LoRaWAN, MQTT or vendor clouds. A gateway
  or small bridge script that forwards their messages to `/api/v1/ingest` works today.
* The rate limiter lives in server memory, so with several server instances each enforces its
  own limit. Put a shared limiter (for example Redis) in front before scaling out.
* Alerts follow the **newest** fix. A late buffered fix is stored in history but does not
  change alert state.
