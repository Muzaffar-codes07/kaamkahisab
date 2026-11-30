import { describe, expect, it, vi } from "vitest";
import type { AppPorts } from "../../src/app/runtime";
import type { ExternalStorageChange, SpeechEvent } from "../../src/contract";
import { FakeSpeech, fakeParse, heard, makeRuntime, notImplemented } from "./fakes";
import { fakeDeps, savedBatch, P01 } from "../workflow/fakes";
import { parse } from "../../src/parser";
import { formatReply } from "../../src/speech-text";

const SENTENCE = "bees piece diye chhe rupaye chaalis mile";
async function ready(overrides: Partial<AppPorts> = {}) {
  const context = makeRuntime(overrides); context.runtime.dispatch(heard(SENTENCE)); await context.runtime.idle(); return context;
}
function final(sessionId: string, segmentId: number, text: string): SpeechEvent {
  return { type: "final", transcript: { sessionId, segmentId, text } };
}
function storePorts(deps: ReturnType<typeof fakeDeps>): AppPorts["store"] {
  return {
    apply: (change, options) => deps.store.apply(change, options?.simulate ?? "none"),
    lookup: deps.store.lookup, listBatches: deps.store.listBatches, subscribeToExternalChanges: () => () => {},
  };
}

describe("app wiring: store effects and failures", () => {
  it("apply uses the selected pre-write simulation and returns the actual failure without Saved", async () => {
    const { runtime, deps } = await ready(); runtime.actions.setSimulation("fail_before_write");
    runtime.actions.confirm(); await runtime.idle();
    expect(runtime.view().model.state).toBe("SAVE_FAILED"); expect(deps.store.writes).toBe(0);
    expect(runtime.view().captions[0]?.replyId).toBe("save_failed");
  });
  it("lost acknowledgement applies once, looks up the original change and refreshes the saved batch list", async () => {
    const deps = fakeDeps(), original = storePorts(deps);
    const apply = vi.fn(original.apply), lookup = vi.fn(original.lookup);
    const { runtime } = await ready({ workflowDeps: deps, store: { ...original, apply, lookup } });
    runtime.actions.setSimulation("ack_lost_after_write"); runtime.actions.confirm(); await runtime.idle();
    expect(apply).toHaveBeenCalledOnce(); expect(apply.mock.calls[0]?.[1]).toEqual({ simulate: "ack_lost_after_write" });
    expect(lookup).toHaveBeenCalledOnce(); expect(lookup.mock.calls[0]?.[0]).toBe(apply.mock.calls[0]?.[0]);
    expect(runtime.view().model.state).toBe("SAVED"); expect(deps.store.writes).toBe(1);
    const list = runtime.view().batches;
    expect(list?.status === "READABLE" && list.batches.length).toBe(1);
    // The batch she confirmed is selected once the lookup verifies it.
    expect(runtime.view().model.selectedBatchId).toBe(apply.mock.calls[0]?.[0].batchId);
  });
  it("a thrown write that already committed is uncertain, then resolves by lookup without a second write", async () => {
    const deps = fakeDeps(), store = storePorts(deps), lookup = vi.fn(store.lookup);
    const { runtime } = await ready({ workflowDeps: deps, store: { ...store, lookup, apply: change => {
      deps.store.apply(change); throw Error("acknowledgement lost");
    } } });
    runtime.actions.confirm(); await runtime.idle();
    expect(lookup).toHaveBeenCalledOnce(); expect(deps.store.writes).toBe(1); expect(runtime.view().model.state).toBe("SAVED");
  });
  it("a failed lookup remains UNVERIFIED and never becomes absence or a fabricated Saved", async () => {
    const deps = fakeDeps(), store = storePorts(deps);
    const { runtime } = await ready({ workflowDeps: deps, store: { ...store,
      apply: change => deps.store.apply(change, "ack_lost_after_write"), lookup: () => { throw Error("read denied"); },
    } });
    runtime.actions.confirm(); await runtime.idle();
    expect(runtime.view().model.state).toBe("UNVERIFIED"); expect(runtime.view().captions[0]?.replyId).toBe("unverified");
    runtime.actions.setSimulation("fail_before_write"); expect(runtime.view().simulation).toBe("none");
    expect(deps.store.writes).toBe(1); expect(runtime.view().model.pendingOperation).not.toBeNull();
  });
  it("reload_records and external changes preserve unreadable rows without automatically selecting a batch", async () => {
    const deps = fakeDeps(), store = storePorts(deps); let changed: (change: ExternalStorageChange) => void = () => {};
    deps.store.seed(savedBatch("3", { ...P01, rejectedCount: 0, source: "voice" })); deps.store.corrupt("4");
    const { runtime } = makeRuntime({ workflowDeps: deps, store: { ...store,
      subscribeToExternalChanges: listener => { changed = listener; return () => {}; },
    } });
    const list = runtime.view().batches;
    expect(list?.status === "READABLE" && list.batches.map(b => b.id)).toEqual(["3"]);
    expect(list?.status === "READABLE" && list.unreadable.map(b => b.batchId)).toEqual(["4"]);
    runtime.actions.typedFields(P01); await runtime.idle(); const revision = runtime.view().model.draftRevision;
    deps.store.seed(savedBatch("5", { ...P01, rejectedCount: 0, source: "voice" }));
    changed({ key: "kkh.batch.5", batchId: "5" }); await runtime.idle();
    expect(runtime.view().model.draftRevision).toBeGreaterThan(revision);
    expect(runtime.view().model.selectedBatchId).toBeNull();
    const fresh = runtime.view().batches;
    expect(fresh?.status === "READABLE" && fresh.batches.map(b => b.id)).toEqual(["3", "5"]);
  });
  it("readBatch placeholders caught by the controller still mark store not-ready visibly", async () => {
    const deps = { ...fakeDeps(), readBatch: notImplemented };
    const { runtime } = makeRuntime({ workflowDeps: deps }); runtime.actions.selectBatch("3"); runtime.actions.queryBalance(); await runtime.idle();
    expect(runtime.view().notReady).toContain("store"); expect(runtime.view().model.pendingOperation).toBeNull();
  });
  it("list/subscribe/apply/lookup placeholders do not crash or count as success", async () => {
    const deps = fakeDeps(), store = storePorts(deps);
    const startup = makeRuntime({ workflowDeps: deps, store: { ...store, listBatches: notImplemented, subscribeToExternalChanges: notImplemented } });
    expect(startup.runtime.view().notReady).toContain("store"); expect(startup.runtime.view().batches?.status).toBe("UNREADABLE");
    for (const missing of ["apply", "lookup"] as const) {
      const ports = { ...store, [missing]: notImplemented };
      if (missing === "lookup") ports.apply = change => deps.store.apply(change, "ack_lost_after_write");
      const { runtime } = await ready({ workflowDeps: deps, store: ports });
      runtime.actions.confirm(); await runtime.idle();
      expect(runtime.view().notReady).toContain("store"); expect(runtime.view().model.state).not.toBe("SAVED");
      if (missing === "apply") {
        expect(runtime.view().model.state).toBe("SAVE_FAILED"); expect(runtime.view().model.draft).not.toBeNull();
        runtime.actions.retry(); await runtime.idle();
        expect(runtime.view().model.state).toBe("AWAITING_CONFIRM");
        runtime.actions.pressTalk(); expect(runtime.view().listening).toBe(true);
      } else {
        expect(runtime.view().model.state).toBe("UNVERIFIED"); expect(runtime.view().model.lookupInFlight).toBe(false);
        runtime.actions.retry(); await runtime.idle(); expect(runtime.view().model.lookupInFlight).toBe(false);
      }
      runtime.dispose();
    }
  });
  it("retry rechecks an unknown operation without starting the mic or inventing consent", async () => {
    const deps = fakeDeps(), store = storePorts(deps); let readable = false;
    const { runtime, speech } = await ready({ workflowDeps: deps, store: { ...store,
      apply: change => deps.store.apply(change, "ack_lost_after_write"),
      lookup: change => readable ? deps.store.lookup(change) : { status: "UNREADABLE", reason: "blocked" },
    } });
    runtime.actions.confirm(); await runtime.idle(); expect(runtime.view().model.state).toBe("UNVERIFIED");
    readable = true; runtime.actions.retry(); await runtime.idle();
    expect(runtime.view().model.state).toBe("SAVED"); expect(speech.calls.filter(c => c.startsWith("start:"))).toHaveLength(0);
    expect(deps.store.writes).toBe(1);
  });
});

describe("app wiring: recognition, playback, actions and lifecycle", () => {
  it("press/release gives every listening turn a fresh ID and keeps interim separate from final", async () => {
    const { runtime, speech } = makeRuntime(); runtime.actions.pressTalk();
    const first = speech.calls.find(c => c.startsWith("start:"))!.slice(6);
    speech.onEvent({ type: "interim", sessionId: first, text: "बीस" });
    expect(runtime.view().interim).toBe("बीस"); expect(runtime.view().model.draft).toBeNull();
    runtime.actions.releaseTalk(); speech.onEvent(final(first, 0, SENTENCE));
    speech.onEvent({ type: "ended", sessionId: first }); await runtime.idle();
    expect(runtime.view().lastFinal).toBe(SENTENCE); expect(runtime.view().interim).toBe("");
    expect(runtime.view().model.state).toBe("AWAITING_CONFIRM");
    runtime.actions.pressTalk();
    const sessions = speech.calls.filter(c => c.startsWith("start:"));
    expect(new Set(sessions).size).toBe(2);
  });
  it("a press that ends with nothing heard asks to hold longer; the next press clears it", async () => {
    const { runtime, speech } = makeRuntime();
    const latest = () => speech.calls.filter(c => c.startsWith("start:")).at(-1)!.slice(6);
    runtime.actions.pressTalk(); const first = latest();
    runtime.actions.releaseTalk(); speech.onEvent({ type: "ended", sessionId: first }); await runtime.idle();
    expect(runtime.view().heardNothing).toBe(true);
    runtime.actions.pressTalk(); const second = latest();
    expect(runtime.view().heardNothing).toBe(false);
    speech.onEvent({ type: "ended", sessionId: first }); // a stale session cannot raise it again
    expect(runtime.view().heardNothing).toBe(false);
    speech.onEvent(final(second, 0, SENTENCE)); runtime.actions.releaseTalk();
    speech.onEvent({ type: "ended", sessionId: second }); await runtime.idle();
    expect(runtime.view().heardNothing).toBe(false);
    expect(runtime.view().model.state).toBe("AWAITING_CONFIRM");
  });
  it("duplicate/late finals and finals during speech cannot create another command", async () => {
    const speech = new FakeSpeech(); speech.outcome = "hold";
    const { runtime } = makeRuntime({ speech }); runtime.actions.pressTalk();
    const session = speech.calls.find(c => c.startsWith("start:"))!.slice(6);
    speech.onEvent(final(session, 0, SENTENCE)); speech.onEvent(final(session, 0, SENTENCE)); // duplicate segment
    runtime.actions.releaseTalk(); speech.onEvent({ type: "ended", sessionId: session }); await Promise.resolve();
    expect(runtime.view().lastFinal).toBe(SENTENCE); // the duplicate was not appended
    const revision = runtime.view().model.draftRevision;
    speech.onEvent(final(session, 1, "haan")); // late: the turn has already ended
    speech.finish(); await runtime.idle();
    speech.onEvent(final(session, 1, "haan"));
    speech.onEvent(final("old-session", 0, SENTENCE));
    expect(runtime.view().model.draftRevision).toBe(revision); expect(runtime.view().model.pendingOperation).toBeNull();
    expect(runtime.view().model.state).toBe("AWAITING_CONFIRM");
  });
  it("a pause mid-sentence doesn't parse half of it: finals are collected and parsed once at turn end", async () => {
    const { runtime, speech } = makeRuntime(); runtime.actions.pressTalk();
    const session = speech.calls.find(c => c.startsWith("start:"))!.slice(6);
    speech.onEvent(final(session, 0, "bees piece diye"));
    await runtime.idle();
    // Still held: nothing parsed, nothing said, the mic stays on.
    expect(runtime.view().model.draft).toBeNull(); expect(runtime.view().captions).toHaveLength(0);
    expect(runtime.view().listening).toBe(true); expect(runtime.view().lastFinal).toBe("bees piece diye");
    speech.onEvent(final(session, 1, "chhe rupaye chaalis mile"));
    expect(runtime.view().lastFinal).toBe(SENTENCE); // joined in segment order
    runtime.actions.releaseTalk(); speech.onEvent({ type: "ended", sessionId: session }); await runtime.idle();
    expect(runtime.view().model.state).toBe("AWAITING_CONFIRM");
    expect(runtime.view().model.draft?.values).toMatchObject({ pieces: 20, ratePaise: 600, receivedPaise: 4000 });
  });
  it("a recognition error mid-turn drops the half-heard words: nothing is parsed after 'voice unavailable'", async () => {
    const { runtime, speech } = makeRuntime(); runtime.actions.pressTalk();
    const session = speech.calls.find(c => c.startsWith("start:"))!.slice(6);
    speech.onEvent(final(session, 0, "bees piece diye"));
    // The adapter emits the error, then ends the session.
    speech.onEvent({ type: "error", message: "Recognition: network" });
    speech.onEvent({ type: "ended", sessionId: session }); await runtime.idle();
    expect(runtime.view().captions.map(c => c.replyId)).toEqual(["voice_unavailable"]);
    expect(runtime.view().model.draft).toBeNull();
    expect(runtime.view().listening).toBe(false);
  });
  it("synthesis emits error AND rejects speak: real captions survive and reduced confirmation opens", async () => {
    const speech = new FakeSpeech(); speech.outcome = "reject";
    const { runtime } = makeRuntime({ speech }); runtime.actions.typedFields(P01); await runtime.idle();
    expect(runtime.view().model.state).toBe("AWAITING_CONFIRM"); expect(runtime.view().reducedFunction).toBe(true);
    expect(runtime.view().captions.map(c => c.replyId)).toEqual(["readback", "tts_unavailable"]);
    expect(runtime.view().model.pendingOperation).toBeNull();
    expect(runtime.view().lastError).toBe("Synthesis: synthesis-failed");
  });
  it("recognition errors outside output become speech_error without losing the draft", async () => {
    const { runtime, speech } = await ready(); const draft = runtime.view().model.draft;
    speech.onEvent({ type: "error", message: "Recognition: not-allowed" }); await runtime.idle();
    expect(runtime.view().model.draft).toBe(draft); expect(runtime.view().model.state).toBe("DRAFT");
    expect(runtime.view().captions[0]?.replyId).toBe("voice_unavailable"); expect(runtime.view().model.confirmationRevision).toBeNull();
  });
  it("reduced mode belongs to the current confirmation and clears on cancel or corrected read-back", async () => {
    const speech = new FakeSpeech(); speech.outcome = "reject";
    const { runtime } = makeRuntime({ speech }); runtime.actions.typedFields(P01); await runtime.idle();
    expect(runtime.view().reducedFunction).toBe(true);
    runtime.actions.cancel(); expect(runtime.view().model.state).toBe("IDLE"); expect(runtime.view().reducedFunction).toBe(false);
    await runtime.idle(); speech.outcome = "resolve";
    runtime.actions.typedFields(P01); await runtime.idle();
    expect(runtime.view().model.state).toBe("AWAITING_CONFIRM"); expect(runtime.view().reducedFunction).toBe(false);
  });
  it("no recognition API reports unavailability without starting a listener", () => {
    const speech = new FakeSpeech(); speech.capabilities = () => ({ recognition: false, synthesis: true, hindiVoices: speech.voices });
    const { runtime } = makeRuntime({ speech }); runtime.actions.pressTalk();
    expect(runtime.view().lastError).toBe("Speech recognition unavailable");
    expect(speech.calls.filter(c => c.startsWith("start:"))).toHaveLength(0);
  });
  it("capability updates expose new Hindi voices and empty lists without inventing one", () => {
    const { runtime, speech } = makeRuntime();
    speech.onEvent({ type: "capabilities", capabilities: { recognition: true, synthesis: true, hindiVoices: [] } });
    expect(runtime.view().voiceURI).toBeNull();
    speech.onEvent({ type: "capabilities", capabilities: speech.capabilities() }); expect(runtime.view().voiceURI).toBe("hi-voice");
  });
  it("explicit selection/query and typed fields stay distinct; no default batch is picked", async () => {
    const deps = fakeDeps(); deps.store.seed(savedBatch("3", { ...P01, rejectedCount: 0, source: "voice" }));
    const { runtime } = makeRuntime({ workflowDeps: deps, store: storePorts(deps) });
    expect(runtime.view().model.selectedBatchId).toBeNull(); runtime.actions.queryBalance(); await runtime.idle();
    expect(runtime.view().model.requestedField).toBe("batch"); runtime.actions.selectBatch("3"); await runtime.idle();
    expect(runtime.view().captions[0]?.replyId).toBe("query_balance");
    runtime.actions.typedFields(P01); await runtime.idle(); expect(runtime.view().model.draft?.values.source).toBe("typed");
  });
  it("dispose unsubscribes storage, disposes speech, and ignores late callbacks and actions", async () => {
    const deps = fakeDeps(), store = storePorts(deps), unsubscribe = vi.fn(); let changed = (_change: ExternalStorageChange) => {};
    const { runtime, speech } = makeRuntime({ workflowDeps: deps, store: { ...store,
      subscribeToExternalChanges: listener => { changed = listener; return unsubscribe; },
    } });
    runtime.actions.pressTalk(); const session = speech.calls.find(c => c.startsWith("start:"))!.slice(6);
    runtime.dispose(); runtime.dispose(); const snapshot = runtime.view();
    changed({ key: null, batchId: null }); speech.onEvent(final(session, 0, SENTENCE));
    runtime.actions.pressTalk(); runtime.actions.typedFields(P01); await runtime.idle();
    expect(runtime.view()).toBe(snapshot); expect(unsubscribe).toHaveBeenCalledOnce();
    expect(speech.calls.filter(c => c === "dispose")).toHaveLength(1);
  });
});

describe("app wiring: the recogniser's other guesses (#24)", () => {
  const withGuesses = (sessionId: string, segmentId: number, text: string, alternatives: string[]): SpeechEvent =>
    ({ type: "final", transcript: { sessionId, segmentId, text, alternatives } }) as SpeechEvent;
  function turn(events: (session: string) => SpeechEvent[], overrides: Partial<AppPorts> = {}) {
    const context = makeRuntime(overrides); context.runtime.actions.pressTalk();
    const session = context.speech.calls.find(c => c.startsWith("start:"))!.slice(6);
    for (const event of events(session)) context.speech.onEvent(event);
    context.runtime.actions.releaseTalk(); context.speech.onEvent({ type: "ended", sessionId: session });
    return context;
  }
  it("a sound-alike first guess with an understood second guess reads back the understood one", async () => {
    const { runtime } = turn(s => [withGuesses(s, 0, "bees piece diye chai rupaye chaalis mile", [SENTENCE])]); await runtime.idle();
    expect(runtime.view().lastFinal).toBe("bees piece diye chai rupaye chaalis mile"); // what was heard first stays visible
    expect(runtime.view().model.state).toBe("AWAITING_CONFIRM");
    expect(runtime.view().model.draft?.values).toMatchObject({ pieces: 20, ratePaise: 600, receivedPaise: 4000 });
  });
  it("a guess for one part of a paused sentence is tried inside the whole turn", async () => {
    const seen: string[] = [];
    const { runtime } = turn(s => [final(s, 0, "bees piece diye"), withGuesses(s, 1, "chai rupaye chaalis mile", ["chhe rupaye chaalis mile"])],
      { parse: (words, context) => { seen.push(words); return fakeParse(words, context); } });
    await runtime.idle();
    expect(seen).toEqual(["bees piece diye chai rupaye chaalis mile", SENTENCE]);
    expect(runtime.view().model.state).toBe("AWAITING_CONFIRM");
  });
  it("guesses belong to their own turn: a later transcript is parsed alone", async () => {
    const seen: string[] = [];
    const { runtime } = turn(s => [withGuesses(s, 0, "kuch aur", ["kuch aur bhi"])],
      { parse: (words, context) => { seen.push(words); return fakeParse(words, context); } });
    await runtime.idle();
    runtime.dispatch(heard("rehne do", 0, "external")); await runtime.idle();
    expect(seen).toEqual(["kuch aur", "kuch aur bhi", "rehne do"]);
  });
});

describe("app wiring: the total owed, end to end (#66)", () => {
  it("'कुल कितना बाकी है' through the real parser and replies speaks the total; the button does the same", async () => {
    const deps = fakeDeps();
    deps.store.seed(savedBatch("1", { ...P01, rejectedCount: 0, source: "voice" }));
    deps.store.seed(savedBatch("2", { ...P01, ratePaise: 700, rejectedCount: 0, source: "voice" } as never));
    const { runtime, speech } = makeRuntime({ workflowDeps: deps, store: storePorts(deps), parse, formatReply });
    runtime.dispatch(heard("कुल कितना बाकी है")); await runtime.idle();
    expect(speech.spoken.at(-1)).toBe("दो बैच मिलाकर कुल एक सौ अस्सी रुपये बाकी।");
    expect(runtime.view().captions.map((c) => c.text)).toEqual(["दो बैच मिलाकर कुल एक सौ अस्सी रुपये बाकी।"]);
    expect(runtime.view().model.selectedBatchId).toBeNull();
    runtime.actions.queryTotal(); await runtime.idle();
    expect(speech.spoken.at(-1)).toBe("दो बैच मिलाकर कुल एक सौ अस्सी रुपये बाकी।");
  });
});
