// Lane A acceptance: W01–W08 from the frozen inventory, driven through the controller with
// an app loop that runs apply/lookup effects against the in-memory store stand-in.
import { describe, expect, it } from "vitest";
import type { BatchTarget, SaveSimulation, WorkflowEffect, WorkflowEvent } from "../../src/contract";
import { casesFor } from "../fixtures/acceptance";
import { FakeStore, Harness, P01, fakeDeps, savedBatch } from "./fakes";

const expected = Object.fromEntries(casesFor("workflow").map((c) => [c.id, c.expected as string]));
const title = (id: string) => `${id}: ${expected[id]}`;

/** The app's side of the loop: it executes store effects and feeds the results back. */
class App {
  readonly deps = fakeDeps();
  readonly store: FakeStore = this.deps.store;
  readonly h = new Harness(this.deps);
  /** Simulation used for the next apply calls, in order (then "none"). */
  simulations: SaveSimulation[] = [];
  /** Runs after each store write attempt, e.g. to make later reads fail. */
  afterApply: () => void = () => {};
  private depth = 0;

  send(...events: WorkflowEvent[]): WorkflowEffect[] {
    const out: WorkflowEffect[] = [];
    for (const e of events) {
      const fx = this.h.send(e);
      out.push(...fx);
      if (this.depth > 20) throw new Error("effect loop did not settle");
      this.depth += 1;
      for (const f of fx) {
        if (f.type === "apply") {
          const result = this.store.apply(f.change, this.simulations.shift() ?? "none");
          this.afterApply();
          out.push(...this.send({ type: "apply_result", opId: f.change.opId, result }));
        } else if (f.type === "lookup") {
          out.push(...this.send({ type: "lookup_result", opId: f.change.opId, result: this.store.lookup(f.change) }));
        }
      }
      this.depth -= 1;
    }
    return out;
  }

  get model() { return this.h.model; }
  replies() { return this.h.all("reply").map((e) => e.reply.replyId); }
  applies() { return this.h.all("apply"); }
}

const heard = (sessionId: string, segmentId: number, text: string): WorkflowEvent =>
  ({ type: "final_transcript", transcript: { sessionId, segmentId, text } });
const create = (fields: object): WorkflowEvent =>
  ({ type: "parsed", result: { kind: "draft", intent: "create", fields, target: null } });
const correct = (fields: object): WorkflowEvent =>
  ({ type: "parsed", result: { kind: "draft", intent: "correct", fields, target: null } });
const pay = (deltaPaise: number, target: BatchTarget | null): WorkflowEvent =>
  ({ type: "parsed", result: { kind: "add_payment", deltaPaise, target } });
const haan: WorkflowEvent = { type: "parsed", result: { kind: "confirm" } };
const rehneDo: WorkflowEvent = { type: "parsed", result: { kind: "cancel" } };
const done = (draftRevision: number): WorkflowEvent => ({ type: "readback_completed", draftRevision, reducedFunction: false });
const batch3 = () => savedBatch("3", { ...P01, rejectedCount: 0, source: "voice" });

function withBatch3(): App {
  const app = new App();
  app.store.seed(batch3());
  return app;
}

function read3(app: App) {
  const r = app.store.readBatch("3");
  if (r.status !== "FOUND") throw new Error(`batch 3 is ${r.status}`);
  return r.batch;
}

describe("acceptance: workflow", () => {
  it(title("W01"), () => {
    const app = new App();
    app.send({ type: "listen", purpose: "create" }, heard("s1", 0, "bees piece…"), create(P01));
    // Mic stopped while the read-back speaks; a "haan" heard or parsed now is no consent.
    expect(app.h.effects.findIndex((e) => e.type === "stop_mic"))
      .toBeLessThan(app.h.effects.findIndex((e) => e.type === "reply" && e.reply.replyId === "readback"));
    app.send(heard("s1", 1, "haan"), haan);
    expect(app.applies()).toHaveLength(0);
    // Consent from an earlier revision: correct, then complete the OLD read-back and say haan.
    const old = app.model.draftRevision;
    app.send(correct({ ratePaise: 700 }), done(old), haan);
    expect(app.applies()).toHaveLength(0);
    expect(app.store.records.size).toBe(0);
    // Only explicit consent after the CURRENT read-back completes commits.
    app.send(done(app.model.draftRevision));
    expect(app.applies()).toHaveLength(0);
    app.send(haan);
    expect(app.applies()).toHaveLength(1);
    expect(app.model.state).toBe("SAVED");
  });

  it(title("W02"), () => {
    const app = new App();
    app.send(create(P01));
    app.send(done(app.model.draftRevision));
    expect(app.model.confirmationRevision).toBe(app.model.draftRevision);
    const fx = app.send(correct({ ratePaise: 700 }));
    expect(app.model.confirmationRevision).toBeNull();
    // The complete revised draft is read back: 20 × ₹7 = ₹140, ₹40 received, ₹100 remaining.
    expect(fx.find((e) => e.type === "reply")).toMatchObject({
      reply: { replyId: "readback", values: { pieces: 20, ratePaise: 700, receivedPaise: 4000, grossPaise: 14000, remainingPaise: 10000 } },
      draftRevision: app.model.draftRevision,
    });
  });

  it(title("W03"), () => {
    const app = withBatch3();
    app.simulations = ["ack_lost_after_write"];
    app.send(pay(5000, { kind: "spoken", reference: "3" }));
    app.send(done(app.model.draftRevision), haan);
    const original = app.applies()[0]!.change;
    // The write landed but its acknowledgement was lost; resolution used the original op ID.
    for (const e of [...app.h.all("apply"), ...app.h.all("lookup")]) expect(e.change).toEqual(original);
    // A retry of the same frozen change is idempotent at the store.
    app.store.apply(original);
    const b = read3(app);
    expect(b.receivedPaise).toBe(9000);
    expect(b.history.filter((x) => x.opId === original.opId)).toHaveLength(1);
    expect(b.history).toHaveLength(1);
    expect(app.store.writes).toBe(1);
    expect(app.model.state).toBe("SAVED");
  });

  it(title("W04"), () => {
    const app = withBatch3();
    const before = [...app.store.records];
    app.simulations = ["fail_before_write"];
    app.send(pay(5000, { kind: "spoken", reference: "3" }));
    app.send(done(app.model.draftRevision), haan);
    expect(app.model.state).toBe("SAVE_FAILED");
    expect(app.replies()).toContain("save_failed");
    expect(app.replies()).not.toContain("saved");
    expect([...app.store.records]).toEqual(before);
    expect(app.model.draft).not.toBeNull(); // the unsaved draft stays on screen only
  });

  it(title("W05"), () => {
    const app = withBatch3();
    app.simulations = ["ack_lost_after_write"];
    app.afterApply = () => app.store.failReads.add("3"); // reads fail after the possible write
    app.send(pay(5000, { kind: "spoken", reference: "3" }));
    app.send(done(app.model.draftRevision), haan);
    expect(app.model.state).toBe("UNVERIFIED");
    expect(app.replies()).toContain("unverified");
    expect(app.replies()).not.toContain("saved");
    // No new mutation and no retry while the lookup is inconclusive.
    app.send(pay(1000, { kind: "spoken", reference: "3" }), haan);
    expect(app.applies()).toHaveLength(1);
    expect(app.model.state).toBe("UNVERIFIED");
    // Once reads work, the next interaction looks the original ID up first; it resolves — no second write.
    app.store.failReads.delete("3");
    const original = app.applies()[0]!.change;
    app.send({ type: "listen", purpose: "query" });
    expect(app.h.all("lookup").every((e) => e.change === original)).toBe(true);
    expect(app.model.state).toBe("SAVED");
    expect(app.store.writes).toBe(1);
    expect(read3(app).receivedPaise).toBe(9000);
  });

  it(title("W06"), () => {
    const app = withBatch3();
    app.simulations = ["ack_lost_after_write"];
    app.afterApply = () => app.store.failReads.add("3"); // reads fail after the possible write
    app.send(pay(5000, { kind: "spoken", reference: "3" }));
    app.send(done(app.model.draftRevision), haan);
    expect(app.model.state).toBe("UNVERIFIED");
    const lookupsBefore = app.h.all("lookup").length;
    app.send(rehneDo);
    // The pending operation is checked; nothing claims it was not saved.
    expect(app.h.all("lookup").length).toBeGreaterThan(lookupsBefore);
    expect(app.replies()).not.toContain("cancelled");
    expect(app.model.pendingOperation).not.toBeNull();
    // When storage reads again, the pending operation's lookup shows it WAS saved.
    app.store.failReads.delete("3");
    app.send({ type: "listen", purpose: "query" });
    expect(app.replies().at(-1)).toBe("saved");
    expect(app.store.writes).toBe(1);
  });

  it(title("W07"), () => {
    const app = new App();
    app.send(heard("s1", 0, "bees piece diye chhe rupaye chaalis mile"), create(P01));
    app.send(done(app.model.draftRevision), heard("s2", 0, "haan"), haan);
    expect(app.applies()).toHaveLength(1);
    // The same final segment delivered again is not parsed again; stale "haan" events save nothing.
    const parses = app.h.all("parse").length;
    app.send(heard("s2", 0, "haan"), heard("s1", 0, "bees piece diye chhe rupaye chaalis mile"), haan, haan);
    expect(app.h.all("parse")).toHaveLength(parses);
    expect(app.applies()).toHaveLength(1);
    expect(app.store.writes).toBe(1);
  });

  it(title("W08"), () => {
    // After a refresh only canonical storage remains: batch 3 is corrupt and batch 4 is gone.
    for (const [setup, id, status] of [
      [(s: FakeStore) => s.corrupt("3"), "3", "unreadable"],
      [(_s: FakeStore) => undefined, "4", "missing"],
    ] as const) {
      const app = new App();
      setup(app.store);
      app.send({ type: "select_batch", batchId: id }, { type: "parsed", result: { kind: "explain", target: null } });
      const replies = app.h.all("reply").map((e) => e.reply);
      expect(replies.map((r) => r.replyId)).toEqual(["unreadable_record", "clarify_field"]);
      expect(replies[0]?.values).toEqual({ batchId: id, status });
      expect(replies[1]?.values).toEqual({ field: "batch", reason: "invalid" });
      expect(replies.some((r) => "remainingPaise" in r.values || "grossPaise" in r.values)).toBe(false);
    }
  });
});
