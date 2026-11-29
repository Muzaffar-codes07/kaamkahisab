// Lane A app runtime, core (S1): parse, reply, speech, not-ready lanes. Each test names its rule.
import { describe, expect, it } from "vitest";
import { developerFallback } from "../../src/app/runtime";
import { FakeSpeech, heard, makeRuntime, notImplemented } from "./fakes";
import { fakeDeps } from "../workflow/fakes";

const SENTENCE = "bees piece diye chhe rupaye chaalis mile";

describe("app runtime: parse and reply", () => {
  it("parse effect: a final transcript is parsed with the workflow's context and fed back as `parsed`", async () => {
    const seen: string[] = [];
    const { runtime } = makeRuntime({
      parse: (words, context) => {
        seen.push(`${words}|${context.state}`);
        return { kind: "draft", intent: "create", fields: { pieces: 20, ratePaise: 600, receivedPaise: 4000 }, target: null };
      },
    });
    runtime.dispatch(heard(SENTENCE));
    expect(seen).toEqual([`${SENTENCE}|IDLE`]);
    expect(runtime.view().model.state).toBe("READBACK");
    await runtime.idle();
  });

  it("reply: the caption is exactly the formatted text that is spoken", async () => {
    const { runtime, speech } = makeRuntime();
    runtime.dispatch(heard(SENTENCE));
    await runtime.idle();
    const caption = runtime.view().captions[0]!;
    expect(caption).toMatchObject({ replyId: "readback", developerFallback: false });
    expect(speech.spoken[0]).toBe(caption.text);
  });

  it("mic off while speaking: the mic is stopped before every spoken reply", async () => {
    const { runtime, speech } = makeRuntime();
    runtime.dispatch(heard(SENTENCE));
    await runtime.idle();
    const firstSpeak = speech.calls.findIndex((c) => c.startsWith("speak:"));
    expect(firstSpeak).toBeGreaterThan(0);
    expect(speech.calls[firstSpeak - 1]).toBe("stop");
  });

  it("read-back: only after the read-back is fully spoken does consent open, for that revision", async () => {
    const { runtime } = makeRuntime();
    runtime.dispatch(heard(SENTENCE));
    expect(runtime.view().model.state).toBe("READBACK");
    await runtime.idle();
    const model = runtime.view().model;
    expect(model.state).toBe("AWAITING_CONFIRM");
    expect(model.confirmationRevision).toBe(model.draftRevision);
  });

  it("explicit consent: a spoken 'haan' after the read-back leads to one save request", async () => {
    const { runtime, deps } = makeRuntime();
    runtime.dispatch(heard(SENTENCE));
    await runtime.idle();
    runtime.dispatch(heard("haan", 1));
    expect(runtime.view().model.state).toBe("SAVED");
    expect(runtime.view().model.pendingOperation).toBeNull();
    expect(deps.store.writes).toBe(1);
  });

  it("replies are spoken one after another, in order", async () => {
    const { runtime, speech } = makeRuntime();
    runtime.dispatch(heard(SENTENCE));
    runtime.dispatch(heard("rehne do", 1)); // dropped: the mic is off during READBACK
    await runtime.idle();
    runtime.dispatch(heard("rehne do", 2));
    await runtime.idle();
    expect(speech.spoken.map((t) => t.split("(")[0])).toEqual(["readback", "cancelled"]);
  });
});

describe("app runtime: reduced function", () => {
  it("reduced mode: a read-back that fails to speak still needs an explicit 'haan'", async () => {
    const speech = new FakeSpeech();
    speech.outcome = "reject";
    const { runtime } = makeRuntime({ speech });
    runtime.dispatch(heard(SENTENCE));
    await runtime.idle();
    const view = runtime.view();
    expect(view.model.state).toBe("AWAITING_CONFIRM");
    // The read-back stays on screen, with the "no voice" notice under it.
    expect(view.captions.map((c) => c.replyId)).toEqual(["readback", "tts_unavailable"]);
    expect(view.model.pendingOperation).toBeNull();
  });

  it("reduced mode: with no hi-IN voice nothing is spoken and consent stays explicit", async () => {
    const speech = new FakeSpeech();
    speech.voices = [];
    const { runtime } = makeRuntime({ speech });
    runtime.dispatch(heard(SENTENCE));
    await runtime.idle();
    expect(speech.spoken).toEqual([]);
    expect(runtime.view().model.state).toBe("AWAITING_CONFIRM");
    expect(runtime.view().model.pendingOperation).toBeNull();
  });
});

describe("app runtime: parts not built yet", () => {
  it("formatReply not ready: a marked developer caption is shown and never spoken", async () => {
    const { runtime, speech } = makeRuntime({ formatReply: notImplemented });
    runtime.dispatch(heard(SENTENCE));
    await runtime.idle();
    const view = runtime.view();
    expect(view.notReady).toContain("speech-text");
    expect(view.captions[0]).toMatchObject({ replyId: "readback", developerFallback: true });
    expect(view.captions[0]?.text.startsWith("[dev] readback")).toBe(true);
    expect(speech.spoken).toEqual([]);
    // A developer caption is no read-back: consent never opens, even for an explicit "haan".
    expect(view.model.state).toBe("READBACK");
    runtime.dispatch({ type: "parsed", result: { kind: "confirm" } });
    expect(runtime.view().model.pendingOperation).toBeNull();
  });

  it("parser not ready: the part is reported, nothing crashes and the conversation stays put", async () => {
    const { runtime } = makeRuntime({ parse: notImplemented });
    runtime.dispatch(heard(SENTENCE));
    await runtime.idle();
    expect(runtime.view().notReady).toEqual(["parser"]);
    expect(runtime.view().model.state).toBe("IDLE");
    expect(runtime.view().lastError).toBeNull();
  });

  it("money not ready: the workflow step is refused and the model is unchanged", async () => {
    const deps = { ...fakeDeps(), calculate: notImplemented };
    const { runtime } = makeRuntime({ workflowDeps: deps });
    const before = runtime.view().model;
    runtime.dispatch(heard(SENTENCE));
    await runtime.idle();
    expect(runtime.view().notReady).toEqual(["money"]);
    expect(runtime.view().model).toEqual({ ...before, heardSession: "s1", heardSegmentIds: [0] });
  });

  it("other failures are reported, not mistaken for a part that isn't built", () => {
    const { runtime } = makeRuntime({ parse: () => { throw new Error("boom"); } });
    runtime.dispatch(heard(SENTENCE));
    expect(runtime.view().lastError).toBe("boom");
    expect(runtime.view().notReady).toEqual([]);
  });

  it("developer fallback text lists the reply and its values", () => {
    expect(developerFallback("clarify_field", { field: "receivedPaise", reason: "missing" }))
      .toBe("[dev] clarify_field field=receivedPaise reason=missing");
  });
});

describe("app runtime: events while the read-back is still speaking", () => {
  const typed = (ratePaise: number) => ({ type: "typed_fields", fields: { ratePaise } }) as const;

  it("held speech: a 'haan' heard mid read-back is judged in READBACK and saves nothing", async () => {
    const speech = new FakeSpeech();
    speech.outcome = "hold";
    const { runtime } = makeRuntime({ speech });
    runtime.dispatch(heard(SENTENCE));
    await Promise.resolve();
    runtime.dispatch(heard("haan", 1));
    runtime.dispatch({ type: "parsed", result: { kind: "confirm" } });
    expect(runtime.view().model.state).toBe("READBACK");
    speech.finish();
    await runtime.idle();
    expect(runtime.view().model.state).toBe("AWAITING_CONFIRM");
    expect(runtime.view().model.pendingOperation).toBeNull();
  });

  it("superseded turn: a correction before the queued read-back starts means the old figures are never spoken", async () => {
    const { runtime, speech } = makeRuntime();
    runtime.dispatch(heard(SENTENCE)); // read-back for ₹6 queued, not yet started
    runtime.dispatch(typed(700)); // corrected before it plays
    await runtime.idle();
    expect(speech.spoken).toHaveLength(1);
    expect(speech.spoken[0]).toContain("ratePaise:700");
    expect(runtime.view().captions[0]?.text).toBe(speech.spoken[0]);
    expect(runtime.view().model.state).toBe("AWAITING_CONFIRM");
  });

  it("superseded turn: a correction mid read-back cancels it; only the revised read-back opens consent", async () => {
    const speech = new FakeSpeech();
    speech.outcome = "hold";
    const { runtime } = makeRuntime({ speech });
    runtime.dispatch(heard(SENTENCE));
    await Promise.resolve(); // the ₹6 read-back is now playing
    runtime.dispatch(typed(700));
    expect(speech.calls).toContain("cancelSpeech");
    const revised = runtime.view().model.draftRevision;
    await new Promise((r) => setTimeout(r, 0)); // the cancelled one settles; the ₹7 one starts
    expect(runtime.view().model).toMatchObject({ state: "READBACK", confirmationRevision: null });
    expect(speech.spoken.map((t) => t.includes("ratePaise:700"))).toEqual([false, true]);
    speech.finish();
    await runtime.idle();
    expect(runtime.view().model).toMatchObject({ state: "AWAITING_CONFIRM", confirmationRevision: revised });
  });

  it("held speech: a read-back that ends after dispose sends nothing", async () => {
    const speech = new FakeSpeech();
    speech.outcome = "hold";
    const { runtime } = makeRuntime({ speech });
    runtime.dispatch(heard(SENTENCE));
    await Promise.resolve();
    runtime.dispose();
    speech.finish();
    await runtime.idle();
    expect(runtime.view().model.state).toBe("READBACK");
  });
});

describe("app runtime: event order and shutdown", () => {
  it("queue: an event raised while another is handled waits its turn (no re-entry)", () => {
    const { runtime } = makeRuntime();
    const states: string[] = [];
    runtime.subscribe((v) => {
      states.push(v.model.state);
      if (states.length === 1) runtime.dispatch({ type: "select_batch", batchId: "3" });
    });
    runtime.dispatch(heard(SENTENCE));
    expect(runtime.view().model.selectedBatchId).toBe("3");
    expect(runtime.view().model.state).toBe("READBACK");
  });

  it("dispose: speech is cancelled, the mic stopped, and later events are ignored", async () => {
    const { runtime, speech } = makeRuntime();
    runtime.dispatch(heard(SENTENCE));
    runtime.dispose();
    await runtime.idle();
    expect(speech.calls).toContain("cancelSpeech");
    const state = runtime.view().model.state;
    runtime.dispatch(heard("haan", 1));
    expect(runtime.view().model.state).toBe(state);
  });
});
