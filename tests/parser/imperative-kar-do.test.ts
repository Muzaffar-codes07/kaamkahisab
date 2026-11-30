import { describe, expect, it } from "vitest";
import type { ParseContext } from "../../src/contract";
import { parse } from "../../src/parser";

const idle = (): ParseContext => ({ state: "IDLE", draft: {}, requestedField: null, selectedBatchId: null });

describe("parser: imperative kar do (#79)", () => {
  it.each([
    "बैच तीन का रेट सात रुपये कर दो",
    "batch teen ka rate saat rupaye kar do",
    "बैच तीन का रेट ₹7 कर दो",
    "BATCH TEEN KA RATE SAAT RUPAYE KAR DO",
  ])("%s changes the named batch's rate without inventing two pieces", text => {
    expect(parse(text, idle())).toEqual({
      kind: "draft", intent: "correct", fields: { ratePaise: 700 },
      target: { kind: "spoken", reference: "3" },
    });
  });

  it("keeps literal two in the batch number and rate", () => {
    expect(parse("batch do ka rate do rupaye kar do", idle())).toEqual({
      kind: "draft", intent: "correct", fields: { ratePaise: 200 },
      target: { kind: "spoken", reference: "2" },
    });
  });

  it("keeps a literal two-piece count in a full new batch", () => {
    expect(parse("do piece diye chhe rupaye har piece kuch nahi mila kar do", idle())).toEqual({
      kind: "draft", intent: "create", fields: { pieces: 2, ratePaise: 600, receivedPaise: 0 }, target: null,
    });
  });

  it.each(["kar do", "कर दो", "haan kar do", "हाँ कर दो"])("%s is neither a number nor confirmation", text => {
    expect(parse(text, { ...idle(), state: "AWAITING_CONFIRM" })).toEqual({ kind: "not_understood" });
  });

  it("still accepts do as two when answering the rate question", () => {
    expect(parse("do", { ...idle(), state: "DRAFT", requestedField: "ratePaise" })).toEqual({
      kind: "draft", intent: "create", fields: { ratePaise: 200 }, target: null,
    });
  });
});
