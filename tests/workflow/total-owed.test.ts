// #66: "कुल कितना बाकी है?" answers the total across saved batches. Same rules as every other
// figure: exact paise, records that don't calculate are counted and left out, nothing is selected.
import { describe, expect, it } from "vitest";
import type { WorkflowEvent } from "../../src/contract";
import { Harness, P01, fakeDeps, savedBatch } from "./fakes";

const total: WorkflowEvent = { type: "parsed", result: { kind: "query_total" } };
const haan: WorkflowEvent = { type: "parsed", result: { kind: "confirm" } };
const done = (draftRevision: number): WorkflowEvent => ({ type: "readback_completed", draftRevision, reducedFunction: false });
const replies = (h: Harness) => h.all("reply").map((e) => e.reply);
const batch = (id: string, values: Partial<typeof P01> = {}) => savedBatch(id, { ...P01, rejectedCount: 0, source: "voice", ...values } as never);

describe("workflow: the total owed (#66)", () => {
  it("adds what is owed on every saved batch, without selecting any", () => {
    const deps = fakeDeps(); deps.store.seed(batch("1")); deps.store.seed(batch("2", { ratePaise: 700 } as never));
    const h = new Harness(deps);
    h.send(total);
    expect(h.model.lastReply).toEqual({ replyId: "total_owed", values: { status: "ok", totalPaise: 8000 + 10000, batchCount: 2, skippedCount: 0 } });
    expect(h.model.selectedBatchId).toBeNull();
  });
  it("with nothing saved, the total is zero batches, not a guess", () => {
    const h = new Harness(fakeDeps());
    h.send(total);
    expect(h.model.lastReply?.values).toEqual({ status: "ok", totalPaise: 0, batchCount: 0, skippedCount: 0 });
  });
  it("an unreadable record or one that doesn't calculate is counted and left out", () => {
    const deps = fakeDeps(); deps.store.seed(batch("1")); deps.store.seed(batch("2")); deps.store.corrupt("2");
    deps.store.seed(batch("3", { pieces: 1, ratePaise: 100, receivedPaise: 500 } as never)); // received more than earned
    const h = new Harness(deps);
    h.send(total);
    expect(h.model.lastReply?.values).toEqual({ status: "ok", totalPaise: 8000, batchCount: 1, skippedCount: 2 });
  });
  it("an unreadable list is said plainly, and a total past exact paise is never stated", () => {
    const unreadable = new Harness({ ...fakeDeps(), listBatches: () => ({ status: "UNREADABLE", reason: "test" }) });
    unreadable.send(total);
    expect(unreadable.model.lastReply?.values).toEqual({ status: "unreadable" });
    const deps = fakeDeps();
    for (const id of ["1", "2"]) deps.store.seed(batch(id, { pieces: 1, ratePaise: 5_000_000_000_000_000, receivedPaise: 0 } as never));
    const huge = new Harness(deps);
    huge.send(total);
    expect(huge.model.lastReply?.values).toEqual({ status: "too_large" });
  });
  it("asked during a read-back: answered, then the draft is read back afresh before any 'haan' counts", () => {
    const deps = fakeDeps(); deps.store.seed(batch("1"));
    const h = new Harness(deps);
    h.send({ type: "parsed", result: { kind: "draft", intent: "create", fields: { pieces: 5, ratePaise: 1000, receivedPaise: 0 }, target: null } });
    h.send(done(h.model.draftRevision));
    const old = h.model.draftRevision;
    h.send(total);
    expect(h.model).toMatchObject({ state: "READBACK", confirmationRevision: null, draftRevision: old + 1 });
    expect(replies(h).slice(-2).map((r) => r.replyId)).toEqual(["total_owed", "readback"]);
    expect(h.model.draft?.values).toMatchObject({ pieces: 5, ratePaise: 1000, receivedPaise: 0 });
    h.send(haan, done(old), haan);
    expect(h.all("apply")).toHaveLength(0);
  });
  it("while a save is unresolved, nothing is answered (S4)", () => {
    const deps = fakeDeps();
    const h = new Harness(deps);
    h.send({ type: "parsed", result: { kind: "draft", intent: "create", fields: { pieces: 20, ratePaise: 600, receivedPaise: 4000 }, target: null } });
    h.send(done(h.model.draftRevision), haan);
    expect(h.model.state).toBe("SAVING");
    const before = h.model, spokenBefore = replies(h).length;
    h.send(total);
    expect(h.model).toEqual(before); expect(replies(h)).toHaveLength(spokenBefore);
  });
  it("answering 'which batch?' with the total drops that question; the selection stays", () => {
    const deps = fakeDeps(); deps.store.seed(batch("1"));
    const h = new Harness(deps);
    h.send({ type: "parsed", result: { kind: "query", target: null } });
    expect(h.model.requestedField).toBe("batch");
    h.send(total);
    expect(h.model).toMatchObject({ requestedField: null, awaitingBatch: null, selectedBatchId: null });
    expect(h.model.lastReply?.replyId).toBe("total_owed");
  });
});
