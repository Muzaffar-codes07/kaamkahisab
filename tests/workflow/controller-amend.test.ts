// Lane A: amending, targeting, querying and cancelling (TRD §2, §3). Each test names its rule.
import { describe, expect, it } from "vitest";
import type { BatchTarget, WorkflowEvent } from "../../src/contract";
import { Harness, P01, fakeDeps, savedBatch } from "./fakes";

const batch3 = () => savedBatch("3", { ...P01, rejectedCount: 0, source: "voice" });
const spoken = (reference: string): BatchTarget => ({ kind: "spoken", reference });
const pay = (deltaPaise: number, target: BatchTarget | null = null): WorkflowEvent =>
  ({ type: "parsed", result: { kind: "add_payment", deltaPaise, target } });
const reject = (rejectedCount: number, target: BatchTarget | null = null): WorkflowEvent =>
  ({ type: "parsed", result: { kind: "set_rejected", rejectedCount, target } });
const correct = (fields: object, target: BatchTarget | null = null): WorkflowEvent =>
  ({ type: "parsed", result: { kind: "draft", intent: "correct", fields, target } });
const ask = (kind: "query" | "explain", target: BatchTarget | null = null): WorkflowEvent =>
  ({ type: "parsed", result: { kind, target } });
const haan: WorkflowEvent = { type: "parsed", result: { kind: "confirm" } };
const rehneDo: WorkflowEvent = { type: "parsed", result: { kind: "cancel" } };
const done = (draftRevision: number): WorkflowEvent => ({ type: "readback_completed", draftRevision, reducedFunction: false });

function withBatch3() {
  const deps = fakeDeps();
  deps.store.seed(batch3());
  return { deps, h: new Harness(deps) };
}

/** Confirms the current read-back and applies the frozen change through the store stand-in. */
function confirmAndSave(h: Harness, deps: ReturnType<typeof fakeDeps>) {
  h.send(done(h.model.draftRevision), haan);
  const change = h.model.pendingOperation!;
  h.send({ type: "apply_result", opId: change.opId, result: deps.store.apply(change) });
  return change;
}

const replies = (h: Harness) => h.all("reply").map((e) => e.reply);

describe("workflow: batch targets", () => {
  it("target: no reference and no selection asks which batch, even when only one batch exists", () => {
    const { h } = withBatch3();
    h.send(ask("query"));
    expect(h.model.lastReply).toEqual({ replyId: "clarify_field", values: { field: "batch", reason: "missing" } });
    expect(h.model.requestedField).toBe("batch");
    expect(replies(h).some((r) => r.replyId === "query_balance")).toBe(false);
  });

  it("target: never the latest batch — an unmatched spoken reference is asked about", () => {
    const { deps, h } = withBatch3();
    deps.store.seed(savedBatch("4", { pieces: 10, rejectedCount: 0, ratePaise: 500, receivedPaise: 0, source: "voice" }));
    h.send(pay(5000, spoken("9")));
    expect(h.model.lastReply).toEqual({ replyId: "clarify_field", values: { field: "batch", reason: "invalid" } });
    expect(h.model.draft).toBeNull();
  });

  it("target: a spoken reference resolving to exactly one saved batch is used", () => {
    const { h } = withBatch3();
    h.send(pay(5000, spoken(" 3 ")));
    expect(h.model.draft?.target).toEqual({ kind: "selected", batchId: "3" });
  });

  it("target: an explicit selection is used when nothing is spoken", () => {
    const { h } = withBatch3();
    h.send({ type: "select_batch", batchId: "3" }, reject(2));
    expect(h.model.draft?.target).toEqual({ kind: "selected", batchId: "3" });
  });

  it("target: selecting a batch after 'which batch?' resumes the waiting request on it", () => {
    const { h } = withBatch3();
    h.send(ask("query"), { type: "select_batch", batchId: "3" });
    expect(h.model.lastReply?.replyId).toBe("query_balance");
    expect(h.model.awaitingBatch).toBeNull();
  });
});

describe("workflow: amending a saved batch", () => {
  it("add payment: 'batch teen mein pachaas aur mile' reads back +₹50 → ₹90 received, ₹30 left, and adds it once", () => {
    const { deps, h } = withBatch3();
    h.send(pay(5000, spoken("3")));
    expect(h.model.lastReply).toEqual({
      replyId: "readback",
      values: { pieces: 20, ratePaise: 600, receivedPaise: 9000, rejectedCount: 0, grossPaise: 12000, remainingPaise: 3000, kind: "add_payment", batchId: "3", deltaPaise: 5000 },
    });
    const change = confirmAndSave(h, deps);
    expect(change).toEqual({ opId: "op-1", batchId: "3", kind: "add_payment", expectedRevision: 1, payload: { deltaPaise: 5000, source: "voice" } });
    const saved = deps.store.readBatch("3");
    expect(saved.status === "FOUND" && [saved.batch.receivedPaise, saved.batch.history.length]).toEqual([9000, 1]);
    expect(h.model.state).toBe("SAVED");
  });

  it("add payment: a payment that would exceed the gross is asked about, never read back", () => {
    const { h } = withBatch3();
    h.send(pay(9000, spoken("3"))); // ₹40 + ₹90 > ₹120
    expect(h.model).toMatchObject({ state: "DRAFT", requestedField: "receivedPaise" });
    expect(replies(h).some((r) => r.replyId === "readback")).toBe(false);
  });

  it("add payment: a zero or negative payment is asked about", () => {
    const { h } = withBatch3();
    h.send(pay(0, spoken("3")));
    expect(h.model.lastReply).toEqual({ replyId: "clarify_field", values: { field: "receivedPaise", reason: "invalid" } });
  });

  it("set rejected: 'do piece reject hue' sets the count to 2 and leaves the money unchanged", () => {
    const { deps, h } = withBatch3();
    h.send({ type: "select_batch", batchId: "3" }, reject(2));
    expect(h.model.lastReply?.values).toMatchObject({ rejectedCount: 2, remainingPaise: 8000, grossPaise: 12000, kind: "set_rejected" });
    const change = confirmAndSave(h, deps);
    expect(change).toMatchObject({ kind: "set_rejected", expectedRevision: 1, payload: { rejectedCount: 2 } });
  });

  it("set rejected: more rejected than pieces is asked about", () => {
    const { h } = withBatch3();
    h.send({ type: "select_batch", batchId: "3" }, reject(25));
    expect(h.model).toMatchObject({ state: "DRAFT", requestedField: "rejectedCount" });
  });

  it("rate correction: a saved batch's new rate is read back in full and saved against its revision", () => {
    const { deps, h } = withBatch3();
    h.send(correct({ ratePaise: 700 }, spoken("3")));
    expect(h.model.lastReply?.values).toMatchObject({ ratePaise: 700, grossPaise: 14000, remainingPaise: 10000, kind: "correct_rate" });
    expect(confirmAndSave(h, deps)).toMatchObject({ kind: "correct_rate", expectedRevision: 1, payload: { ratePaise: 700, source: "voice" } });
  });

  it("rate correction: a correction naming no rate asks which field", () => {
    const { h } = withBatch3();
    h.send(correct({ pieces: 25 }, spoken("3")));
    expect(h.model.lastReply).toEqual({ replyId: "clarify_field", values: { field: "correction_field", reason: "ambiguous" } });
  });

  it("correction: correcting an amend draft after its read-back clears consent and re-reads it", () => {
    const { h } = withBatch3();
    h.send(correct({ ratePaise: 700 }, spoken("3")));
    const old = h.model.draftRevision;
    h.send(done(old), correct({ ratePaise: 800 }), haan);
    expect(h.model).toMatchObject({ state: "READBACK", confirmationRevision: null, draftRevision: old + 1 });
    expect(h.model.lastReply?.values).toMatchObject({ ratePaise: 800, remainingPaise: 12000 });
    expect(h.all("apply")).toHaveLength(0);
  });

  it("follow-up: a second amend with no reference stays on the open draft's batch", () => {
    const { h } = withBatch3();
    h.send(pay(5000, spoken("3")), pay(6000));
    expect(h.model.draft?.target).toEqual({ kind: "selected", batchId: "3" });
    expect(h.model.lastReply?.values).toMatchObject({ deltaPaise: 6000, receivedPaise: 10000 });
  });

  it("keypad fallback: a typed correction to an amend draft marks the change typed", () => {
    const { deps, h } = withBatch3();
    h.send(correct({ ratePaise: 700 }, spoken("3")), { type: "typed_fields", fields: { ratePaise: 750 } });
    expect(confirmAndSave(h, deps)).toMatchObject({ kind: "correct_rate", payload: { ratePaise: 750, source: "typed" } });
  });
});

describe("workflow: amendments keep their batch (S3 check fixes)", () => {
  const clarify = (field: string, fields: object = {}): WorkflowEvent =>
    ({ type: "parsed", result: { kind: "clarify", field, reason: "ambiguous", fields } as never });
  const answer = (fields: object): WorkflowEvent =>
    ({ type: "parsed", result: { kind: "draft", intent: "create", fields, target: null } });

  it("clarification: a question during a rate amendment keeps its kind, base revision and batch", () => {
    const { deps, h } = withBatch3();
    h.send(correct({ ratePaise: 700 }, spoken("3")), done(1), clarify("ratePaise"));
    expect(h.model.draft).toMatchObject({ kind: "correct_rate", target: { kind: "selected", batchId: "3" }, baseRevision: 1 });
    expect(h.model).toMatchObject({ state: "DRAFT", requestedField: "ratePaise", confirmationRevision: null });
    h.send(haan);
    expect(h.all("apply")).toHaveLength(0);
    h.send(answer({ ratePaise: 650 }));
    expect(h.model.lastReply?.values).toMatchObject({ kind: "correct_rate", batchId: "3", ratePaise: 650 });
    expect(confirmAndSave(h, deps)).toMatchObject({ kind: "correct_rate", batchId: "3", expectedRevision: 1, payload: { ratePaise: 650 } });
  });

  it("selection: choosing another batch abandons the open amendment; the old 'haan' applies nothing", () => {
    const { deps, h } = withBatch3();
    deps.store.seed(savedBatch("4", { pieces: 10, rejectedCount: 0, ratePaise: 500, receivedPaise: 0, source: "voice" }));
    h.send({ type: "select_batch", batchId: "3" }, pay(5000), done(1), { type: "select_batch", batchId: "4" }, haan);
    expect(h.all("apply")).toHaveLength(0);
    expect(h.model).toMatchObject({ state: "IDLE", draft: null, selectedBatchId: "4" });
    expect(h.model.lastReply?.replyId).toBe("cancelled");
  });

  it("selection: re-selecting the amendment's own batch keeps it", () => {
    const { h } = withBatch3();
    h.send({ type: "select_batch", batchId: "3" }, pay(5000), done(1), { type: "select_batch", batchId: "3" });
    expect(h.model).toMatchObject({ state: "AWAITING_CONFIRM", confirmationRevision: 1 });
  });

  it("payment amount: the answer to 'how much was paid?' becomes this payment, added once", () => {
    const { deps, h } = withBatch3();
    h.send(pay(0, spoken("3")));
    expect(h.model).toMatchObject({ state: "DRAFT", requestedField: "receivedPaise" });
    h.send(answer({ receivedPaise: 5000 }));
    expect(h.model.lastReply?.values).toMatchObject({ kind: "add_payment", batchId: "3", deltaPaise: 5000, receivedPaise: 9000, remainingPaise: 3000 });
    expect(confirmAndSave(h, deps)).toMatchObject({ kind: "add_payment", payload: { deltaPaise: 5000 } });
  });

  it("payment amount: correcting a too-large payment replaces the delta rather than stacking it", () => {
    const { h } = withBatch3();
    h.send(pay(9000, spoken("3")), answer({ receivedPaise: 2000 }));
    expect(h.model.lastReply?.values).toMatchObject({ deltaPaise: 2000, receivedPaise: 6000, remainingPaise: 6000 });
  });

  it("spoken reference: one readable match plus an unreadable record with the same ID is ambiguous", () => {
    const { deps, h } = withBatch3();
    deps.store.seed(savedBatch("b7", { pieces: 10, rejectedCount: 0, ratePaise: 500, receivedPaise: 0, source: "voice" }));
    deps.store.corrupt("B7"); // a second record whose ID also case-folds to "b7"
    h.send(pay(5000, spoken("B7")));
    expect(h.model.lastReply).toEqual({ replyId: "clarify_field", values: { field: "batch", reason: "ambiguous" } });
    expect(h.model.draft).toBeNull();
  });
});

describe("workflow: queries never mutate", () => {
  it("query: the balance comes from the canonical saved batch and nothing is written", () => {
    const { deps, h } = withBatch3();
    const before = [...deps.store.records];
    h.send({ type: "select_batch", batchId: "3" }, ask("query"));
    expect(h.model.lastReply).toEqual({
      replyId: "query_balance",
      values: { batchId: "3", pieces: 20, ratePaise: 600, receivedPaise: 4000, rejectedCount: 0, grossPaise: 12000, remainingPaise: 8000 },
    });
    expect([...deps.store.records]).toEqual(before);
    expect(h.all("apply")).toHaveLength(0);
    expect(h.model.draft).toBeNull();
  });

  it("explain: Hisaab samjhao speaks each explanation row of the saved batch", () => {
    const { h } = withBatch3();
    h.send(ask("explain", spoken("3")));
    expect(replies(h).map((r) => r.replyId)).toEqual(["explain_gross", "explain_received", "explain_remaining", "rejected_count"]);
    expect(replies(h)[0]?.values).toEqual({ batchId: "3", pieces: 20, ratePaise: 600, grossPaise: 12000 });
  });

  it("query during a pending draft: answered, then the draft is read back afresh before any 'haan' counts", () => {
    const { h } = withBatch3();
    h.send({ type: "parsed", result: { kind: "draft", intent: "create", fields: { pieces: 5, ratePaise: 1000, receivedPaise: 0 }, target: null } });
    h.send(done(h.model.draftRevision));
    const old = h.model.draftRevision;
    h.send(ask("query", spoken("3")));
    expect(h.model).toMatchObject({ state: "READBACK", confirmationRevision: null, draftRevision: old + 1 });
    expect(replies(h).slice(-2).map((r) => r.replyId)).toEqual(["query_balance", "readback"]);
    h.send(haan, done(old), haan);
    expect(h.all("apply")).toHaveLength(0);
  });

  it("missing record: the selected batch is gone → no figures, say so, ask for a valid batch", () => {
    const { h } = withBatch3();
    h.send({ type: "select_batch", batchId: "7" }, ask("query"));
    expect(replies(h)).toEqual([
      { replyId: "unreadable_record", values: { batchId: "7", status: "missing" } },
      { replyId: "clarify_field", values: { field: "batch", reason: "invalid" } },
    ]);
    expect(h.model.selectedBatchId).toBeNull();
  });

  it("unreadable record: a corrupt spoken batch gives no balance and no write", () => {
    const { deps, h } = withBatch3();
    deps.store.corrupt("5");
    h.send(pay(5000, spoken("5")));
    expect(replies(h)[0]).toEqual({ replyId: "unreadable_record", values: { batchId: "5", status: "unreadable" } });
    expect(h.model.draft).toBeNull();
    expect(h.all("apply")).toHaveLength(0);
  });

  it("unreadable record: stored values that fail validation are not turned into a balance", () => {
    const { deps, h } = withBatch3();
    deps.store.seed(savedBatch("6", { pieces: 2, rejectedCount: 0, ratePaise: 100, receivedPaise: 900, source: "voice" }));
    h.send(ask("query", spoken("6")));
    expect(replies(h).some((r) => r.replyId === "query_balance")).toBe(false);
    expect(replies(h)[0]).toEqual({ replyId: "unreadable_record", values: { batchId: "6", status: "unreadable" } });
  });
});

describe("workflow: cancel", () => {
  it("rehne do: discards an uncommitted draft; nothing is applied", () => {
    const { h } = withBatch3();
    h.send(pay(5000, spoken("3")), done(1), rehneDo, haan);
    expect(h.model).toMatchObject({ state: "IDLE", draft: null });
    expect(replies(h).at(-1)?.replyId).toBe("cancelled");
    expect(h.all("apply")).toHaveLength(0);
  });

  it("rehne do: after a save there is nothing to cancel, so nothing saved is denied", () => {
    const { deps, h } = withBatch3();
    h.send(pay(5000, spoken("3")));
    confirmAndSave(h, deps);
    expect(h.send(rehneDo)).toEqual([]);
    expect(h.model.state).toBe("SAVED");
  });

  it("rehne do: also drops a request waiting for 'which batch?'", () => {
    const { h } = withBatch3();
    h.send(ask("query"), rehneDo, { type: "select_batch", batchId: "3" });
    expect(h.model.awaitingBatch).toBeNull();
    expect(replies(h).some((r) => r.replyId === "query_balance")).toBe(false);
  });
});
