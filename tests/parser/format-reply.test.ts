// Independent expectations from contract, lane-B brief and Bridge 8 wording handoff.
import { describe, expect, it } from "vitest";
import type { ClarificationField, ReplyId, ReplyValues } from "../../src/contract";
import { formatReply } from "../../src/speech-text";
import { REPLY_VALUE_KEYS } from "../../src/workflow";

const figures = { pieces: 20, ratePaise: 600, receivedPaise: 4000, rejectedCount: 0, grossPaise: 12000, remainingPaise: 8000 };
const saved = { batchId: "3", ...figures };
const replies = {
  intro: {}, replay_offer: {}, readback: figures,
  clarify_field: { field: "receivedPaise", reason: "missing" },
  unsupported_rate_basis: { basis: "dozen" }, incoming_or_handed_over: {}, incoming_not_supported: {},
  not_understood: {}, saved, save_failed: {}, unverified: { batchId: "3" }, conflict: { batchId: "3" },
  query_balance: saved, explain_gross: { batchId: "3", pieces: 20, ratePaise: 600, grossPaise: 12000 },
  explain_received: { batchId: "3", receivedPaise: 4000 }, explain_remaining: { batchId: "3", remainingPaise: 8000 },
  rejected_count: { batchId: "3", rejectedCount: 2 }, cancelled: {},
  unreadable_record: { batchId: "3", status: "unreadable" }, voice_unavailable: {}, tts_unavailable: {},
  total_owed: { status: "ok", totalPaise: 41500, batchCount: 3, skippedCount: 0 },
} satisfies Record<ReplyId, ReplyValues>;

function spoken(text: string) {
  expect(text.trim().length).toBeGreaterThan(0);
  expect(text).not.toMatch(/[0-9०-९]|undefined|NaN|Infinity|\[object Object\]/);
  expect(text).toMatch(/[अ-ह]/);
}

describe("independent Hindi reply contract", () => {
  it("covers exactly the public reply IDs, using only workflow-supplied keys", () => {
    expect(Object.keys(replies).sort()).toEqual(Object.keys(REPLY_VALUE_KEYS).sort());
    for (const [id, values] of Object.entries(replies)) {
      expect(Object.keys(values).every(key => REPLY_VALUE_KEYS[id as ReplyId].includes(key))).toBe(true);
    }
  });

  it.each(Object.entries(replies))("%s returns spoken Hindi without throwing", (id, values) => {
    spoken(formatReply(id as ReplyId, values));
    expect(formatReply(id as ReplyId, values)).toBe(formatReply(id as ReplyId, values));
  });

  it("reads back the agreed worked example", () => {
    expect(formatReply("readback", figures)).toBe("आपने बताया: बीस पीस, छह रुपये हर पीस, चालीस रुपये मिले। आपके हिसाब से अस्सी रुपये बाकी। सही है?");
  });

  it("asks her to verify a rate above ₹100 per piece during read-back", () => {
    const text = formatReply("readback", { ...figures, ratePaise: 66_000, grossPaise: 1_320_000, remainingPaise: 1_316_000 });
    spoken(text);
    expect(text).toContain("छह सौ साठ रुपये हर पीस");
    expect(text).toContain("हर पीस का रेट सौ रुपये से ज़्यादा है");
    expect(text).toContain("सही है?");
  });

  it("does not add the extra rate question at exactly ₹100 or to a payment read-back", () => {
    const boundary = formatReply("readback", { ...figures, ratePaise: 10_000, grossPaise: 200_000, remainingPaise: 196_000 });
    expect(boundary).toContain("सही है?");
    expect(boundary).not.toContain("सौ रुपये से ज़्यादा");

    const payment = formatReply("readback", { ...saved, kind: "add_payment", deltaPaise: 66_000, ratePaise: 66_000 });
    expect(payment).not.toContain("सौ रुपये से ज़्यादा");
    expect(payment).toContain("सही है?");
  });

  it("asks again when confirming a saved-batch rate above ₹100", () => {
    const text = formatReply("readback", { ...saved, kind: "correct_rate", ratePaise: 66_000, grossPaise: 1_320_000, remainingPaise: 1_316_000 });
    expect(text).toContain("नया रेट: छह सौ साठ रुपये हर पीस");
    expect(text).toContain("सही है?");
  });

  it("joins the three agreed explanation rows without calculating", () => {
    const text = [formatReply("explain_gross", replies.explain_gross), formatReply("explain_received", replies.explain_received), formatReply("explain_remaining", replies.explain_remaining)].join(" ");
    expect(text).toBe("बीस पीस, छह रुपये हर पीस: एक सौ बीस रुपये। आपने बताया चालीस रुपये मिले। अस्सी रुपये बाकी।");
  });

  const fields: ClarificationField[] = ["pieces", "ratePaise", "receivedPaise", "rejectedCount", "batch", "correction_field"];
  for (const field of fields) {
    it.each(["missing", "ambiguous", "invalid"])(`clarifies ${field}/%s with no invented figures`, reason => {
      const text = formatReply("clarify_field", { field, reason });
      spoken(text);
      expect(text).not.toContain("अस्सी");
      if (field === "batch") expect(text).toContain("बैच");
    });
  }
  it("uses the agreed missing-rate and missing-receipt questions", () => {
    expect(formatReply("clarify_field", { field: "ratePaise", reason: "missing" })).toBe("हर पीस कितने रुपये का है?");
    expect(formatReply("clarify_field", { field: "receivedPaise", reason: "missing" })).toBe("कुछ पैसे मिले? नहीं तो 'कुछ नहीं' बोलिए।");
  });
  it("does not invent candidate numbers for an ambiguous rate", () => {
    const text = formatReply("clarify_field", { field: "ratePaise", reason: "ambiguous" });
    spoken(text);
    expect(text).not.toMatch(/छह|सात/);
  });

  it.each(["dozen", "per_100", "unknown"])("asks for a per-piece rate for unsupported %s", basis => {
    const text = formatReply("unsupported_rate_basis", { basis });
    spoken(text);
    expect(text).toContain("पीस");
    expect(text).not.toContain("सेव हो गया");
  });

  it("keeps direction of handover as a question", () => {
    expect(formatReply("incoming_or_handed_over", {})).toBe("ये पीस आपने वापस दिए, या आपको मिले?");
  });

  it("distinguishes a saved-batch rate correction from a new create", () => {
    const text = formatReply("readback", { ...saved, kind: "correct_rate", ratePaise: 700, grossPaise: 14000, remainingPaise: 10000 });
    spoken(text);
    for (const word of ["बैच तीन", "सात रुपये", "बीस पीस", "चालीस रुपये", "एक सौ रुपये", "सही है?"]) expect(text).toContain(word);
    expect(text).not.toContain("सेव हो गया");
  });
  it("distinguishes this payment from the cumulative received amount", () => {
    const text = formatReply("readback", { ...saved, kind: "add_payment", deltaPaise: 5000, receivedPaise: 9000, remainingPaise: 3000 });
    spoken(text);
    expect(text).toContain("बैच तीन");
    expect(text).toContain("पचास रुपये और मिले");
    expect(text).toContain("कुल नब्बे रुपये मिले");
    expect(text).toContain("तीस रुपये बाकी");
    expect(text).toContain("सही है?");
  });
  it("states that rejected pieces do not deduct money", () => {
    const text = formatReply("readback", { ...saved, kind: "set_rejected", rejectedCount: 2 });
    spoken(text);
    expect(text).toContain("दो पीस");
    expect(text).toContain("पैसे नहीं कटेंगे");
    expect(text).toContain("अस्सी रुपये बाकी");
  });

  it.each([
    [100, "एक रुपया"], [150, "डेढ़ रुपये"], [250, "ढाई रुपये"], [125, "सवा रुपया"],
    [650, "साढ़े छह रुपये"], [175, "पौने दो रुपये"], [50, "पचास पैसे"],
    [12000, "एक सौ बीस रुपये"],
    [100000, "एक हज़ार रुपये"], [10000000, "एक लाख रुपये"],
  ] as const)("formats %i paise as words without changing its value", (receivedPaise, expected) => {
    const text = formatReply("explain_received", { receivedPaise });
    spoken(text);
    // हज़ार and हजार are equivalent spellings; do not freeze incidental orthography.
    expect(text.normalize("NFD").replace(/\u093c/g, "")).toContain(expected.normalize("NFD").replace(/\u093c/g, ""));
  });
  it("retains a single paisa in a mixed rupee/paise amount", () => {
    const text = formatReply("explain_received", { receivedPaise: 601 });
    spoken(text);
    expect(text).toMatch(/छह रुपये एक पैस[ाे]/);
  });

  it("speaks explicit zero receipt and zero remaining without implying missing data", () => {
    const text = formatReply("readback", { ...figures, receivedPaise: 0, remainingPaise: 0 });
    expect(text).toContain("कुछ नहीं मिला");
    expect(text).toContain("कुछ बाकी नहीं");
    expect(text).not.toContain("पक्की नहीं");
  });
  it.each(["readback", "saved", "query_balance", "explain_remaining"] as const)("%s trusts supplied remaining rather than recalculating", id => {
    const text = formatReply(id, { ...saved, remainingPaise: 12300 });
    expect(text).toContain("एक सौ तेईस रुपये");
    expect(text).not.toContain("अस्सी रुपये");
  });
  it("uses the supplied gross in an explanation", () => {
    expect(formatReply("explain_gross", { ...replies.explain_gross, grossPaise: 77700 })).toContain("सात सौ सतहत्तर रुपये");
  });
  it.each(["readback", "saved", "query_balance", "explain_remaining"] as const)("%s does not invent missing remaining", id => {
    const { remainingPaise: _omit, ...values } = saved;
    const text = formatReply(id, values);
    spoken(text);
    // A saved acknowledgement may omit balance entirely; the contract requires
    // no invented total, not a particular defensive sentence for this case.
    if (id !== "saved") expect(text).toContain("बाकी रकम अभी पक्की नहीं बता सकते");
    expect(text).not.toMatch(/अस्सी|कुछ बाकी नहीं/);
  });

  it("keeps saved, failed, uncertain and cancelled outcomes distinct", () => {
    expect(formatReply("saved", saved)).toContain("सेव हो गया");
    expect(formatReply("save_failed", {})).toContain("सेव नहीं हुआ");
    expect(formatReply("unverified", { batchId: "3" })).toContain("पक्का नहीं");
    expect(formatReply("unverified", { batchId: "3" })).not.toContain("सेव हो गया");
    expect(formatReply("cancelled", {})).toBe("कुछ सेव नहीं हुआ।");
  });
  it.each(["", "not-a-number"])("uses a nonnumeric batch fallback for %j", batchId => {
    const text = formatReply("unverified", { batchId });
    spoken(text);
    expect(text).toContain("यह बैच");
    expect(text).not.toContain("not-a-number");
  });
  it.each(["missing", "unreadable"])("handles %s records without claiming a balance", status => {
    const text = formatReply("unreadable_record", { batchId: "3", status });
    spoken(text);
    expect(text).not.toContain("अस्सी");
  });
  it("does not mutate its input", () => {
    expect(() => formatReply("readback", Object.freeze({ ...figures }))).not.toThrow();
  });
});
