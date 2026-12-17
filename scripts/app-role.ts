/**
 * Creates or refreshes the app's least-privilege database role, or checks the role you are using.
 *
 *   ADMIN_DATABASE_URL=postgresql://postgres:…@localhost:5433/travex npm run db:app-role            create / refresh
 *   ADMIN_DATABASE_URL=… npm run db:app-role -- --rotate-password                                    also set a new password
 *   npm run db:app-role -- --check            inspect DATABASE_URL (exit 1 on errors; --strict also fails on warnings)
 *
 * Run it again after every migration that adds a table. The password is printed once.
 */
import { PrismaClient } from "@prisma/client";
import { db as defaultDb } from "../lib/db";
import { DEFAULT_APP_ROLE, inspectRole, setupAppRole } from "../lib/db-role/app-role";

async function main(): Promise<void> {
  const flags = process.argv.slice(2);
  if (flags.includes("--check")) {
    const report = await inspectRole(defaultDb);
    console.log(`Connected as "${report.user}".`);
    for (const f of report.findings) console.log(`${f.level === "error" ? "ERROR  " : "warning"}  ${f.message}`);
    if (report.findings.length === 0) console.log("OK: least-privilege role, audit log protected.");
    const failed = report.findings.some((f) => f.level === "error" || (flags.includes("--strict") && f.level === "warning"));
    await defaultDb.$disconnect();
    process.exit(failed ? 1 : 0);
  }

  const url = process.env.ADMIN_DATABASE_URL;
  if (!url) throw new Error("Set ADMIN_DATABASE_URL to a URL that may create roles (for local Docker: the postgres superuser).");
  const admin = new PrismaClient({ datasourceUrl: url });
  try {
    const result = await setupAppRole(admin, { rotatePassword: flags.includes("--rotate-password") });
    console.log(`${result.created ? "Created" : "Refreshed"} role "${result.role}" with access to ${result.tables} tables (audit log: read and add only).`);
    if (result.password) {
      console.log(`\nPassword (shown once): ${result.password}\nPut this in .env, keeping your host, port and database name:\n  DATABASE_URL="postgresql://${DEFAULT_APP_ROLE}:${encodeURIComponent(result.password)}@HOST:PORT/DATABASE?schema=public"`);
      console.log("\nKeep running migrations with the ADMIN url:  DATABASE_URL=<admin url> npx prisma migrate deploy");
    } else {
      console.log("Password unchanged (use --rotate-password to issue a new one).");
    }
  } finally {
    await admin.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
