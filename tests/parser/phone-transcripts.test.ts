// Words Android Chrome actually wrote in real-mic runs (docs/test-log.md), checked against the parser.
import { describe, expect, it } from "vitest";
import type { ParseContext } from "../../src/contract";
import { parse } from "../../src/parser";

const idle = (selectedBatchId: string | null = null): ParseContext =>
  ({ state: "IDLE", draft: {}, requestedField: null, selectedBatchId });
const confirming = (): ParseContext =>
  ({ state: "AWAITING_CONFIRM", draft: { pieces: 20, ratePaise: 600, receivedPaise: 4000 }, requestedField: null, selectedBatchId: null });

describe("parser: phone transcripts", () => {
  it.each(["हिसाब समझो", "hisaab samjho", "हिसाब समझाओ"])("%s asks for an explanation of the selected batch", text => {
    expect(parse(text, idle("2"))).toEqual({ kind: "explain", target: null });
  });

  // 29 Nov 23:40: Chrome wrote रूपए (long ū); it was not read as rupees, so "₹8 per piece" became 8 pieces.
  it.each(["आठ रूपए हर पीस", "आठ रूपये हर पीस", "8 रूपए हर पीस", "आठ रुपए हर पीस"])("during the read-back, %s corrects the rate, never the pieces", text => {
    expect(parse(text, confirming())).toEqual({ kind: "draft", intent: "correct", target: null, fields: { ratePaise: 800 } });
  });
  it("a new batch with रूपए reads every figure", () => {
    expect(parse("20 पीस दिए 6 रूपए हर पीस 40 रूपए मिले", idle()))
      .toEqual({ kind: "draft", intent: "create", target: null, fields: { pieces: 20, ratePaise: 600, receivedPaise: 4000 } });
  });

  // #28 ledger (docs/misheard.md): mis-hearings that are a different word stay unmapped and fail closed.
  // 29 Nov 22:13:48 (P13): "sau piece diye" came out as शॉप ("shop"). शॉप is never read as 100.
  it("शॉप for सौ asks for the piece count and keeps the figures it did hear", () => {
    const result = parse("शॉप पीस दिए ₹6 हर्पीज ₹100 मिले", idle());
    expect(result).toMatchObject({ kind: "clarify", field: "pieces", fields: { ratePaise: 600, receivedPaise: 10000 } });
    expect(result.kind === "clarify" && result.fields.pieces).toBeFalsy();
  });
  it("शॉप alone, answering the piece question, is never a number", () => {
    const asked: ParseContext = { state: "DRAFT", draft: { ratePaise: 600, receivedPaise: 10000 }, requestedField: "pieces", selectedBatchId: null };
    const result = parse("शॉप", asked);
    expect(result.kind === "draft" && result.fields.pieces !== undefined).toBe(false);
  });

  // 30 Nov P21 retries: Chrome wrote बच for बैच (#80). बच counts as बैच only when a batch number
  // follows it, so the batch is always named; on its own it is never read as a batch.
  it.each([
    ["बच 3 में ₹50 और मिले", "बैच 3 में ₹50 और मिले"],
    ["बच तीन में पचास रुपये और मिले", "बैच तीन में पचास रुपये और मिले"],
    ["बच तीन का रेट ₹7", "बैच तीन का रेट ₹7"],
  ])("%s, with a batch number after बच, reads as बैच", (heard, meant) => {
    const expected = parse(meant, idle());
    expect(expected.kind).not.toBe("not_understood");
    expect(parse(heard, idle())).toEqual(expected);
    expect(parse(heard, idle("5"))).toEqual(parse(meant, idle("5")));
  });
  it("बच 3 names batch 3 for the payment", () => {
    expect(parse("बच 3 में ₹50 और मिले", idle())).toMatchObject({ target: { kind: "spoken", reference: "3" } });
  });
  it.each([
    ["बच में ₹50 और मिले", "में ₹50 और मिले"],
    ["बच गया", "गया"],
    ["₹50 बच में मिले", "₹50 में मिले"],
  ])("%s, with no number after बच, never names a batch: बच changes nothing", (text, without) => {
    for (const ctx of [idle(), idle("3")]) {
      const result = parse(text, ctx);
      expect(result).not.toMatchObject({ target: { kind: "spoken" } });
      expect(result).toEqual(parse(without, ctx));
    }
  });
});
