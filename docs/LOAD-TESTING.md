# Load testing and capacity

A practice dataset generator and a load-test script, plus what they found.

```bash
npm run load:dataset -- --tier medium        # 10 farms x 500 animals x 7 days  (3.4 million fixes, about 2 minutes)
npm run build && npm run start               # measure a production build, never `next dev`
npm run load:test -- --url http://localhost:3000 --seconds 10 --out results.json
npm run load:dataset -- --purge              # remove the practice farms
```

Tiers: `tiny`, `small` (3 x 100 x 3 days), `medium`, `large` (20 x 2000 x 7 days, about 27 million fixes, needs roughly 5 GB). Options: `--farms --animals --days --interval --fences --first`. Sign in to any farm with `practice-0@example.test` (farm number in the address) and password `Practice-demo-1`.

**Local databases only.** The device keys are predictable (so the load test needs no key file); the generator refuses to run against a non-local host or with `NODE_ENV=production`.

Parts of the test can be run alone: `--only ingest,batch,rate,map,fence`.

## What it found

Measured on one 2-vCPU, 8 GB virtual machine that ran the Node server, PostgreSQL 16 with PostGIS **and** the load generator together, against a production build, with 10 practice farms (5,000 animals, 3.4 million stored fixes). The server talked to the database through Prisma's JavaScript driver path, which differs from the Rust query engine used on a normal install, so treat every number as indicative and re-run on your own hardware.

| Test | Result |
|---|---|
| One fix per request, 8 to 32 at once | about **175 to 185 fixes/s**, p50 44 ms at 8 concurrent, 170 ms at 32 |
| 50 buffered fixes per request | about **9,400 fixes/s**, p50 20 ms (4 at once) |
| 500 buffered fixes per request | about **34,000 to 37,000 fixes/s**, p50 56 to 105 ms |
| One device hammering the endpoint | 64 accepted (burst of 60, plus refill), then `429` with `Retry-After`; the limiter holds |
| Map snapshot, 500-animal farm | 18 ms alone, about 85 requests/s at most, 112 KB each |
| Map snapshot, **5,000**-animal farm | 117 ms alone, about 14 requests/s at most, **453 KB each** |
| Animal trail, 24 h / 7 days | 500-animal farm (7 days of history): 123 to 179 requests/s, p95 62 to 94 ms. 5,000-animal farm (2 days of history): 42 to 45 requests/s, p95 about 250 ms |
| Fence check per fix | 0.8 ms with 1 fence, 1.1 ms with 500, 1.7 ms with 2,000 |
| Storage | about 380 bytes per stored fix including indexes (0.59 GB of table plus 1.0 GB of indexes for 4.2 million fixes) |

### The first bottleneck, and what was done about it

Buffered batches were the weak spot: a batch of 500 took **2 to 4.4 seconds** and the server managed only about 1,000 fixes/s, because every fix cost three or four separate database round trips. A tracker that buffers overnight and sends everything on reconnect could time out. Batches are now stored with **one SQL statement per request** and the alert check runs once, for the newest fix. Same test, same machine:

| 500 fixes per request | before | after |
|---|---|---|
| fixes per second | 908 to 997 | **34,171 to 37,412** |
| p50 latency | 1.9 to 4.4 s | **56 to 105 ms** |

A parity test (`tests/batch-ingest.integration.test.ts`) feeds identical data through the old one-by-one path and the new one and requires the same history, the same sensor state and the same alerts. One difference is deliberate: within a single batch, alert counts in the response are the net change (a fence left and re-entered inside one batch reports no alert).

### What limits the rest

* **Single-fix ingest is limited by one Node process.** During the run the server sat at about 90 to 100 % of one core while PostgreSQL was mostly idle. State is in the database (including the rate limiter), so you can run several server processes behind a load balancer; this machine had only two cores, shared with the database and the load generator, so it could not demonstrate that scaling and it has not been measured.
  Rough meaning of 180 fixes/s: about 10,000 trackers reporting once a minute from one core, if they report one fix at a time. Trackers that batch (every 5 to 15 minutes, 5 to 15 fixes each) cost far less.
* **The map snapshot sends every animal every 5 seconds to every open tab.** Cost grows with herd size and with the number of viewers: about 425 open tabs on a 500-animal farm, about 70 on a 5,000-animal farm, per server process. The next steps, in order of payoff: cache the snapshot per farm for 2 to 3 seconds (everyone watching one farm shares one query); send only what changed since the last poll; only send animals inside the map's viewport.
* **History grows forever.** 4 million fixes take 1.6 GB. At one fix per animal per 15 minutes, 1,000 animals add about 35 million rows (roughly 13 GB) a year. Decide a retention rule (for example, thin fixes older than 90 days to one per hour) before that matters. Past roughly 100 million rows, partition `LocationHistory` by month. Indexes are 63 % of the history's size. The spatial (GiST) index on `location` is only needed for area queries from QGIS; the app itself does not use it. Creating the 5,000-animal practice farm was much slower per row than the 500-animal farms (173 s for 0.96 million rows against about 10 s for 0.34 million), and that index is the main suspect, but this was not isolated or measured separately.
* **Fence checks are cheap** (about a millisecond even with thousands of fences) because they only look at one farm's fences. A farm with tens of thousands of fences would need a different query.

### What this test cannot tell you

Real hardware (GPS fixes arrive late, duplicated and in bursts), a real network, real TLS and a reverse proxy, and your actual database server. Treat the relative results (batch vs single, snapshot vs herd size) as reliable, and the absolute numbers as a floor to compare against on your own machine.
