# Travex Phase 3: accounts, sessions, live dashboard

## Install the update (from ~/travex)

    tar -xzf ~/Downloads/travex-phase3.tar.gz
    rm -rf "app/dashboard/[section]"          # old placeholder pages, now replaced
    npx prisma migrate dev                    # applies 2 new migrations (User, Session)
    npx prisma generate
    npx tsc --noEmit
    npm run dev                               # sample data is only offered in dev mode

`migrate dev` should print the two new migrations as applied. If it asks you to
name a NEW migration or says "reset", press Ctrl+C and send me the output.

## Walkthrough (about 5 minutes)

1. Open http://localhost:3000. You are sent to /login (not signed in).
2. Click "Create a workspace". Register with email, any name, an organisation, and a
   password with a letter and a number. You land on the dashboard, signed in.
3. The map says "Your workspace is empty". Click "Load sample herd".
   Expect: Total livestock 6, Low battery 1, Geofence breaches 1, a dashed paddock
   with 5 animals inside and 1 red animal outside. Hover a dot to see its tag.
4. Livestock Directory: 6 animals. Type "ngozi" in the top search and press Enter:
   1 row. CM-0740 shows "Outside fence", CM-0933 shows "Low battery".
5. Geofences & Alerts: 1 active alert. Add a rectangle (5.940 / 10.130 to
   5.945 / 10.135, Keep out). Deactivate it, then delete it. Try north below south:
   you get an error and your typed values stay.
6. Tenant Settings: you are listed as Owner.
7. Sign out (arrow icon, top right). /dashboard now redirects to /login.
8. Sign in with the wrong password, then with an unknown email: the same message.
   Sign in with the right password (email capitals do not matter).
9. Isolation: open a private window and register a SECOND account (use the Phone tab
   and a number like 671234567, +237). Its dashboard is empty, its directory is
   empty, and searching for CM-0412 finds nothing. Different farm, different data.

## What is real now, and what is not

Real: accounts and password hashing (scrypt), session cookies (httpOnly, only a
hash is stored), protected pages, tenant-scoped data, live KPIs, map from database
geometry, geofence create/toggle/delete, directory and search.

Not yet: email/SMS verification, password reset, team invitations (every sign-up
creates its own farm and owner), rate limiting shared across servers (it is
per-process), a real map engine, and device ingestion over HTTP. For production,
set up HTTPS (cookies become Secure automatically) and a shared rate limiter.
