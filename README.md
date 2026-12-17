# Travex

Multi-tenant livestock tracking and geofencing. Next.js 15 (App Router) · TypeScript · Prisma + PostgreSQL/PostGIS · MapLibre GL.

* Accounts, sessions and per-farm data isolation (every query is scoped to the signed-in farm).
* **Command Map**: live herd positions, status colours, trails, alert pulses, draw-your-own fences.
* **Devices**: register trackers, one-time secret keys, assign to animals, rotate or retire.
* **Ingestion API**: `POST /api/v1/ingest`, plus **Traccar** and **ChirpStack (LoRaWAN)** bridges, see [docs/DEVICE-INTEGRATION.md](docs/DEVICE-INTEGRATION.md).
* **Team**: invite people by one-time link, roles owner / admin / manager / viewer (Tenant Settings).
* **Geofences and alerts**: persistent alert history with repeat counts.
* **QGIS**: per-farm locked-down database roles, a project generator, and an authenticated QGIS Server proxy; see [docs/MAPS-AND-QGIS.md](docs/MAPS-AND-QGIS.md).

## Run it locally

```bash
docker run -d --name travex-db -p 5433:5432 \
  -e POSTGRES_USER=travex -e POSTGRES_PASSWORD=travex_dev -e POSTGRES_DB=travex_app \
  postgis/postgis:16-3.4

cp .env.example .env     # set DATABASE_URL to postgresql://travex:travex_dev@localhost:5433/travex_app
npm install
npx prisma migrate dev   # creates tables, PostGIS extension, constraints
npm run dev              # http://localhost:3000
```

Register an account and press **Load sample herd** on the Command Map (development only; the button and its action are disabled in production builds), then in a second terminal:

```bash
npm run simulate -- --email you@example.com
```

and watch the animals move.

## Scripts

| Command | What it does |
|---|---|
| `npm test` | Unit tests (no database needed) |
| `npm run test:integration` | Ingestion, bridges, rate limiting, team, QGIS against a real PostGIS database (`DATABASE_URL`, plus the `psql` client). QGIS Server tests run only if `qgis_mapserver` and PyQGIS are installed |
| `npm run lint` / `npm run typecheck` | ESLint (Next.js rules) and `tsc --noEmit` |
| `npm run qgis:provision` | Create, rotate or revoke a farm's read-only QGIS database role |
| `npm run simulate` | Fake trackers posting to the ingestion API |
| `npx tsx scripts/db-smoke-test.ts` | Spatial layer smoke test |

## Layout

```
app/api/v1/ingest      device ingestion endpoint
app/api/map/*          live snapshot and animal trail (session-scoped)
app/dashboard/*        map, livestock, devices, geofences, settings
lib/devices/*          keys, payload parsing, registry, ingestion, gateways, adapters (Traccar, ChirpStack)
lib/ratelimit/*        token-bucket limiter (PostgreSQL or memory)
lib/qgis/*             provisioning, request allowlist and proxy
lib/team/*             roles policy, invitations, members
scripts/qgis/*         PyQGIS project generator
.github/workflows     CI (lint, types, tests, migration drift check, build)
lib/spatial/*          typed PostGIS access (raw SQL where Prisma cannot)
lib/map/*              map data shaping, fence-drawing validation, style
components/map/*       MapLibre client components
```

## Before production

* Replace the public OpenStreetMap tiles (see docs/MAPS-AND-QGIS.md).
* Rate limits are shared through PostgreSQL by default (`RATE_LIMIT_STORE=memory` to opt out).
* Invitations are links you send yourself; Travex does not send email yet.
* The migrations after `20261216000100` were written by hand; CI applies them to an empty database and checks for drift against `schema.prisma`. Run `npx prisma migrate dev` once locally to confirm before deploying.
* Terms and Privacy pages are placeholders for your own legal text.
* Back up the database and keep `.env` out of version control.
