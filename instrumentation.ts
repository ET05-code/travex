/** Runs once when the server starts. Warns (never blocks) if production is connected as a powerful database role. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  try {
    const { db } = await import("@/lib/db");
    const { inspectRole } = await import("@/lib/db-role/app-role");
    const report = await inspectRole(db);
    for (const finding of report.findings) console.warn(`[travex] database role: ${finding.message}`);
  } catch (error) {
    console.warn("[travex] could not inspect the database role:", error instanceof Error ? error.message : error);
  }
}
