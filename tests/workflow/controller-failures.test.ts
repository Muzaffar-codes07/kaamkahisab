import { describe, expect, it } from "vitest";
import type { ApplyResult, FrozenChange, LookupResult, WorkflowEvent } from "../../src/contract";
import { Harness, P01, fakeDeps, savedBatch } from "./fakes";

const confirm: WorkflowEvent = { type: "parsed", result: { kind: "confirm" } };
const cancel: WorkflowEvent = { type: "parsed", result: { kind: "cancel" } };
const changed: WorkflowEvent = { type: "storage_changed", change: { key: "kkh.batch.3", batchId: "3" } };
const complete = (h: Harness) => h.send({ type: "readback_completed", draftRevision: h.model.draftRevision, reducedFunction: false });
function payment(amount = 5000) {
  const deps = fakeDeps();
  deps.store.seed(savedBatch("3", { ...P01, rejectedCount: 0, source: "voice" }));
  const h = new Harness(deps);
  h.send({ type: "parsed", result: { kind: "add_payment", deltaPaise: amount, target: { kind: "spoken", reference: "3" } } });
  return { h, deps };
}
function saving() {
  const context = payment(); complete(context.h); context.h.send(confirm);
  return { ...context, change: context.h.model.pendingOperation! };
}
function applyResult(h: Harness, change: FrozenChange, result: ApplyResult) { return h.send({ type: "apply_result", opId: change.opId, result }); }
function lookup(h: Harness, change: FrozenChange, result: LookupResult) {
  return h.send({ type: "lookup_result", opId: change.opId, result });
}
const replies = (h: Harness) => h.all("reply").map(e => e.reply.replyId);

describe("workflow: known failure, uncertain outcome and retry", () => {
  it("KNOWN_FAILED: retains the unsaved draft, shows SAVE_FAILED, makes no receipt or write", () => {
    const { h, deps, change } = saving(); const draft = h.model.draft;
    applyResult(h, change, deps.store.apply(change, "fail_before_write"));
    expect(h.model).toMatchObject({ state: "SAVE_FAILED", pendingOperation: null, confirmationRevision: null });
    expect(h.model.draft).toBe(draft); expect(h.model.lastReply?.replyId).toBe("save_failed");
    expect(deps.store.writes).toBe(0); expect(replies(h)).not.toContain("saved");
    h.send(confirm); expect(h.all("apply")).toHaveLength(1);
  });
  it("known-failure retry requires a fresh completed read-back and explicit confirmation", () => {
    const { h, deps, change } = saving(); const revision = h.model.draftRevision;
    applyResult(h, change, deps.store.apply(change, "fail_before_write"));
    h.send({ type: "listen", purpose: "confirm" });
    expect(h.model.state).toBe("READBACK"); expect(h.model.draftRevision).toBeGreaterThan(revision);
    h.send(confirm); expect(h.all("apply")).toHaveLength(1);
    complete(h); h.send(confirm); expect(h.all("apply")).toHaveLength(2);
    expect(h.model.pendingOperation?.opId).not.toBe(change.opId);
  });
  it("UNVERIFIED: lookup is the first effect and carries the original frozen operation", () => {
    const { h, deps, change } = saving();
    const fx = applyResult(h, change, deps.store.apply(change, "ack_lost_after_write"));
    expect(fx).toEqual([{ type: "lookup", change }]); expect(fx[0] && "change" in fx[0] && fx[0].change).toBe(change);
    expect(h.model).toMatchObject({ state: "UNVERIFIED", pendingOperation: change, confirmationRevision: null });
    expect(Object.isFrozen(change)).toBe(true); expect(Object.isFrozen(change.payload)).toBe(true);
    expect(replies(h)).not.toContain("saved");
  });
  it("FOUND: resolves a lost acknowledgement without applying payment again", () => {
    const { h, deps, change } = saving();
    applyResult(h, change, deps.store.apply(change, "ack_lost_after_write"));
    lookup(h, change, deps.store.lookup(change));
    expect(h.model.state).toBe("SAVED"); expect(deps.store.writes).toBe(1);
    const read = deps.store.readBatch("3");
    expect(read.status === "FOUND" && [read.batch.receivedPaise, read.batch.history.length]).toEqual([9000, 1]);
    expect(h.all("apply")).toHaveLength(1); expect(h.model.lastReply?.values.remainingPaise).toBe(3000);
  });
  it("ABSENT: retries exactly the same object, ID, target, payload and base revision once", () => {
    const { h, deps, change } = saving();
    applyResult(h, change, { status: "UNVERIFIED", reason: "commit unknown" });
    const absent = deps.store.lookup(change); expect(absent.status).toBe("ABSENT");
    const fx = lookup(h, change, absent);
    expect(fx).toEqual([{ type: "apply", change }]); expect(h.model.pendingOperation).toBe(change);
    expect(h.model).toMatchObject({ state: "SAVING", applyInFlight: true });
    lookup(h, change, absent); expect(h.all("apply")).toHaveLength(2);
    applyResult(h, change, deps.store.apply(change)); expect(h.model.state).toBe("SAVED");
    expect(deps.store.writes).toBe(1);
  });
  it("UNREADABLE: stays uncertain, never means absent, and does not loop lookups automatically", () => {
    const { h, deps, change } = saving();
    applyResult(h, change, deps.store.apply(change, "ack_lost_after_write")); deps.store.corrupt("3");
    lookup(h, change, deps.store.lookup(change));
    expect(h.model.state).toBe("UNVERIFIED"); expect(h.model.pendingOperation).toBe(change);
    expect(h.model.lastReply?.replyId).toBe("unverified"); expect(h.all("lookup")).toHaveLength(1);
    expect(h.all("apply")).toHaveLength(1); expect(replies(h)).not.toContain("saved");
    h.send({ type: "listen", purpose: "confirm" }); expect(h.all("lookup")).toHaveLength(2);
  });
  it("unresolved operation blocks every new mutation, selection, query and recognition parse", () => {
    const { h, change } = saving();
    applyResult(h, change, { status: "UNVERIFIED", reason: "unknown" }); const draft = h.model.draft;
    const attempts: WorkflowEvent[] = [
      confirm, { type: "select_batch", batchId: "9" }, { type: "typed_fields", fields: { ratePaise: 999 } },
      { type: "parsed", result: { kind: "draft", intent: "create", fields: P01, target: null } },
      { type: "parsed", result: { kind: "query", target: { kind: "spoken", reference: "3" } } },
      { type: "final_transcript", transcript: { sessionId: "s-late", segmentId: 0, text: "haan" } },
      { type: "speech_error", message: "mic failed" },
    ];
    h.send(...attempts);
    expect(h.model.draft).toBe(draft); expect(h.model.pendingOperation).toBe(change);
    expect(h.model.selectedBatchId).toBeNull(); expect(h.all("parse")).toHaveLength(0);
    expect(h.all("apply")).toHaveLength(1); expect(h.all("lookup")).toHaveLength(1);
  });
  it("unsolicited, duplicate and wrong-op result events cannot settle another operation", () => {
    const { h, deps, change } = saving();
    lookup(h, change, { status: "ABSENT" }); expect(h.model.state).toBe("SAVING");
    applyResult(h, { ...change, opId: "wrong" }, deps.store.apply(change)); expect(h.model.state).toBe("SAVING");
    applyResult(h, change, deps.store.apply(change)); expect(h.model.state).toBe("SAVED");
    applyResult(h, change, { status: "KNOWN_FAILED", reason: "late" }); expect(h.model.state).toBe("SAVED");
  });
  it("a VERIFIED claim with a mismatched batch/history cannot produce Saved", () => {
    const { h, deps, change } = saving();
    const other = savedBatch("9", { ...P01, rejectedCount: 0, source: "voice" });
    applyResult(h, change, { status: "VERIFIED", batch: other });
    expect(h.model.state).toBe("UNVERIFIED"); expect(h.all("lookup")).toHaveLength(1);
    const real = deps.store.apply(change); expect(real.status).toBe("VERIFIED");
    if (real.status !== "VERIFIED") throw Error("fake store setup failed");
    const entry = real.batch.history[0]!;
    lookup(h, change, { status: "FOUND", batch: real.batch, entry: { ...entry, change: { ...change, batchId: "9" } } });
    expect(h.model.state).toBe("UNVERIFIED"); expect(replies(h)).not.toContain("saved");
  });
  it("INVALID: the offending field gets clarification, retains the draft and clears consent", () => {
    const { h, change } = saving();
    applyResult(h, change, { status: "INVALID", issues: [{ code: "receipt_above_gross", field: "receivedPaise" }] });
    expect(h.model).toMatchObject({ state: "DRAFT", requestedField: "receivedPaise", pendingOperation: null, confirmationRevision: null });
    h.send(confirm); expect(h.all("apply")).toHaveLength(1);
  });
});

describe("workflow: cancellation settles the pending write first", () => {
  it("cancel during SAVING waits for its result; an early ABSENT cannot establish cancellation", () => {
    const { h, deps, change } = saving(); const draft = h.model.draft;
    h.send(cancel); lookup(h, change, { status: "ABSENT" });
    expect(h.model).toMatchObject({ state: "SAVING", cancelRequested: true }); expect(h.model.draft).toBe(draft);
    expect(replies(h)).not.toContain("cancelled"); expect(h.all("lookup")).toHaveLength(0);
    applyResult(h, change, deps.store.apply(change));
    expect(h.model.state).toBe("SAVED"); expect(replies(h)).not.toContain("cancelled");
  });
  it("cancel plus a proven pre-write failure safely discards the unsaved draft", () => {
    const { h, deps, change } = saving(); h.send(cancel);
    applyResult(h, change, deps.store.apply(change, "fail_before_write"));
    expect(h.model).toMatchObject({ state: "IDLE", draft: null, pendingOperation: null });
    expect(h.model.lastReply?.replyId).toBe("cancelled"); expect(deps.store.writes).toBe(0);
  });
  it("cancel during UNVERIFIED with FOUND reports the actual save without undoing it", () => {
    const { h, deps, change } = saving(); applyResult(h, change, deps.store.apply(change, "ack_lost_after_write")); h.send(cancel);
    lookup(h, change, deps.store.lookup(change));
    expect(h.model.state).toBe("SAVED"); expect(replies(h)).not.toContain("cancelled"); expect(deps.store.writes).toBe(1);
  });
  it("cancel during UNVERIFIED with conclusive ABSENT discards without retrying", () => {
    const { h, deps, change } = saving(); applyResult(h, change, { status: "UNVERIFIED", reason: "unknown" }); h.send(cancel);
    lookup(h, change, deps.store.lookup(change));
    expect(h.model).toMatchObject({ state: "IDLE", draft: null }); expect(h.model.lastReply?.replyId).toBe("cancelled");
    expect(h.all("apply")).toHaveLength(1); expect(deps.store.writes).toBe(0);
  });
  it("cancel with unreadable status keeps the operation unresolved and never claims nothing saved", () => {
    const { h, deps, change } = saving(); applyResult(h, change, deps.store.apply(change, "ack_lost_after_write")); h.send(cancel);
    deps.store.failReads.add("3"); lookup(h, change, deps.store.lookup(change));
    expect(h.model.state).toBe("UNVERIFIED"); expect(h.model.pendingOperation).toBe(change);
    expect(replies(h)).not.toContain("cancelled"); expect(replies(h)).not.toContain("saved");
  });
});

describe("workflow: conflict and external storage changes require fresh consent", () => {
  it("CONFLICT: re-reads a fresh base and the retained delta; never silently rebases a write", () => {
    const { h, deps, change } = saving();
    deps.store.seed(savedBatch("3", { ...P01, receivedPaise: 5000, rejectedCount: 0, source: "voice" }, 2));
    applyResult(h, change, deps.store.apply(change));
    expect(h.model).toMatchObject({ state: "READBACK", pendingOperation: null, confirmationRevision: null });
    expect(h.model.draft).toMatchObject({ baseRevision: 2, paymentDeltaPaise: 5000, values: { receivedPaise: 10000 } });
    expect(replies(h)).toContain("conflict"); h.send(confirm); expect(h.all("apply")).toHaveLength(1);
    complete(h); h.send(confirm); expect(h.model.pendingOperation).toMatchObject({ expectedRevision: 2, payload: { deltaPaise: 5000 } });
    expect(h.model.pendingOperation?.opId).not.toBe(change.opId);
  });
  it("lookup CONFLICT requires reconciliation and no old-operation retry", () => {
    const { h, deps, change } = saving(); applyResult(h, change, { status: "UNVERIFIED", reason: "unknown" });
    deps.store.seed(savedBatch("3", { ...P01, rejectedCount: 0, source: "voice" }, 2));
    expect(deps.store.lookup(change).status).toBe("CONFLICT"); lookup(h, change, deps.store.lookup(change));
    expect(h.model.state).toBe("READBACK"); expect(h.model.pendingOperation).toBeNull(); expect(h.all("apply")).toHaveLength(1);
  });
  it("external change reloads canonical data, voids old consent, and reads a new revision", () => {
    const { h, deps } = payment(); complete(h); const old = h.model.draftRevision;
    deps.store.seed(savedBatch("3", { ...P01, receivedPaise: 5000, rejectedCount: 0, source: "voice" }, 2));
    const fx = h.send(changed);
    expect(fx).toContainEqual({ type: "reload_records" });
    expect(h.model).toMatchObject({ state: "READBACK", confirmationRevision: null, suspended: false });
    expect(h.model.draft?.baseRevision).toBe(2); expect(h.model.lastReply?.values.receivedPaise).toBe(10000);
    h.send({ type: "readback_completed", draftRevision: old, reducedFunction: false }, confirm);
    expect(h.all("apply")).toHaveLength(0);
    complete(h); h.send(confirm); expect(h.all("apply")).toHaveLength(1);
  });
  it("unreadable external data suspends edits and preserves intention until a valid reload", () => {
    const { h, deps } = payment(); complete(h); deps.store.corrupt("3"); h.send(changed);
    expect(h.model).toMatchObject({ state: "DRAFT", suspended: true, confirmationRevision: null });
    const draft = h.model.draft; h.send({ type: "typed_fields", fields: { ratePaise: 999 } }, confirm);
    expect(h.model.draft).toBe(draft); expect(h.all("apply")).toHaveLength(0);
    deps.store.seed(savedBatch("3", { ...P01, rejectedCount: 0, source: "voice" }, 3));
    h.send({ type: "listen", purpose: "amend" }); expect(h.model.state).toBe("READBACK"); expect(h.model.draft?.baseRevision).toBe(3);
  });
  it("external change while saving preserves the frozen operation until its result and lookup", () => {
    const { h, deps, change } = saving(); h.send(changed);
    expect(h.model.pendingOperation).toBe(change); expect(h.model.suspended).toBe(true);
    h.send({ type: "select_batch", batchId: "4" }); expect(h.model.selectedBatchId).toBeNull();
    const verified = deps.store.apply(change); applyResult(h, change, verified);
    expect(h.model.state).toBe("UNVERIFIED"); expect(h.all("lookup")).toHaveLength(1);
    lookup(h, change, deps.store.lookup(change)); expect(h.model.state).toBe("SAVED"); expect(deps.store.writes).toBe(1);
  });
  it("external deletion/ABSENT never automatically recreates an already confirmed operation", () => {
    const deps = fakeDeps(); const h = new Harness(deps);
    h.send({ type: "parsed", result: { kind: "draft", intent: "create", fields: P01, target: null } }); complete(h); h.send(confirm);
    const change = h.model.pendingOperation!; const result = deps.store.apply(change, "ack_lost_after_write");
    applyResult(h, change, result); h.send(changed); deps.store.records.clear();
    lookup(h, change, deps.store.lookup(change));
    expect(h.model.state).toBe("READBACK"); expect(h.model.pendingOperation).toBeNull();
    expect(h.all("apply")).toHaveLength(1); expect(replies(h)).toContain("conflict");
  });
  it("storage read exceptions become unreadable, retain the draft and never claim a balance", () => {
    const { deps } = payment(); const h = new Harness({ ...deps, readBatch: () => { throw Error("access denied"); } });
    expect(() => h.send({ type: "parsed", result: { kind: "query", target: { kind: "spoken", reference: "3" } } })).not.toThrow();
    expect(replies(h)).toContain("unreadable_record"); expect(replies(h)).not.toContain("query_balance");
  });
  it("external change of an incomplete payment never reads back an invented zero delta", () => {
    const { h } = payment(0); h.send(changed);
    expect(h.model).toMatchObject({ state: "DRAFT", requestedField: "receivedPaise" });
    expect(replies(h)).not.toContain("readback"); h.send(confirm); expect(h.all("apply")).toHaveLength(0);
  });
  it("speech_error retains the draft, discloses voice unavailability and never grants consent", () => {
    const { h } = payment(); complete(h); const draft = h.model.draft;
    h.send({ type: "speech_error", message: "microphone denied" }, confirm);
    expect(h.model.draft).toBe(draft); expect(h.model).toMatchObject({ state: "DRAFT", confirmationRevision: null });
    expect(h.model.lastReply?.replyId).toBe("voice_unavailable"); expect(h.all("apply")).toHaveLength(0);
  });
  it.each(["create", "amend"])("speech-error recovery: %s replay reads unchanged values afresh before any consent", kind => {
    const h = kind === "amend" ? payment().h : new Harness();
    if (kind === "create") h.send({ type: "parsed", result: { kind: "draft", intent: "create", fields: P01, target: null } });
    complete(h); const oldRevision = h.model.draftRevision; const originalDraft = h.model.draft;
    h.send({ type: "speech_error", message: "microphone denied" }, { type: "parsed", result: { kind: "replay" } });
    expect(h.model).toMatchObject({ state: "READBACK", confirmationRevision: null });
    expect(h.model.draft).toBe(originalDraft); expect(h.model.draftRevision).toBeGreaterThan(oldRevision);
    expect(h.model.lastReply?.replyId).toBe("readback");
    h.send({ type: "readback_completed", draftRevision: oldRevision, reducedFunction: false }, confirm);
    expect(h.all("apply")).toHaveLength(0);
    complete(h); h.send(confirm); expect(h.all("apply")).toHaveLength(1);
  });
});
