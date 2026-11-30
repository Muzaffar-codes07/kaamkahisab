import { describe, expect, it } from "vitest";
import type { ReplyId } from "../../src/contract";
import { formatReplyEn } from "../../src/speech-text/en";
import { REPLY_VALUE_KEYS } from "../../src/workflow";

const figures = { batchId: "3", pieces: 20, ratePaise: 600, receivedPaise: 4000, rejectedCount: 0, grossPaise: 12000, remainingPaise: 8000 };
describe("English replies for the English screen language", () => {
  it("reads back the worked example with the same figures", () => {
    expect(formatReplyEn("readback", figures)).toBe("You said: 20 pieces, ₹6 each, ₹40 received. By your account ₹80 is due. Is that right?");
  });
  it("asks again for a rate above ₹100 a piece, like the Hindi read-back", () => {
    expect(formatReplyEn("readback", { ...figures, ratePaise: 66000, remainingPaise: 1316000 })).toContain("more than ₹100 a piece");
  });
  it("a missing figure is left out, never invented", () => {
    expect(formatReplyEn("readback", { pieces: 20, ratePaise: 600 })).toBe("You said: 20 pieces, ₹6 each. The amount due can't be told for sure yet. Is that right?");
  });
  it.each(Object.keys(REPLY_VALUE_KEYS) as ReplyId[])("%s always has English text and never shows a broken value", (id) => {
    const sets: Record<string, string | number>[] = [{}, figures, { status: "ok", totalPaise: 41500, batchCount: 3, skippedCount: 1 }];
    for (const values of sets) {
      const text = formatReplyEn(id, values);
      expect(text.length).toBeGreaterThan(0); expect(text).not.toMatch(/undefined|NaN|\[object/);
    }
  });
  it("the total owed, in English", () => {
    expect(formatReplyEn("total_owed", { status: "ok", totalPaise: 41500, batchCount: 3, skippedCount: 0 })).toBe("Across 3 batches, ₹415 is due in total.");
  });
});
