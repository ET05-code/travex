# Security notes

What the app protects, how, and where the limits are. Written to be read by the person running it.

## What is in place

| Area | What it does | Where |
|---|---|---|
| Tenant isolation | Every query is scoped by the farm from the signed-in session. Composite foreign keys make a cross-farm row impossible at the database. | `lib/*`, `prisma/migrations` |
| Passwords | scrypt, per-hash salt, parameters stored with the hash. Sign-in is rate limited (8 tries, refilling over 15 minutes) and takes the same time for unknown accounts. | `lib/auth/password.ts`, `lib/auth/rate-limit.ts` |
| Sessions | Random token in an `httpOnly`, `SameSite=Lax` cookie (`Secure` in production). Only a SHA-256 of it is stored. | `lib/auth/session.ts` |
| Device, gateway, invite and reset tokens | Long random values shown once, only their SHA-256 stored, single use where it makes sense. | `lib/devices/keys.ts`, `lib/auth/tokens.ts` |
| Browser hardening | Per-request **nonce Content-Security-Policy** (no inline scripts, no `unsafe-eval` in production), `frame-ancestors 'none'`, `nosniff`, referrer and permissions policies, HSTS in production. | `middleware.ts`, `lib/security/headers.ts` |
| Audit log | Append-only record of sign-ins, team changes, devices, bridges, fences and QGIS access. A database trigger refuses edits and deletes. | `lib/audit/*`, `/dashboard/audit` |
| Password reset and email confirmation | One-time, expiring links; a new password ends every session; the "forgot password" answer is identical whether or not the address has an account. | `lib/auth/recovery.ts` |
| Least-privilege database role | `npm run db:app-role` creates a role that can read and write rows only: no schema changes, no role creation, no migration table, and **no edit or delete on the audit log**. | `lib/db-role/app-role.ts` |
| QGIS | One read-only role per farm, `security_barrier` views, an authenticated, allow-listed proxy. | `lib/qgis/*` |

## Things worth knowing

**The CSP.** Scripts need the per-request nonce, so injected markup cannot run. Styles allow `'unsafe-inline'` because MapLibre and the UI libraries set inline styles; that is a smaller risk than scripts but it is a real trade-off. Map tile and style hosts you configure are added to `connect-src` automatically. In development `unsafe-eval` is allowed (the dev tooling needs it); production does not.

**The audit log is a speed bump, not a vault.** The trigger stops the application, and any bug or SQL-injection in it, from rewriting history. With the least-privilege role the app cannot even *try*. Someone with an administrative database login can still change anything (they can drop the trigger). If you need tamper evidence against your own administrators, copy the log to storage they cannot write to.
Audit writes inside team operations share the transaction with the change, so they cannot disagree. Writes after other actions (devices, fences, sign-in) are best effort: a failure is logged to the server console and does not undo the action. No IP addresses are recorded (behind a proxy `X-Forwarded-For` can be forged, so it would be noise in a security log). Failed sign-ins are recorded only for real accounts.

**Running as a limited database role.**

```bash
# 1. as an administrative role, once, and after each migration that adds a table
ADMIN_DATABASE_URL="postgresql://postgres:…@localhost:5433/travex_app" npm run db:app-role
# 2. put the printed DATABASE_URL in .env (app), keep the admin URL for:
DATABASE_URL="<admin url>" npx prisma migrate deploy
DATABASE_URL="<admin url>" npm run qgis:provision -- create <farm>     # or set QGIS_ADMIN_DATABASE_URL
# 3. check
npm run db:app-role -- --check
```

In production the server logs a warning at start-up if it is connected as a superuser or as a role that may edit the audit log.

**Email is optional.** Set `SMTP_URL`, `MAIL_FROM` and `APP_URL` (all three, or nothing is sent). Links in email are built from `APP_URL`, never from the request, so a forged `Host` header cannot redirect a reset link. Without email, an owner or admin creates a reset link for someone below them (Tenant Settings → Reset password) and hands it over; it is shown once. Confirming an email is informational for now: nothing is blocked for unconfirmed addresses.

**Reset links are opened in two steps.** The email link only shows a form (reset) or a button (confirm). The change happens on submit, so mail scanners and link previews that fetch every URL cannot spend the link.

**Tested here, not at scale or in your network.** The flows above are covered by unit and integration tests and were exercised in a real browser with a local SMTP server. Delivery through a real mail provider, behind your real proxy and TLS, with your real hardware, has not been tested.

## Still open

* Two-factor sign-in and sign-in alerts.
* Per-IP limits (needs a trusted proxy configuration to be meaningful).
* Retention rules for the audit log and the GPS history (see `docs/LOAD-TESTING.md`).
* A review of the dependencies' install scripts: npm 12 blocks them by default; do not approve any you do not recognise.
