// Lane A: workflow controller, create path (TRD §3). Each test names the rule it covers.
import { describe, expect, it } from "vitest";
import type { WorkflowEvent } from "../../src/contract";
import { createWorkflow, transition } from "../../src/workflow";
import { FakeStore, Harness, P01, fakeDeps, savedBatch } from "./fakes";

const heard = (sessionId: string, segmentId: number, text = "…"): WorkflowEvent =>
  ({ type: "final_transcript", transcript: { sessionId, segmentId, text } });
const create = (fields: object): WorkflowEvent =>
  ({ type: "parsed", result: { kind: "draft", intent: "create", fields, target: null } });
const correct = (fields: object): WorkflowEvent =>
  ({ type: "parsed", result: { kind: "draft", intent: "correct", fields, target: null } });
const haan: WorkflowEvent = { type: "parsed", result: { kind: "confirm" } };
const done = (draftRevision: number, reducedFunction = false): WorkflowEvent =>
  ({ type: "readback_completed", draftRevision, reducedFunction });

/** Drives P01 to AWAITING_CONFIRM. */
function readyToConfirm(h = new Harness()): Harness {
  h.send({ type: "listen", purpose: "create" }, heard("s1", 0), create(P01));
  h.send(done(h.model.draftRevision));
  return h;
}

describe("workflow: start and listening", () => {
  it("createWorkflow starts IDLE with nothing in memory", () => {
    const m = createWorkflow();
    expect(m).toMatchObject({ state: "IDLE", draft: null, draftRevision: 0, confirmationRevision: null, pendingOperation: null });
  });

  it("listen: the mic starts LISTENING with a remembered purpose", () => {
    const h = new Harness();
    h.send({ type: "listen", purpose: "create" });
    expect(h.model.state).toBe("LISTENING");
    expect(h.model.listenPurpose).toBe("create");
  });

  it("final segments: each final segment is parsed once per recognition session", () => {
    const h = new Harness();
    h.send(heard("s1", 0, "bees piece diye"), heard("s1", 0, "bees piece diye"), heard("s1", 1, "chhe rupaye"));
    h.send(heard("s2", 0, "haan")); // same segment number, new session: a new segment
    expect(h.all("parse").map((p) => p.text)).toEqual(["bees piece diye", "chhe rupaye", "haan"]);
  });

  it("final segments: no segment is forgotten, however long the session runs", () => {
    const h = new Harness();
    for (let i = 0; i <= 600; i += 1) h.send(heard("s1", i, `segment ${i}`));
    h.send(heard("s1", 0, "segment 0"));
    expect(h.all("parse")).toHaveLength(601);
  });

  it("final segments: a late final from an earlier session is stale and dropped", () => {
    const h = new Harness();
    h.send(heard("s1", 0, "bees piece"), heard("s2", 0, "haan"), heard("s1", 1, "late"));
    expect(h.all("parse").map((p) => p.text)).toEqual(["bees piece", "haan"]);
  });

  it("final segments: the parse effect carries state, draft fields, requested field and selection", () => {
    const h = new Harness();
    h.send({ type: "select_batch", batchId: "3" }, create({ pieces: 20, ratePaise: 600 }), heard("s1", 0, "chaalis mile"));
    expect(h.all("parse")[0]?.context).toEqual({
      state: "DRAFT", draft: { pieces: 20, ratePaise: 600 }, requestedField: "receivedPaise", selectedBatchId: "3",
    });
  });
});

describe("workflow: DRAFT guards", () => {
  it("DRAFT: a missing field gets one clarification and no read-back", () => {
    const h = new Harness();
    const fx = h.send(create({ pieces: 20, ratePaise: 600 }));
    expect(h.model.state).toBe("DRAFT");
    expect(fx.filter((e) => e.type === "reply")).toEqual([
      { type: "reply", reply: { replyId: "clarify_field", values: { field: "receivedPaise", reason: "missing" } }, draftRevision: 1 },
    ]);
  });

  it("DRAFT: the answer to the question merges into the draft and then reads back", () => {
    const h = new Harness();
    h.send(create({ pieces: 20, ratePaise: 600 }), create({ receivedPaise: 4000 }));
    expect(h.model.state).toBe("READBACK");
    expect(h.model.draft?.values).toMatchObject(P01);
  });

  it("DRAFT: a parser clarification keeps the fields and asks that question", () => {
    const h = new Harness();
    h.send({ type: "parsed", result: { kind: "clarify", field: "receivedPaise", reason: "missing", fields: { pieces: 20, ratePaise: 600 } } });
    expect(h.model).toMatchObject({ state: "DRAFT", requestedField: "receivedPaise" });
    expect(h.model.draft?.values).toMatchObject({ pieces: 20, ratePaise: 600 });
  });

  it("DRAFT: an invalid draft (received above gross) is asked about, never read back", () => {
    const h = new Harness();
    const fx = h.send(create({ pieces: 20, ratePaise: 600, receivedPaise: 13000 }));
    expect(h.model.state).toBe("DRAFT");
    expect(fx.some((e) => e.type === "reply" && e.reply.replyId === "readback")).toBe(false);
    expect(h.model.lastReply).toEqual({
      replyId: "clarify_field",
      values: { field: "receivedPaise", reason: "invalid", issueCode: "receipt_above_gross", grossPaise: 12000 },
    });
  });

  it("DRAFT: a per-dozen rate is not used; the rate is asked again", () => {
    const h = new Harness();
    h.send({ type: "parsed", result: { kind: "unsupported_rate_basis", basis: "dozen", fields: { pieces: 24, ratePaise: 3000, receivedPaise: 0 } } });
    expect(h.model).toMatchObject({ state: "DRAFT", requestedField: "ratePaise" });
    expect(h.model.draft?.values.ratePaise).toBeUndefined();
    expect(h.model.lastReply?.replyId).toBe("unsupported_rate_basis");
  });

  it("DRAFT: incoming pieces ask handed-over-or-came-in; incoming material keeps no payable batch", () => {
    const h = new Harness();
    h.send({ type: "parsed", result: { kind: "incoming_or_handed_over", fields: { pieces: 20 } } });
    expect(h.model.lastReply?.replyId).toBe("incoming_or_handed_over");
    h.send({ type: "parsed", result: { kind: "incoming_not_supported" } });
    expect(h.model).toMatchObject({ state: "IDLE", draft: null });
  });
});

describe("workflow: read-back and consent", () => {
  it("read-back: a complete valid draft is read back in full with the calculated remaining amount", () => {
    const h = new Harness();
    const fx = h.send(create(P01));
    expect(h.model.state).toBe("READBACK");
    expect(fx).toEqual([
      { type: "stop_mic" },
      {
        type: "reply", draftRevision: 1,
        reply: { replyId: "readback", values: { ...P01, rejectedCount: 0, grossPaise: 12000, remainingPaise: 8000 } },
      },
    ]);
  });

  it("mic off while speaking: the mic is stopped before every reply and stays off during READBACK", () => {
    const h = new Harness();
    h.send(create(P01));
    for (const [i, e] of h.effects.entries()) if (e.type === "reply") expect(h.effects[i - 1]).toEqual({ type: "stop_mic" });
    expect(h.send({ type: "listen", purpose: "confirm" })).toEqual([{ type: "stop_mic" }]);
    expect(h.model.state).toBe("READBACK");
  });

  it("mic off while speaking: a final transcript heard during READBACK is dropped, not parsed", () => {
    const h = new Harness();
    h.send(create(P01));
    expect(h.send(heard("s1", 5, "haan"))).toEqual([{ type: "stop_mic" }]);
    expect(h.all("parse")).toHaveLength(0);
  });

  it("mic off while speaking: a segment dropped during READBACK stays consumed after the read-back ends", () => {
    const h = new Harness();
    h.send(create(P01), heard("s1", 5, "haan"), done(1));
    expect(h.send(heard("s1", 5, "haan"))).toEqual([]);
    expect(h.all("parse")).toHaveLength(0);
    expect(h.model.state).toBe("AWAITING_CONFIRM");
    expect(h.all("apply")).toHaveLength(0);
  });

  it("consent: 'haan' while the read-back is still speaking saves nothing", () => {
    const h = new Harness();
    h.send(create(P01), haan);
    expect(h.model.state).toBe("READBACK");
    expect(h.all("apply")).toHaveLength(0);
  });

  it("consent: completion of an older revision's read-back does not open consent", () => {
    const h = new Harness();
    h.send(create(P01));
    const old = h.model.draftRevision;
    h.send(correct({ ratePaise: 700 }), done(old), haan);
    expect(h.model.state).toBe("READBACK");
    expect(h.model.confirmationRevision).toBeNull();
    expect(h.all("apply")).toHaveLength(0);
  });

  it("consent: 'haan' after the current read-back completes freezes one change and applies it", () => {
    const h = readyToConfirm();
    expect(h.model).toMatchObject({ state: "AWAITING_CONFIRM", confirmationRevision: h.model.draftRevision });
    const fx = h.send(haan);
    expect(fx).toEqual([{
      type: "apply",
      change: {
        opId: "op-1", batchId: "1", kind: "create", expectedRevision: null,
        payload: { ...P01, rejectedCount: 0, source: "voice", createdAt: "2026-11-29T10:00:00.000Z" },
      },
    }]);
    expect(h.model.state).toBe("SAVING");
    expect(h.model.pendingOperation).toEqual(fx[0] && "change" in fx[0] ? fx[0].change : null);
  });

  it("correction: a correction after read-back clears confirmation and re-reads the full revised draft", () => {
    const h = readyToConfirm();
    const before = h.model.draftRevision;
    const fx = h.send(correct({ ratePaise: 700 }));
    expect(h.model).toMatchObject({ state: "READBACK", confirmationRevision: null, draftRevision: before + 1 });
    expect(fx.find((e) => e.type === "reply")).toEqual({
      type: "reply", draftRevision: before + 1,
      reply: { replyId: "readback", values: { pieces: 20, ratePaise: 700, receivedPaise: 4000, rejectedCount: 0, grossPaise: 14000, remainingPaise: 10000 } },
    });
  });

  it("correction: an invalid correction goes back through DRAFT checks before any read-back", () => {
    const h = readyToConfirm();
    h.send(correct({ ratePaise: 100 })); // 20 × ₹1 = ₹20 < ₹40 received
    expect(h.model).toMatchObject({ state: "DRAFT", confirmationRevision: null, requestedField: "receivedPaise" });
  });

  it("stale haan: a 'haan' meant for the earlier revision never saves the corrected draft", () => {
    const h = readyToConfirm();
    h.send(correct({ ratePaise: 700 }), haan);
    expect(h.all("apply")).toHaveLength(0);
    h.send(done(h.model.draftRevision), haan);
    expect(h.all("apply")).toHaveLength(1);
    const change = h.all("apply")[0]?.change;
    expect(change?.kind === "create" && change.payload.ratePaise).toBe(700);
  });

  it("stale haan: repeated 'haan' while saving or after saved creates no second operation", () => {
    const h = readyToConfirm();
    h.send(haan, haan);
    const change = h.model.pendingOperation!;
    const store = new FakeStore();
    const result = store.apply(change);
    h.send({ type: "apply_result", opId: change.opId, result }, haan, haan);
    expect(h.model.state).toBe("SAVED");
    expect(h.all("apply")).toHaveLength(1);
  });

  it("reduced mode: with no TTS the caption discloses it and consent still needs an explicit 'haan'", () => {
    const h = new Harness();
    h.send(create(P01));
    const fx = h.send(done(h.model.draftRevision, true));
    expect(fx).toContainEqual({ type: "reply", reply: { replyId: "tts_unavailable", values: {} }, draftRevision: 1 });
    expect(h.model.state).toBe("AWAITING_CONFIRM");
    expect(h.all("apply")).toHaveLength(0);
    h.send(haan);
    expect(h.all("apply")).toHaveLength(1);
  });

  it("replay: replaying the read-back re-gates consent on its completion", () => {
    const h = readyToConfirm();
    h.send({ type: "parsed", result: { kind: "replay" } });
    expect(h.model).toMatchObject({ state: "READBACK", confirmationRevision: null });
    h.send(haan);
    expect(h.all("apply")).toHaveLength(0);
  });

  it("replay: completion of the read-back that was replaced by a replay opens no consent", () => {
    const h = readyToConfirm();
    const old = h.model.draftRevision;
    const fx = h.send({ type: "parsed", result: { kind: "replay" } });
    const replayRevision = h.model.draftRevision;
    expect(replayRevision).toBe(old + 1);
    expect(fx.find((e) => e.type === "reply")?.draftRevision).toBe(replayRevision);
    h.send(done(old), haan);
    expect(h.model.state).toBe("READBACK");
    expect(h.all("apply")).toHaveLength(0);
    h.send(done(replayRevision), haan);
    expect(h.all("apply")).toHaveLength(1);
  });

  it("a question during the read-back keeps her other figures and clears only the one in question", () => {
    const h = readyToConfirm();
    // For an edit, the parser sends her other figures (the draft minus the one being asked).
    h.send({ type: "parsed", result: { kind: "clarify", field: "ratePaise", reason: "ambiguous", fields: { pieces: 20, receivedPaise: 4000 } } });
    expect(h.model.state).toBe("DRAFT");
    expect(h.model.requestedField).toBe("ratePaise");
    expect(h.model.confirmationRevision).toBeNull();
    expect(h.model.draft?.values).toMatchObject({ pieces: 20, receivedPaise: 4000 });
    expect(h.model.draft?.values.ratePaise).toBeUndefined();
    h.send({ type: "parsed", result: { kind: "draft", intent: "create", target: null, fields: { ratePaise: 700 } } });
    expect(h.model.state).toBe("READBACK");
    expect(h.model.draft?.values).toMatchObject({ pieces: 20, ratePaise: 700, receivedPaise: 4000 });
  });

  it("a per-dozen rate during the read-back keeps pieces and payment, and asks for a per-piece rate", () => {
    const h = readyToConfirm();
    h.send({ type: "parsed", result: { kind: "unsupported_rate_basis", basis: "dozen", fields: { pieces: 20, receivedPaise: 4000 } } });
    expect(h.model.requestedField).toBe("ratePaise");
    expect(h.model.lastReply?.replyId).toBe("unsupported_rate_basis");
    expect(h.model.draft?.values).toMatchObject({ pieces: 20, receivedPaise: 4000 });
    expect(h.model.draft?.values.ratePaise).toBeUndefined();
  });

  it("not understood after a press with no draft: the turn ends and the status leaves LISTENING", () => {
    const h = new Harness();
    h.send({ type: "listen", purpose: "create" });
    expect(h.model.state).toBe("LISTENING");
    h.send({ type: "parsed", result: { kind: "not_understood" } });
    expect(h.model.lastReply?.replyId).toBe("not_understood");
    expect(h.model.state).toBe("IDLE");
  });

  it("a NEW batch spoken during the read-back starts fresh: it never inherits the old batch's figures", () => {
    const h = readyToConfirm();
    // "Tees piece diye, saat ya aath rupaye har piece": the parser sends only the new batch's figures.
    h.send({ type: "parsed", result: { kind: "clarify", field: "ratePaise", reason: "ambiguous", fields: { pieces: 30 } } });
    expect(h.model.draft?.values).toMatchObject({ pieces: 30 });
    expect(h.model.draft?.values.receivedPaise).toBeUndefined();
    expect(h.model.draft?.values.ratePaise).toBeUndefined();
    expect(h.model.confirmationRevision).toBeNull();
  });

  it("a NEW batch with a per-dozen rate during the read-back starts fresh too", () => {
    const h = readyToConfirm();
    h.send({ type: "parsed", result: { kind: "unsupported_rate_basis", basis: "dozen", fields: { pieces: 24 } } });
    expect(h.model.draft?.values).toMatchObject({ pieces: 24 });
    expect(h.model.draft?.values.receivedPaise).toBeUndefined();
    expect(h.model.requestedField).toBe("ratePaise");
  });

  it("not understood: the app says so and the draft is kept", () => {
    const h = readyToConfirm();
    const draft = h.model.draft;
    h.send({ type: "parsed", result: { kind: "not_understood" } });
    expect(h.model.lastReply?.replyId).toBe("not_understood");
    expect(h.model.draft).toBe(draft);
  });
});

describe("workflow: saving (create path)", () => {
  it("SAVED: only a VERIFIED result for the pending op ID shows Saved, with the saved figures", () => {
    const deps = fakeDeps();
    const h = readyToConfirm(new Harness(deps));
    h.send(haan);
    const change = h.model.pendingOperation!;
    h.send({ type: "apply_result", opId: "someone-else", result: deps.store.apply({ ...change, opId: "x", batchId: "9" }) });
    expect(h.model.state).toBe("SAVING");
    h.send({ type: "apply_result", opId: change.opId, result: deps.store.apply(change) });
    expect(h.model).toMatchObject({ state: "SAVED", draft: null, pendingOperation: null });
    expect(h.model.lastReply).toEqual({
      replyId: "saved",
      values: { batchId: "1", pieces: 20, ratePaise: 600, receivedPaise: 4000, rejectedCount: 0, grossPaise: 12000, remainingPaise: 8000 },
    });
  });

  it("batch IDs: a new batch gets the next speakable number after every saved or unreadable record", () => {
    const deps = fakeDeps();
    deps.store.seed(savedBatch("2", { pieces: 1, rejectedCount: 0, ratePaise: 100, receivedPaise: 0, source: "voice" }));
    deps.store.corrupt("4");
    const h = readyToConfirm(new Harness(deps));
    h.send(haan);
    expect(h.model.pendingOperation?.batchId).toBe("5");
  });

  it("keypad fallback: typed fields mark the batch typed", () => {
    const h = new Harness();
    h.send(create({ pieces: 20, ratePaise: 600 }), { type: "typed_fields", fields: { receivedPaise: 4000 } });
    h.send(done(h.model.draftRevision), haan);
    const change = h.all("apply")[0]?.change;
    expect(change?.kind === "create" && change.payload.source).toBe("typed");
  });

  it("selection: the batch she has just confirmed and saved becomes the selected one", () => {
    const deps = fakeDeps();
    const h = readyToConfirm(new Harness(deps));
    expect(h.model.selectedBatchId).toBeNull();
    h.send(haan);
    const change = h.model.pendingOperation!;
    expect(h.model.selectedBatchId).toBeNull(); // not before the save is verified
    h.send({ type: "apply_result", opId: change.opId, result: deps.store.apply(change) });
    expect(h.model.state).toBe("SAVED");
    expect(h.model.selectedBatchId).toBe(change.batchId);
  });

  it("purity: transition never mutates the model it is given", () => {
    const m = Object.freeze(createWorkflow());
    expect(() => transition(m, create(P01), fakeDeps())).not.toThrow();
    expect(m.state).toBe("IDLE");
  });
});
