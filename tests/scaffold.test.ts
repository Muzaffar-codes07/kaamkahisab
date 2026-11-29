import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");

const laneFolders = [
  "src/app",
  "src/speech",
  "src/workflow",
  "src/parser",
  "src/speech-text",
  "src/money",
  "src/store",
  "tests/workflow",
  "tests/parser",
  "tests/money-store",
];

describe("scaffold", () => {
  it.each(laneFolders)("has lane folder %s", (folder) => {
    expect(existsSync(resolve(root, folder))).toBe(true);
  });

  it("has both page entries", () => {
    expect(existsSync(resolve(root, "index.html"))).toBe(true);
    expect(existsSync(resolve(root, "speech-test.html"))).toBe(true);
  });
});
