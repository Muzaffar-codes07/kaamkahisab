// A rate is never filled in as the received amount when the receipt wasn't heard (found while
// mining the phone log for #28), and short-vowel spellings of the same number words are read.
import { describe, expect, it } from "vitest";
import type { ParseContext } from "../../src/contract";
import { parse } from "../../src/parser";

const idle: ParseContext = { state: "IDLE", draft: {}, requestedField: null, selectedBatchId: null };

describe("the rate is never taken as the received amount", () => {
  it.each([
    "बीस पीस दिए छह रुपये हर पीस चाय रुपये मिले", // a misheard amount
    "बीस पीस दिए छह रुपये हर पीस फलाना रुपये मिले", // any unknown word
    "बीस पीस दिए छह रुपये हर पीस रुपये मिले", // the amount dropped
    "20 पीस दिए ₹6 हर पीस मिले",
    "bees piece diye chhe rupaye har piece chai rupaye mile",
  ])("%s → rate ₹6, and asks what she received", (said) => {
    expect(parse(said, idle)).toEqual({ kind: "clarify", field: "receivedPaise", reason: "missing", fields: { pieces: 20, ratePaise: 600 } });
  });
  it("a heard receipt after the rate is still read normally", () => {
    expect(parse("बीस पीस दिए छह रुपये हर पीस चालीस रुपये मिले", idle))
      .toEqual({ kind: "draft", intent: "create", fields: { pieces: 20, ratePaise: 600, receivedPaise: 4000 }, target: null });
    expect(parse("चालीस रुपये मिले हर पीस के छह रुपये बीस पीस दिए", idle))
      .toMatchObject({ kind: "draft", fields: { pieces: 20, ratePaise: 600, receivedPaise: 4000 } });
  });
  it("a payment top-up is unchanged", () => {
    expect(parse("पचास रुपये और मिले", { ...idle, selectedBatchId: "1" })).toMatchObject({ kind: "add_payment", deltaPaise: 5000 });
  });
});

describe("short-vowel spellings of the same number words (#28)", () => {
  it.each([["चालिस", 4000], ["पचीस", 2500], ["बाइस", 2200], ["तेइस", 2300], ["चौबिस", 2400]] as const)("%s रुपये मिले → ₹%i", (word, paise) => {
    expect(parse(`बीस पीस दिए छह रुपये हर पीस ${word} रुपये मिले`, idle))
      .toEqual({ kind: "draft", intent: "create", fields: { pieces: 20, ratePaise: 600, receivedPaise: paise }, target: null });
  });
});
