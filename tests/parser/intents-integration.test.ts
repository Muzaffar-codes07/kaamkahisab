// Lane B task C: P11–P24 and the amend flows through the REAL workflow, money and store
// (in-memory localStorage). These are injected transcripts, not microphone evidence.
import { describe, expect, it } from "vitest";
import type { BatchValues, FrozenChange, Reply, WorkflowEvent, WorkflowModel } from "../../src/contract";
import { parse } from "../../src/parser";
import { apply, lookup, readBatch } from "../../src/store";
import { createWorkflow, transition } from "../../src/workflow";
import { withMemoryStorage } from "../money-store/memory-storage";

const S3: BatchValues = { pieces: 20, rejectedCount: 0, ratePaise: 600, receivedPaise: 4000, source: "voice" };

function seed(batchId: string, values: BatchValues = S3, createdAt = "2026-11-29T00:00:00Z"): void {
  const change: FrozenChange = {
    kind: "create", batchId, opId: `seed-${batchId}`, expectedRevision: null,
    payload: { ...values, createdAt },
  };
  expect(apply(change)).toMatchObject({ status: "VERIFIED" });
}

/** Drives the workflow like the app: parse, apply and lookup effects are carried out for real. */
class Turn {
  model: WorkflowModel = createWorkflow();
  replies: Reply[] = [];
  private segment = 0;
  constructor(private readonly autoReadback = true) {}

  feed(event: WorkflowEvent): void {
    const next = transition(this.model, event);
    this.model = next.model;
    for (const effect of next.effects) {
      if (effect.type === "reply") this.replies.push(effect.reply);
      if (effect.type === "parse") this.feed({ type: "parsed", result: parse(effect.text, effect.context) });
      if (effect.type === "apply") this.feed({ type: "apply_result", opId: effect.change.opId, result: apply(effect.change) });
      if (effect.type === "lookup") this.feed({ type: "lookup_result", opId: effect.change.opId, result: lookup(effect.change) });
    }
  }

  /** She speaks one final segment; the read-back "plays" to completion unless told otherwise. */
  say(text: string): Reply[] {
    this.replies = [];
    this.feed({ type: "listen", purpose: "create" });
    this.feed({ type: "final_transcript", transcript: { sessionId: "mic", segmentId: this.segment++, text } });
    if (this.autoReadback && this.model.state === "READBACK") {
      this.feed({ type: "readback_completed", draftRevision: this.model.draftRevision, reducedFunction: false });
    }
    return this.replies;
  }

  select(batchId: string): Reply[] {
    this.replies = [];
    this.feed({ type: "select_batch", batchId });
    return this.replies;
  }
}

const ids = (replies: readonly Reply[]) => replies.map((r) => r.replyId);
const readback = (replies: readonly Reply[]) => replies.find((r) => r.replyId === "readback")?.values;

describe("lane B through the real workflow: new batches", () => {
  it("P11/P12: incoming pieces ask, earn nothing, and the answer is usable", () => {
    withMemoryStorage(() => {
      for (const [utterance, answer] of [["Bees piece aaye", "maine diye"], ["Bees piece mile", "maine wapas diye"]]) {
        const t = new Turn();
        expect(ids(t.say(utterance!))).toEqual(["incoming_or_handed_over"]);
        expect(t.model.draft?.values).toMatchObject({ pieces: 20 });
        expect(t.model.draft?.values.ratePaise).toBeUndefined();
        // "I handed them over": the pieces stay and the next missing value is asked.
        expect(t.say(answer!)).toEqual([{ replyId: "clarify_field", values: { field: "ratePaise", reason: "missing" } }]);
      }
      const t = new Turn();
      t.say("Bees piece aaye");
      expect(ids(t.say("mujhe mile"))).toEqual(["incoming_not_supported"]);
      expect(t.model.draft).toBeNull();
    });
  });

  it("P13/P14: plain 'sau' is 100 pieces or ₹100, never a rate basis", () => {
    withMemoryStorage(() => {
      expect(readback(new Turn().say("Sau piece diye, chhe rupaye har piece, sau rupaye mile")))
        .toMatchObject({ pieces: 100, ratePaise: 600, receivedPaise: 10000, remainingPaise: 50000 });
      expect(readback(new Turn().say("Bees piece diye, chhe rupaye har piece, sau rupaye mile")))
        .toMatchObject({ pieces: 20, ratePaise: 600, receivedPaise: 10000, remainingPaise: 2000 });
    });
  });

  it("P15: per dozen asks for a per-piece rate and keeps the other values", () => {
    withMemoryStorage(() => {
      const t = new Turn();
      expect(t.say("Chaubees piece diye, tees rupaye darjan, kuch nahi mila"))
        .toEqual([{ replyId: "unsupported_rate_basis", values: { basis: "dozen" } }]);
      expect(t.model.draft?.values).toMatchObject({ pieces: 24, receivedPaise: 0 });
      expect(t.model.draft?.values.ratePaise).toBeUndefined();
      expect(readback(t.say("chhe rupaye har piece"))).toMatchObject({ pieces: 24, ratePaise: 600, remainingPaise: 14400 });
    });
  });

  it("P16–P20: rate-basis, fractional and precision answers never set a value", () => {
    withMemoryStorage(() => {
      for (const [utterance, reply] of [
        ["sau piece ke chhe rupaye", { replyId: "unsupported_rate_basis", values: { basis: "per_100" } }],
        ["30 rupees per dozen", { replyId: "unsupported_rate_basis", values: { basis: "dozen" } }],
        ["60 rupees per hundred", { replyId: "unsupported_rate_basis", values: { basis: "per_100" } }],
        ["1.234 rupaye", { replyId: "clarify_field", values: { field: "ratePaise", reason: "invalid" } }],
      ] as const) {
        const t = new Turn();
        t.say("Bees piece diye, chaalis rupaye mile"); // asks the rate
        expect(t.say(utterance)).toEqual([reply]);
        expect(t.model.draft?.values.ratePaise).toBeUndefined();
      }
      const t = new Turn();
      t.say("chhe rupaye har piece, chaalis rupaye mile"); // asks the count
      expect(t.say("dedh piece")).toEqual([{ replyId: "clarify_field", values: { field: "pieces", reason: "invalid" } }]);
      expect(t.model.draft?.values.pieces).toBeUndefined();
    });
  });

  it("a question never reuses an earlier consent", () => {
    withMemoryStorage(() => {
      const t = new Turn();
      t.say("Bees piece diye, chhe rupaye har piece, chaalis rupaye mile");
      expect(t.model.state).toBe("AWAITING_CONFIRM");
      expect(ids(t.say("chhe ya saat"))).toEqual(["clarify_field"]);
      expect(t.model.confirmationRevision).toBeNull();
      expect(t.model.draft?.values).toMatchObject({ pieces: 20, ratePaise: 600, receivedPaise: 4000 });
      t.say("haan");
      expect(t.model.state).not.toBe("SAVING");
      expect(readBatch("1")).toEqual({ status: "ABSENT" });
    });
  });
});

describe("lane B through the real workflow: saved batches", () => {
  it("P21: an extra payment on a named batch, and a corrected amount replaces the delta once", () => {
    withMemoryStorage(() => {
      seed("3");
      const t = new Turn();
      expect(readback(t.say("Batch teen mein pachaas rupaye aur mile")))
        .toMatchObject({ kind: "add_payment", batchId: "3", deltaPaise: 5000, receivedPaise: 9000, remainingPaise: 3000 });
      // "Not fifty": asked which value, then the new amount replaces this payment's delta.
      expect(t.say("nahi, chaalis rupaye")).toEqual([{ replyId: "clarify_field", values: { field: "correction_field", reason: "ambiguous" } }]);
      expect(readback(t.say("chaalis rupaye mile")))
        .toMatchObject({ kind: "add_payment", deltaPaise: 4000, receivedPaise: 8000, remainingPaise: 4000 });
      t.say("haan");
      expect(t.model.state).toBe("SAVED");
      expect(readBatch("3")).toMatchObject({ status: "FOUND", batch: { receivedPaise: 8000, revision: 2 } });
    });
  });

  it("a named batch wins over the selected one", () => {
    withMemoryStorage(() => {
      seed("3");
      seed("4", { ...S3, receivedPaise: 0 });
      const t = new Turn();
      t.select("4");
      expect(readback(t.say("Batch teen mein pachaas rupaye aur mile"))).toMatchObject({ batchId: "3", receivedPaise: 9000 });
    });
  });

  it("P22: rejected pieces on the selected batch change no money", () => {
    withMemoryStorage(() => {
      seed("3");
      const t = new Turn();
      t.select("3");
      expect(readback(t.say("Do piece reject hue")))
        .toMatchObject({ kind: "set_rejected", batchId: "3", rejectedCount: 2, remainingPaise: 8000 });
    });
  });

  it("P23: a balance question with no batch asks which, and a selection answers it", () => {
    withMemoryStorage(() => {
      seed("2", S3, "2026-11-29T00:00:00Z");
      seed("3", S3, "2026-11-29T01:00:00Z");
      seed("4", { ...S3, receivedPaise: 6000 });
      const t = new Turn();
      expect(t.say("Is batch ka kitna baaki hai")).toEqual([{ replyId: "clarify_field", values: { field: "batch", reason: "missing" } }]);
      expect(t.select("3")).toEqual([expect.objectContaining({ replyId: "query_balance", values: expect.objectContaining({ batchId: "3", remainingPaise: 8000 }) })]);
      const u = new Turn();
      u.say("Is batch ka kitna baaki hai");
      expect(u.say("teen")).toEqual([expect.objectContaining({ replyId: "query_balance", values: expect.objectContaining({ batchId: "3", remainingPaise: 8000 }) })]);
      const v = new Turn();
      v.say("Is batch ka kitna baaki hai");
      expect(v.say("batch do")).toEqual([expect.objectContaining({ replyId: "query_balance", values: expect.objectContaining({ batchId: "2" }) })]);
      const w = new Turn();
      w.say("Is batch ka kitna baaki hai");
      expect(w.say("dusra")).toEqual([expect.objectContaining({ replyId: "query_balance", values: expect.objectContaining({ batchId: "4" }) })]);
      const explanation = new Turn();
      expect(explanation.say("Hisaab samjhao")).toEqual([{ replyId: "clarify_field", values: { field: "batch", reason: "missing" } }]);
      expect(ids(explanation.say("दूसरा"))).toEqual(["explain_gross", "explain_received", "explain_remaining", "rejected_count"]);
    });
  });

  it("resumes an amendment when the requested batch is spoken as an ordinal", () => {
    withMemoryStorage(() => {
      seed("2", S3, "2026-11-29T00:00:00Z");
      seed("3", S3, "2026-11-29T01:00:00Z");
      const t = new Turn();
      expect(t.say("pachaas rupaye aur mile")).toEqual([{ replyId: "clarify_field", values: { field: "batch", reason: "missing" } }]);
      expect(readback(t.say("dusra"))).toMatchObject({ kind: "add_payment", batchId: "2", receivedPaise: 9000 });
      expect(readBatch("2")).toMatchObject({ status: "FOUND", batch: { receivedPaise: 4000, revision: 1 } });
    });
  });

  it("does not guess when the requested ordinal is missing; it keeps asking for a real batch", () => {
    withMemoryStorage(() => {
      seed("3");
      const t = new Turn();
      t.say("Is batch ka kitna baaki hai");
      expect(t.say("dusra")).toEqual([{ replyId: "clarify_field", values: { field: "batch", reason: "invalid" } }]);
      expect(t.say("teen")).toEqual([expect.objectContaining({ replyId: "query_balance", values: expect.objectContaining({ batchId: "3" }) })]);
    });
  });

  it("P24: Hisaab samjhao explains the saved batch, not the unsaved ₹7 edit, then re-reads the edit", () => {
    withMemoryStorage(() => {
      seed("3");
      const t = new Turn();
      t.select("3");
      expect(readback(t.say("Batch teen ka rate saat rupaye")))
        .toMatchObject({ kind: "correct_rate", batchId: "3", ratePaise: 700, remainingPaise: 10000 });
      const replies = t.say("Hisaab samjhao");
      expect(replies.filter((r) => r.replyId.startsWith("explain_"))).toEqual([
        { replyId: "explain_gross", values: { batchId: "3", pieces: 20, ratePaise: 600, grossPaise: 12000 } },
        { replyId: "explain_received", values: { batchId: "3", receivedPaise: 4000 } },
        { replyId: "explain_remaining", values: { batchId: "3", remainingPaise: 8000 } },
      ]);
      expect(readback(replies)).toMatchObject({ kind: "correct_rate", ratePaise: 700 });
      expect(readBatch("3")).toMatchObject({ status: "FOUND", batch: { ratePaise: 600, revision: 1 } });
    });
  });
});
