// Copies MapLibre's web-worker script into public/maplibre/ so the browser can load it
// from a fixed URL. (Next.js/Turbopack bundle MapLibre's main file into a chunk, which
// breaks the library's own guess of where its worker lives.)
// Runs automatically before `dev` and `build`, and after `npm install`.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "node_modules", "maplibre-gl", "dist", "maplibre-gl-worker.mjs");
const targetDir = join(root, "public", "maplibre");

if (!existsSync(source)) {
  console.warn("copy-map-worker: maplibre-gl is not installed yet, skipping.");
  process.exit(0);
}
mkdirSync(targetDir, { recursive: true });
copyFileSync(source, join(targetDir, "maplibre-gl-worker.mjs"));
console.log("copy-map-worker: copied maplibre-gl-worker.mjs to public/maplibre/");
