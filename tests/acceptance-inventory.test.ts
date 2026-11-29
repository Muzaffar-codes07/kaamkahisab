import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cases, casesFor, checksumPath, fixturePath, laneAreas } from "./fixtures/acceptance";

describe("acceptance inventory", () => {
  it("matches its recorded SHA-256", () => {
    const actual = createHash("sha256").update(readFileSync(fixturePath)).digest("hex");
    const recorded = readFileSync(checksumPath, "utf8").trim().split(/\s+/)[0];
    expect(actual).toBe(recorded);
  });

  it("holds 44 cases with unique IDs", () => {
    expect(cases).toHaveLength(44);
    expect(new Set(cases.map((c) => c.id)).size).toBe(44);
  });

  it("gives every case to exactly one lane", () => {
    const lanes = Object.keys(laneAreas) as (keyof typeof laneAreas)[];
    const assigned = lanes.flatMap((lane) => casesFor(lane).map((c) => c.id));
    expect(assigned.sort()).toEqual(cases.map((c) => c.id).sort());
  });
});
