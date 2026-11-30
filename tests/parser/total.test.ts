// #66: which words ask for the whole total, and which still mean one batch or a figure.
import { describe, expect, it } from "vitest";
import type { ParseContext } from "../../src/contract";
import { formatReply } from "../../src/speech-text";
import { parse } from "../../src/parser";

const idle: ParseContext = { state: "IDLE", draft: {}, requestedField: null, selectedBatchId: null };

describe("asking for the total owed", () => {
  it.each(["कुल कितना बाकी है", "कुल बाकी", "सब मिलाकर कितना बाकी है", "टोटल कितना बाकी", "kul kitna baaki hai", "sab milakar kitna baki", "कुल हिसाब सुनाओ"])(
    "%s → the total", (said) => { expect(parse(said, idle)).toEqual({ kind: "query_total" }); });
  it("a named batch, a figure or a plain balance question still mean what they did", () => {
    expect(parse("बैच दो का कुल कितना बाकी है", idle)).toEqual({ kind: "query", target: { kind: "spoken", reference: "2" } });
    expect(parse("कितना बाकी है", idle)).toEqual({ kind: "query", target: null });
    expect(parse("कुल चालीस रुपये मिले", idle).kind).not.toBe("query_total");
  });
  it("consent is never read from सब: 'हाँ' still confirms, 'हाँ सब सही है' stays unclear as before", () => {
    const confirming: ParseContext = { ...idle, state: "AWAITING_CONFIRM", draft: { pieces: 20, ratePaise: 600, receivedPaise: 4000 } };
    expect(parse("हाँ", confirming)).toEqual({ kind: "confirm" });
    expect(parse("हाँ सब सही है", confirming)).toEqual({ kind: "not_understood" });
  });
});

describe("the spoken total", () => {
  const say = (values: Record<string, string | number>) => formatReply("total_owed", values);
  it("says how many batches and the total, in words", () => {
    expect(say({ status: "ok", totalPaise: 41500, batchCount: 3, skippedCount: 0 })).toBe("तीन बैच मिलाकर कुल चार सौ पंद्रह रुपये बाकी।");
    expect(say({ status: "ok", totalPaise: 8000, batchCount: 1, skippedCount: 0 })).toBe("एक बैच मिलाकर कुल अस्सी रुपये बाकी।");
    expect(say({ status: "ok", totalPaise: 0, batchCount: 2, skippedCount: 0 })).toBe("दो बैच मिलाकर कुछ बाकी नहीं।");
  });
  it("says what was left out, and never states a total it can't be sure of", () => {
    expect(say({ status: "ok", totalPaise: 8000, batchCount: 1, skippedCount: 2 })).toBe("एक बैच मिलाकर कुल अस्सी रुपये बाकी। दो रिकॉर्ड जोड़े नहीं जा सके, वे इसमें नहीं हैं।");
    expect(say({ status: "ok", totalPaise: 0, batchCount: 0, skippedCount: 1 })).toBe("कोई बैच जोड़ा नहीं जा सका। एक रिकॉर्ड जोड़ा नहीं जा सका, वह इसमें नहीं है।");
    expect(say({ status: "ok", totalPaise: 0, batchCount: 0, skippedCount: 0 })).toBe("अभी कोई बैच सेव नहीं है।");
    expect(say({ status: "unreadable" })).toContain("नहीं बता सकते");
    expect(say({ status: "too_large" })).toContain("पक्का जोड़ नहीं बता सकते");
    expect(say({})).toBe("कुल बाकी अभी पक्का नहीं बता सकते।");
  });
});
