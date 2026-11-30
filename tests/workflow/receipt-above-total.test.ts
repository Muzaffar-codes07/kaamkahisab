import { describe, expect, it } from "vitest";
import type { ReplyValues } from "../../src/contract";
import { calculate } from "../../src/money";
import { formatReply } from "../../src/speech-text";
import { fakeDeps, Harness, P01, savedBatch } from "./fakes";

const oldInvalid = "मिली रकम सही नहीं लगी। फिर से बोलिए, कितने रुपये मिले।";
const aboveThirty = "मिली रकम कुल तीस रुपये से ज़्यादा है। फिर से बोलिए, कितने रुपये मिले।";

function harness() {
  const deps = { ...fakeDeps(), calculate };
  return { h: new Harness(deps), deps };
}

describe("receipt above the batch total (#82)", () => {
  it("explains the P08 rate-then-receipt question without changing any reported figure", () => {
    const { h } = harness();
    h.send({ type: "parsed", result: { kind: "draft", intent: "create", fields: { pieces: 20, receivedPaise: 4000 }, target: null } });
    expect(h.model.requestedField).toBe("ratePaise");
    h.send({ type: "parsed", result: { kind: "draft", intent: "create", fields: { ratePaise: 150 }, target: null } });
    expect(h.model.lastReply).toEqual({
      replyId: "clarify_field",
      values: { field: "receivedPaise", reason: "invalid", issueCode: "receipt_above_gross", grossPaise: 3000 },
    });
    expect(formatReply(h.model.lastReply!.replyId, h.model.lastReply!.values)).toBe(aboveThirty);
    expect(h.model.draft?.values).toMatchObject({ pieces: 20, ratePaise: 150, receivedPaise: 4000 });
    expect(h.model.confirmationRevision).toBeNull();
    expect(h.all("apply")).toHaveLength(0);
  });

  it("explains a saved-batch rate change without changing the saved record", () => {
    const { h, deps } = harness();
    deps.store.seed(savedBatch("3", { ...P01, rejectedCount: 0, source: "voice" }));
    h.send({ type: "parsed", result: {
      kind: "draft", intent: "correct", fields: { ratePaise: 150 }, target: { kind: "spoken", reference: "3" },
    } });
    expect(h.model.lastReply?.values).toMatchObject({ issueCode: "receipt_above_gross", grossPaise: 3000 });
    expect(formatReply(h.model.lastReply!.replyId, h.model.lastReply!.values)).toBe(aboveThirty);
    expect(deps.store.readBatch("3")).toMatchObject({ status: "FOUND", batch: { ratePaise: 600, receivedPaise: 4000 } });
    expect(h.all("apply")).toHaveLength(0);
  });

  it("keeps the old question for a different invalid receipt cause", () => {
    const { h } = harness();
    h.send({ type: "parsed", result: { kind: "draft", intent: "create", fields: { pieces: 20, ratePaise: 150, receivedPaise: -1 }, target: null } });
    expect(h.model.lastReply).toEqual({ replyId: "clarify_field", values: { field: "receivedPaise", reason: "invalid" } });
    expect(formatReply(h.model.lastReply!.replyId, h.model.lastReply!.values)).toBe(oldInvalid);
  });

  it("can explain a genuine zero total", () => {
    const { h } = harness();
    h.send({ type: "parsed", result: { kind: "draft", intent: "create", fields: { pieces: 0, ratePaise: 150, receivedPaise: 100 }, target: null } });
    expect(h.model.lastReply?.values).toMatchObject({ issueCode: "receipt_above_gross", grossPaise: 0 });
    expect(formatReply(h.model.lastReply!.replyId, h.model.lastReply!.values)).toContain("कुल शून्य रुपये से ज़्यादा");
  });

  it("speaks the supplied verified total for the specific validation cause", () => {
    expect(formatReply("clarify_field", { field: "receivedPaise", reason: "invalid", issueCode: "receipt_above_gross", grossPaise: 3000 })).toBe(aboveThirty);
  });

  it.each([undefined, "negative_receipt", "money_precision"])("keeps legacy wording for cause %s", issueCode => {
    const values: ReplyValues = { field: "receivedPaise", reason: "invalid", grossPaise: 3000, ...(issueCode === undefined ? {} : { issueCode }) };
    expect(formatReply("clarify_field", values)).toBe(oldInvalid);
  });

  it("does not change another field's invalid question", () => {
    expect(formatReply("clarify_field", { field: "ratePaise", reason: "invalid", issueCode: "receipt_above_gross", grossPaise: 3000 }))
      .toBe("यह रेट सही नहीं लगा। हर पीस का रेट रुपये और पैसे में फिर से बोलिए।");
  });

  it.each([undefined, -1, NaN, Infinity, 3000.5, "3000"])("does not invent a total from %s", grossPaise => {
    const values: ReplyValues = { field: "receivedPaise", reason: "invalid", issueCode: "receipt_above_gross", ...(grossPaise === undefined ? {} : { grossPaise }) };
    expect(formatReply("clarify_field", values)).toBe(oldInvalid);
  });
});
