import { spawnSync } from "node:child_process";

/** Same server and database as DATABASE_URL, but signed in as another role. */
export function urlAs(user: string, password: string): string {
  const base = new URL(process.env.DATABASE_URL ?? "");
  base.username = user;
  base.password = password;
  base.search = "";
  return base.toString();
}

export interface PsqlResult {
  ok: boolean;
  /** Rows, one per line (tuples only, unaligned). */
  stdout: string;
  /** Errors and NOTICE messages. */
  stderr: string;
}

/** Runs SQL through the real `psql` client as whoever the URL names. */
export function psql(url: string, sql: string): PsqlResult {
  const result = spawnSync("psql", [url, "-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8", timeout: 30_000 });
  return { ok: result.status === 0, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
}

/** Several statements in ONE session (needed for temp functions, SET, ...). */
export function psqlScript(url: string, script: string): PsqlResult {
  const result = spawnSync("psql", [url, "-X", "-At", "-v", "ON_ERROR_STOP=1"], { input: script, encoding: "utf8", timeout: 30_000 });
  return { ok: result.status === 0, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
}
