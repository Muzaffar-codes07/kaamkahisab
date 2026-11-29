import { describe, expect, it } from "vitest";
import { WORKED_EXAMPLE } from "../src/contract";
import type { Batch, FrozenChange, ParseContext, WorkflowModel } from "../src/contract";
import { parse } from "../src/parser";
import { formatReply } from "../src/speech-text";
import { calculate, explain } from "../src/money";
import { apply, lookup, readBatch, listBatches, subscribeToExternalChanges } from "../src/store";
import { createWorkflow, transition } from "../src/workflow";
import { createSpeechAdapter } from "../src/speech";

const batch: Batch = {
  ...WORKED_EXAMPLE.draft, id: "3", createdAt: "2026-11-29T00:00:00Z",
  appliedOpIds: [], history: [], schemaVersion: 1, revision: 1,
};
const change: FrozenChange = {
  opId: "payment-1", batchId: "3", expectedRevision: 1, kind: "add_payment",
  payload: { deltaPaise: 5000, source: "voice" },
};
const context: ParseContext = { state: "IDLE", draft: {}, requestedField: null, selectedBatchId: null };
const model: WorkflowModel = {
  state: "IDLE", selectedBatchId: null, draft: null, draftRevision: 0,
  confirmationRevision: null, pendingOperation: null, lastReply: null,
};

describe("contract", () => {
  it("exports the 20 × 600 − 4000 = 8000 paise worked example", () => {
    const { draft, totals } = WORKED_EXAMPLE;
    expect(draft.pieces).toBe(20);
    expect(draft.ratePaise).toBe(600);
    expect(draft.receivedPaise).toBe(4000);
    expect(totals.grossPaise).toBe(draft.pieces * draft.ratePaise);
    expect(totals.remainingPaise).toBe(totals.grossPaise - draft.receivedPaise);
    expect(totals.remainingPaise).toBe(8000);
  });

  const placeholders: readonly [string, () => unknown][] = [
    ["parser.parse", () => parse("bees piece diye", context)],
    ["speech-text.formatReply", () => formatReply("readback", WORKED_EXAMPLE.draft)],
    ["money.calculate", () => calculate(WORKED_EXAMPLE.draft)],
    ["money.explain", () => explain(batch)],
    ["store.apply", () => apply(change)],
    ["store.apply fail-before-write simulation", () => apply(change, { simulate: "fail_before_write" })],
    ["store.apply lost-acknowledgement simulation", () => apply(change, { simulate: "ack_lost_after_write" })],
    ["store.lookup", () => lookup(change)],
    ["store.readBatch", () => readBatch("3")],
    ["store.listBatches", () => listBatches()],
    ["store.subscribeToExternalChanges", () => subscribeToExternalChanges(() => {})],
  ];
  it.each(placeholders)("%s is present and explicitly unimplemented", (_name, call) => {
    expect(call).toThrowError(/^not implemented$/);
  });

  // Lane A has landed: its rows check the API is present and works, not that it throws.
  it("workflow.createWorkflow returns an IDLE model with nothing in memory", () => {
    expect(createWorkflow()).toMatchObject(model);
  });
  it("workflow.transition works with the contract's two arguments", () => {
    const next = transition(model, { type: "parsed", result: { kind: "replay" } });
    expect(next.model).toMatchObject(model);
    expect(next.effects).toEqual([]);
  });
  it("speech.createSpeechAdapter exposes its working capability and lifecycle API", () => {
    const adapter = createSpeechAdapter({ lang: "hi-IN", onEvent: () => {} });
    expect(adapter.capabilities()).toMatchObject({ recognition: false, synthesis: false, hindiVoices: [] });
    expect(typeof adapter.start).toBe("function");
    expect(typeof adapter.stop).toBe("function");
    expect(typeof adapter.speak).toBe("function");
    expect(typeof adapter.cancelSpeech).toBe("function");
    adapter.dispose();
  });
});
