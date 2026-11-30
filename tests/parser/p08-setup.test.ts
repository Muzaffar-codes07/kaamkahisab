// P08's real-mic setup (#81): the sentence docs/test-sentences.md tells testers to say first must
// leave a draft that a ₹1.50 rate can complete, so "Dedh rupaya" is checked on its own.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ParseContext } from "../../src/contract";
import { calculate } from "../../src/money";
import { parse } from "../../src/parser";

const doc = readFileSync(new URL("../../docs/test-sentences.md", import.meta.url), "utf8");
const row = doc.split("\n").find(line => line.startsWith("| P08 |")) ?? "";
const [, , startingPoint = "", say = ""] = row.split("|").map(cell => cell.trim());
/** The setup sentence is the quoted text in the row's Starting point. */
const setup = /"([^"]+)"/.exec(startingPoint)?.[1] ?? "";

describe("test sentences: P08 setup (#81)", () => {
  it("the P08 row gives a sentence to say first and still says Dedh rupaya", () => {
    expect(setup).not.toBe("");
    expect(say).toBe("Dedh rupaya");
  });

  it("the setup sentence keeps 20 pieces and nothing received, and asks for the rate", () => {
    const idle: ParseContext = { state: "IDLE", draft: {}, requestedField: null, selectedBatchId: null };
    expect(parse(setup, idle)).toEqual({
      kind: "clarify", field: "ratePaise", reason: "missing", fields: { pieces: 20, receivedPaise: 0 },
    });
  });

  it("after it, Dedh rupaya sets ₹1.50 and the batch is valid, so nothing is asked again", () => {
    const asked: ParseContext = {
      state: "DRAFT", draft: { pieces: 20, receivedPaise: 0 }, requestedField: "ratePaise", selectedBatchId: null,
    };
    expect(parse("Dedh rupaya", asked)).toEqual({
      kind: "draft", intent: "create", fields: { ratePaise: 150 }, target: null,
    });
    const result = calculate({ pieces: 20, rejectedCount: 0, ratePaise: 150, receivedPaise: 0, source: "voice" });
    expect(result.status).toBe("VALID");
    expect(result.status === "VALID" && result.totals.grossPaise).toBe(3000);
  });
});
