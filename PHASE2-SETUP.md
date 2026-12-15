# Travex Phase 2: database setup (Prisma 6.19 + PostgreSQL + PostGIS)

## 1. Start PostgreSQL with PostGIS (pick one)

Docker (simplest on Windows):

    docker run --name travex-db -e POSTGRES_USER=travex -e POSTGRES_PASSWORD=travex_dev \
      -e POSTGRES_DB=travex -p 5432:5432 -d postgis/postgis:16-3.4

Native install: install PostgreSQL 15+, then run the PostGIS add-on from the
installer's "Stack Builder". Create a role and database, e.g. in psql:

    CREATE ROLE travex LOGIN SUPERUSER PASSWORD 'travex_dev';
    CREATE DATABASE travex OWNER travex;

## 2. Install and configure

    npm install -E @prisma/client@6.19.3
    npm install -D -E prisma@6.19.3 tsx
    npm pkg set scripts.postinstall="prisma generate"
    npm pkg set scripts.db:seed="tsx prisma/seed.ts"
    npm pkg set scripts.db:test="tsx scripts/db-smoke-test.ts"
    cp .env.example .env        # then edit DATABASE_URL if yours differs

If npm blocks Prisma's install script, run `npx prisma generate` yourself.

## 3. Create the tables

    npx prisma migrate dev      # applies the 3 migrations in prisma/migrations
    npx prisma migrate status   # should say "Database schema is up to date"

If `migrate dev` offers to create a NEW migration or reports drift, answer no
and send the output.

## 4. Load demo data and verify

    npm run db:seed
    npm run db:test             # expect "All checks passed."
    npx prisma studio           # optional: browse the tables
