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

  // 30 Nov P21 retries: Chrome wrote बच for बैच; never guess a payment or its target.
  it("बच for बैच does not create a payment draft, even with a batch selected", () => {
    expect(parse("बच 3 में ₹50 और मिले", idle())).toEqual({ kind: "not_understood" });
    expect(parse("बच 3 में ₹50 और मिले", idle("3"))).toEqual({ kind: "not_understood" });
  });
});
