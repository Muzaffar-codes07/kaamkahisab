// Runs vitest with a normalised working directory.
// On Windows, a lower-case drive letter (c:\ instead of C:\) makes vitest load
// two copies of itself, and every suite fails with
// "Cannot read properties of undefined (reading 'config')".
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const upperDrive = (path) =>
  process.platform === "win32" && /^[a-z]:/.test(path) ? path[0].toUpperCase() + path.slice(1) : path;

const cwd = upperDrive(process.cwd());

const vitestBin = upperDrive(fileURLToPath(new URL("../node_modules/vitest/vitest.mjs", import.meta.url)));
const result = spawnSync(process.execPath, [vitestBin, ...process.argv.slice(2)], {
  cwd,
  stdio: "inherit",
});
process.exit(result.status ?? 1);
