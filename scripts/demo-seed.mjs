// Writes a KaamKaHisab backup file full of showcase data, to restore on any phone or browser:
// open the app → मदद (Help) → हिसाब का बैकअप → "बैकअप फ़ाइल से वापस लाइए" → pick this file.
// Dates are relative to today, so run it shortly before you show the app.
//
//   npm run demo:seed                      → demo-data/kaamkahisab-demo-backup-YYYY-MM-DD.json
//   npm run demo:seed -- path/to/file.json → that path
//
// It loads the app's own TypeScript builder (src/store/showcase.ts) through Vite, so the file always
// matches the store's record rules; every record is checked by the store's decoder before writing.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const now = new Date();
const day = (n) => String(n).padStart(2, "0");
const stamp = `${now.getFullYear()}-${day(now.getMonth() + 1)}-${day(now.getDate())}`;
const out = resolve(process.argv[2] ?? resolve(root, "demo-data", `kaamkahisab-demo-backup-${stamp}.json`));

const server = await createServer({
  root, configFile: false, logLevel: "error", appType: "custom",
  server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const { buildShowcase, buildShowcaseBackup } = await server.ssrLoadModule("/src/store/showcase.ts");
  const json = buildShowcaseBackup(now);
  const { batches, contractors, stock } = buildShowcase(now);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${json}\n`);
  console.log(`Wrote ${out}`);
  console.log(`  ${batches.length} batches over 6 weeks, ${new Set(Object.values(contractors)).size} contractors, ${stock.length} stock entries.`);
  console.log("  Restore it: app → मदद → हिसाब का बैकअप → बैकअप फ़ाइल से वापस लाइए. (Or open the app with ?demo and tap \"नमूना हिसाब भरें\".)");
} finally {
  await server.close();
}
