import { describe, expect, it } from "vitest";
import { WORKED_EXAMPLE } from "../src/contract";
import type { ExternalStorageChange, FrozenChange, ParseContext, WorkflowModel } from "../src/contract";
import { parse } from "../src/parser";
import { formatReply } from "../src/speech-text";
import { calculate, explain } from "../src/money";
import { apply, lookup, readBatch, listBatches, subscribeToExternalChanges } from "../src/store";
import { createWorkflow, transition } from "../src/workflow";
import { createSpeechAdapter } from "../src/speech";
import { withMemoryStorage } from "./money-store/memory-storage";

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

  it("speech-text.formatReply reads back the worked example from the figures it is given", () => {
    const text = formatReply("readback", { ...WORKED_EXAMPLE.draft, ...WORKED_EXAMPLE.totals });
    expect(text).toBe("आपने बताया: बीस पीस, छह रुपये हर पीस, चालीस रुपये मिले। आपके हिसाब से अस्सी रुपये बाकी। सही है?");
  });
  it("parser.parse turns the worked example into draft fields, with no batch chosen", () => {
    expect(parse("Bees piece diye, chhe rupaye har piece, chaalis rupaye mile", context)).toEqual({
      kind: "draft", intent: "create", target: null,
      fields: { pieces: 20, ratePaise: 600, receivedPaise: 4000 },
    });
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

  it("money.calculate returns validated whole-paise totals", () => {
    expect(calculate(WORKED_EXAMPLE.draft)).toEqual({
      status: "VALID", values: WORKED_EXAMPLE.draft, totals: WORKED_EXAMPLE.totals,
    });
  });

  const create: FrozenChange = {
    kind: "create", batchId: "3", opId: "create-3", expectedRevision: null,
    payload: { ...WORKED_EXAMPLE.draft, createdAt: "2026-11-29T00:00:00Z" },
  };

  it("store.apply saves and verifies a new batch", () => {
    withMemoryStorage(({ storage }) => {
      expect(apply(create)).toMatchObject({
        status: "VERIFIED", batch: { id: "3", revision: 1, receivedPaise: 4000 },
      });
      expect(storage.setItem).toHaveBeenCalledTimes(1);
    });
  });

  it("store.readBatch reads a saved batch by ID", () => {
    withMemoryStorage(() => {
      const saved = apply(create);
      if (saved.status !== "VERIFIED") throw new Error("Expected a verified batch");
      expect(readBatch("3")).toEqual({ status: "FOUND", batch: saved.batch });
      expect(readBatch("4")).toEqual({ status: "ABSENT" });
    });
  });

  it("store.lookup proves absence or returns the applied operation in history", () => {
    withMemoryStorage(() => {
      expect(lookup(create)).toEqual({ status: "ABSENT" });
      expect(apply(create).status).toBe("VERIFIED");
      expect(lookup(create)).toMatchObject({ status: "FOUND", entry: { change: create } });
      expect(lookup(change)).toEqual({ status: "ABSENT" });
    });
  });

  it("store.listBatches returns valid batches and reports unreadable keys", () => {
    withMemoryStorage(({ storage }) => {
      const saved = apply(create);
      if (saved.status !== "VERIFIED") throw new Error("Expected a verified batch");
      storage.records.set("kkh.batch.4", "{");
      expect(listBatches()).toMatchObject({
        status: "READABLE",
        batches: [saved.batch],
        unreadable: [{ key: "kkh.batch.4", batchId: "4" }],
      });
    });
  });

  it("money.explain describes the actual figures in a saved batch", () => {
    withMemoryStorage(() => {
      const saved = apply(create);
      if (saved.status !== "VERIFIED") throw new Error("Expected a verified batch");
      expect(explain(saved.batch)).toEqual([
        { kind: "gross", pieces: 20, ratePaise: 600, grossPaise: 12000 },
        { kind: "received", receivedPaise: 4000 },
        { kind: "remaining", remainingPaise: 8000 },
        { kind: "rejected", rejectedCount: 0 },
      ]);
    });
  });

  it("store.apply fail-before-write simulation leaves the stored batch intact", () => {
    withMemoryStorage(({ storage }) => {
      const saved = apply(create);
      expect(saved.status).toBe("VERIFIED");
      expect(apply(change, { simulate: "fail_before_write" })).toMatchObject({ status: "KNOWN_FAILED" });
      expect(storage.setItem).toHaveBeenCalledTimes(1);
      expect(readBatch("3")).toEqual({ ...saved, status: "FOUND" });
    });
  });

  it("store.apply lost-acknowledgement simulation writes the payment once", () => {
    withMemoryStorage(({ storage }) => {
      expect(apply(create).status).toBe("VERIFIED");
      expect(apply(change, { simulate: "ack_lost_after_write" })).toMatchObject({ status: "UNVERIFIED" });
      expect(readBatch("3")).toMatchObject({ status: "FOUND", batch: { revision: 2, receivedPaise: 9000 } });
      expect(storage.setItem).toHaveBeenCalledTimes(2);
    });
  });

  it("store.subscribeToExternalChanges reports a batch change and can unsubscribe", () => {
    withMemoryStorage(({ browser, storage }) => {
      const changes: ExternalStorageChange[] = [];
      const unsubscribe = subscribeToExternalChanges((change) => changes.push(change));
      const dispatch = (key: string) => browser.dispatchEvent(
        Object.assign(new Event("storage"), { key, storageArea: storage }),
      );
      dispatch("kkh.batch.3");
      unsubscribe();
      dispatch("kkh.batch.4");
      expect(changes).toEqual([{ key: "kkh.batch.3", batchId: "3" }]);
    });
  });
});
