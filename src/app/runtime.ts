// Lane A app runtime: carries out the workflow's effects with the real lanes (or test
// stand-ins) and feeds their results back as events. Plain TypeScript, no React.
import type {
  ApplyOptions, ApplyResult, BatchId, DraftFields, ExternalStorageChange, FinalTranscript, FrozenChange, ListBatchesResult, LookupResult,
  ParseContext, ParseResult, Reply, ReplyId, ReplyValues, SaveSimulation, SpeechAdapter, Unsubscribe,
  SpeechCapabilities, SpeechEvent, WorkflowEffect, WorkflowEvent,
} from "../contract";
import type { BackupResult, RestoreSummary } from "../store/backup";
import { emptyContractors, type Contractors, type SetContractorResult } from "../store/contractors";
import type { Cues } from "./cues";
import { createWorkflow, defaultDeps, transition, type ControllerModel, type WorkflowDeps } from "../workflow";
import { chooseTranscript } from "../parser/alternatives";

/** At most this many whole-turn guesses are parsed for one turn. */
const MAX_TURN_GUESSES = 6;
/** The adapter's extra guesses for a final segment, if it sent any (see src/speech HeardTranscript). */
function alternativesOf(t: FinalTranscript): readonly string[] {
  const guesses = (t as FinalTranscript & { readonly alternatives?: unknown }).alternatives;
  return Array.isArray(guesses) ? guesses.filter((g): g is string => typeof g === "string" && g.trim() !== "").slice(0, 2) : [];
}

/** The lanes the runtime calls. main.tsx passes the real modules; tests pass stand-ins. */
export interface AppPorts {
  readonly parse: (words: string, context: ParseContext) => ParseResult;
  readonly formatReply: (replyId: ReplyId, values: ReplyValues) => string;
  readonly store: {
    readonly apply: (change: FrozenChange, options?: ApplyOptions) => ApplyResult;
    readonly lookup: (change: FrozenChange) => LookupResult;
    readonly listBatches: () => ListBatchesResult;
    readonly subscribeToExternalChanges: (listener: (change: ExternalStorageChange) => void) => Unsubscribe;
    /** Optional: a backup file of every readable batch, and restoring one (see src/store/backup.ts). */
    readonly exportBackup?: () => BackupResult;
    readonly importBackup?: (text: string) => RestoreSummary;
    /** Optional: the contractor's name for each saved batch, kept beside it (see src/store/contractors.ts). */
    readonly readContractors?: () => Contractors;
    readonly setContractor?: (batchId: BatchId, name: string) => SetContractorResult;
  };
  readonly speech: SpeechAdapter;
  readonly workflowDeps?: WorkflowDeps;
  /** Optional sound/vibration when the mic opens and closes (see cues.ts). */
  readonly cues?: Cues;
}

/** A part whose code still throws "not implemented". */
export type Lane = "parser" | "speech-text" | "money" | "store";

export interface Caption {
  readonly replyId: ReplyId;
  /** Structured values from the controller; display never reparses the spoken text. */
  readonly values: ReplyValues;
  /** Exactly the text spoken, or for a developer fallback the marked text that is never spoken. */
  readonly text: string;
  readonly developerFallback: boolean;
}

export interface AppView {
  readonly model: ControllerModel;
  /** The latest batch list read for display; null until first loaded. */
  readonly batches: ListBatchesResult | null;
  /** Captions for the replies of the most recent turn, in speaking order. */
  readonly captions: readonly Caption[];
  readonly interim: string;
  readonly lastFinal: string;
  readonly notReady: readonly Lane[];
  readonly simulation: SaveSimulation;
  readonly listening: boolean;
  readonly speaking: boolean;
  readonly capabilities: SpeechCapabilities;
  readonly voiceURI: string | null;
  readonly reducedFunction: boolean;
  /** The last press ended with nothing heard: released before listening began, or silence. */
  readonly heardNothing: boolean;
  /** Set when a step failed for a reason other than an unbuilt lane. */
  readonly lastError: string | null;
  /** Batch id → the contractor's name she gave it. Never part of a figure. */
  readonly contractors: Contractors;
}

export interface AppRuntime {
  readonly view: () => AppView;
  readonly subscribe: (listener: (view: AppView) => void) => Unsubscribe;
  readonly dispatch: (event: WorkflowEvent) => void;
  readonly handleSpeechEvent: (event: SpeechEvent) => void;
  readonly actions: AppActions;
  /** Resolves when queued speech and its follow-up events have settled (tests, shutdown). */
  readonly idle: () => Promise<void>;
  readonly dispose: () => void;
}

/** Every command is an explicit user action; none is an automatic confirmation. */
export interface AppActions {
  readonly pressTalk: () => void;
  readonly releaseTalk: () => void;
  readonly selectBatch: (id: BatchId) => void;
  readonly typedFields: (fields: DraftFields) => void;
  readonly setSimulation: (simulation: SaveSimulation) => void;
  readonly confirm: () => void;
  readonly cancel: () => void;
  readonly replay: () => void;
  readonly queryBalance: () => void;
  readonly explain: () => void;
  readonly retry: () => void;
  /** Every readable saved batch as one JSON file's text. */
  readonly exportBackup: () => BackupResult;
  /** Restores a backup file; the batch list is re-read when anything was added. */
  readonly importBackup: (text: string) => RestoreSummary;
  /** Names who gave the work for one saved batch; an empty name removes it. */
  readonly setContractor: (batchId: BatchId, name: string) => SetContractorResult;
}

class NotReady extends Error {
  constructor(readonly lane: Lane) {
    super(`${lane} not implemented`);
  }
}

/** Calls a lane function, turning its "not implemented" placeholder into a tagged NotReady. */
function guard<A extends unknown[], R>(lane: Lane, fn: (...args: A) => R, report?: (cause: unknown) => void): (...args: A) => R {
  return (...args: A) => {
    try {
      return fn(...args);
    } catch (cause) {
      if (cause instanceof Error && cause.message === "not implemented") {
        const tagged = new NotReady(lane); report?.(tagged); throw tagged;
      }
      report?.(cause);
      throw cause;
    }
  };
}

/** Developer-only caption for a reply lane B can't format yet. Marked, never spoken. */
export function developerFallback(replyId: ReplyId, values: ReplyValues): string {
  const pairs = Object.entries(values).map(([k, v]) => `${k}=${v}`).join(" ");
  return `[dev] ${replyId}${pairs ? ` ${pairs}` : ""}`;
}

export function createAppRuntime(ports: AppPorts): AppRuntime {
  const base = ports.workflowDeps ?? defaultDeps;
  const deps: WorkflowDeps = {
    ...base,
    calculate: guard("money", base.calculate, fail),
    explain: guard("money", base.explain, fail),
    readBatch: guard("store", base.readBatch, fail),
    listBatches: guard("store", base.listBatches, fail),
  };
  const parse = guard("parser", ports.parse);
  const formatReply = guard("speech-text", ports.formatReply);

  let view: AppView = {
    model: createWorkflow(), batches: null, captions: [], interim: "", lastFinal: "", notReady: [],
    simulation: "none", listening: false, speaking: false, lastError: null, contractors: emptyContractors(),
    capabilities: { recognition: false, synthesis: false, hindiVoices: [] }, voiceURI: null, reducedFunction: false,
    heardNothing: false,
  };
  const listeners = new Set<(view: AppView) => void>();
  const queue: WorkflowEvent[] = [];
  let draining = false;
  let disposed = false;
  /** Replies are spoken strictly in order; each one waits for the one before. */
  let speechChain: Promise<void> = Promise.resolve();
  /** Each turn that replaces the captions gets a new number; older turns' speech is dropped. */
  let turn = 0;
  let activeSession: string | null = null;
  /** Whether the active listening session delivered any final text. */
  let sessionHeard = false;
  /** Final segments heard in the current turn, parsed together once the turn ends (TRD §3). */
  let sessionFinals = new Map<number, string>();
  /** The recogniser's other guesses for each final segment of this turn (#24). */
  let sessionAlternatives = new Map<number, readonly string[]>();
  /** The turn just handed to the workflow, with every whole-turn guess, until its parse runs. */
  let turnGuesses: { readonly text: string; readonly candidates: readonly string[] } | null = null;
  let recognitionSequence = 0;
  const consumedFinals = new Set<string>();
  let unsubscribeStore: Unsubscribe | undefined;

  function update(patch: Partial<AppView>): void {
    if (disposed) return;
    view = { ...view, ...patch };
    for (const listener of listeners) listener(view);
  }

  function markNotReady(lane: Lane): void {
    if (!view.notReady.includes(lane)) update({ notReady: [...view.notReady, lane] });
  }

  function fail(cause: unknown): void {
    if (cause instanceof NotReady) markNotReady(cause.lane);
    else update({ lastError: cause instanceof Error ? cause.message : String(cause) });
  }

  /** FIFO: an event raised while another is being handled waits its turn, never re-enters. */
  function dispatch(event: WorkflowEvent): void {
    if (disposed) return;
    queue.push(event);
    if (draining) return;
    draining = true;
    try {
      while (queue.length > 0) step(queue.shift()!);
    } finally {
      draining = false;
    }
  }

  function step(event: WorkflowEvent): void {
    let result;
    try {
      result = transition(view.model, event, deps);
    } catch (cause) {
      // The model stays as it was: an unbuilt lane never moves the conversation on.
      fail(cause);
      return;
    }
    const replies = result.effects.filter((e): e is Extract<WorkflowEffect, { type: "reply" }> => e.type === "reply");
    // A new turn replaces the captions. The "no voice" notice is added under the read-back it
    // belongs to instead: in reduced mode she confirms by reading that caption.
    const newTurn = replies.some((r) => r.reply.replyId !== "tts_unavailable");
    if (newTurn) interruptOutput();
    update({
      model: result.model, ...(newTurn ? { captions: [] } : {}),
      ...(event.type === "readback_completed" && result.model.state === "AWAITING_CONFIRM" ? { reducedFunction: event.reducedFunction } : {}),
      ...(result.model.state !== "AWAITING_CONFIRM" ? { reducedFunction: false } : {}),
    });
    for (const effect of result.effects) run(effect);
  }

  function run(effect: WorkflowEffect): void {
    switch (effect.type) {
      case "parse": {
        let parsed: ParseResult;
        // Guesses belong only to the turn they were heard in: any other parse uses its text alone.
        const candidates = turnGuesses?.text === effect.text ? turnGuesses.candidates : [effect.text];
        turnGuesses = null;
        try {
          parsed = chooseTranscript(candidates, effect.context, parse);
        } catch (cause) {
          fail(cause);
          return;
        }
        dispatch({ type: "parsed", result: parsed });
        return;
      }
      case "stop_mic":
        stopMic();
        return;
      case "reply":
        say(effect.reply, effect.draftRevision);
        return;
      case "apply": {
        try {
          const result = guard("store", ports.store.apply)(effect.change, { simulate: view.simulation });
          dispatch({ type: "apply_result", opId: effect.change.opId, result });
          if (result.status === "VERIFIED") refreshBatches();
        } catch (cause) {
          fail(cause);
          // The known placeholder has no write implementation. Every other thrown
          // write may have committed and must be resolved by lookup.
          dispatch({ type: "apply_result", opId: effect.change.opId, result: cause instanceof NotReady
            ? { status: "KNOWN_FAILED", reason: "store not ready" }
            : { status: "UNVERIFIED", reason: String(cause) } });
        }
        return;
      }
      case "lookup": {
        try {
          const result = guard("store", ports.store.lookup)(effect.change);
          dispatch({ type: "lookup_result", opId: effect.change.opId, result });
          if (result.status === "FOUND") refreshBatches();
        } catch (cause) {
          fail(cause);
          dispatch({ type: "lookup_result", opId: effect.change.opId, result: { status: "UNREADABLE", reason: String(cause) } });
        }
        return;
      }
      case "reload_records": refreshBatches(); return;
    }
  }

  function stopMic(): void {
    try {
      ports.speech.stop();
    } catch (cause) {
      fail(cause);
    }
    if (view.listening) update({ listening: false });
  }

  /** Formats, captions and speaks one reply, after any reply already queued. */
  function say(reply: Reply, draftRevision: number): void {
    let caption: Caption;
    try {
      caption = { replyId: reply.replyId, values: reply.values, text: formatReply(reply.replyId, reply.values), developerFallback: false };
    } catch (cause) {
      fail(cause);
      caption = { replyId: reply.replyId, values: reply.values, text: developerFallback(reply.replyId, reply.values), developerFallback: true };
    }
    update({ captions: [...view.captions, caption] });
    const isReadback = reply.replyId === "readback";
    // A developer fallback is never spoken and is no read-back at all: the draft stays in
    // READBACK, so no consent can open until lane B formats the real text.
    if (caption.developerFallback) return;
    const myTurn = turn;
    speechChain = speechChain.then(async () => {
      if (disposed || myTurn !== turn) return;
      const spoken = await speak(caption.text);
      // Only the current turn's read-back may complete. If it couldn't be spoken while its real
      // text is on screen, consent is reduced-function (still explicit).
      if (isReadback && !disposed && myTurn === turn) {
        dispatch({ type: "readback_completed", draftRevision, reducedFunction: !spoken });
      }
    });
  }

  /** True only when a hi-IN voice spoke the whole text. */
  async function speak(text: string): Promise<boolean> {
    let voiceURI: string | undefined;
    try {
      const caps = ports.speech.capabilities();
      setCapabilities(caps);
      voiceURI = view.voiceURI ?? undefined;
    } catch {
      voiceURI = undefined;
    }
    if (!voiceURI) return false;
    stopMic(); // the mic is never open while the app speaks
    update({ speaking: true });
    try {
      await ports.speech.speak(text, voiceURI);
      return true;
    } catch {
      return false;
    } finally {
      if (!disposed) update({ speaking: false });
    }
  }

  function refreshContractors(): void {
    try { if (ports.store.readContractors) update({ contractors: ports.store.readContractors() }); } catch (cause) { fail(cause); }
  }
  function refreshBatches(): void {
    refreshContractors();
    try { update({ batches: guard("store", ports.store.listBatches)() }); }
    catch (cause) {
      fail(cause);
      update({ batches: { status: "UNREADABLE", reason: cause instanceof NotReady ? "Store not ready" : "Storage could not be read" } });
    }
  }
  function interruptOutput(): void {
    turn += 1;
    if (view.speaking) {
      try { ports.speech.cancelSpeech(); } catch (cause) { fail(cause); }
    }
  }
  function setCapabilities(capabilities: SpeechCapabilities): void {
    const voiceURI = capabilities.hindiVoices.some(v => v.voiceURI === view.voiceURI)
      ? view.voiceURI : capabilities.hindiVoices[0]?.voiceURI ?? null;
    update({ capabilities, voiceURI });
  }

  /** main creates the adapter with this receiver; initial capabilities are also
   * sampled here because its first callback may precede runtime construction.
   */
  function heardSoFar(swap?: { readonly segmentId: number; readonly text: string }): string {
    return [...sessionFinals.entries()].sort(([a], [b]) => a - b)
      .map(([id, text]) => (id === swap?.segmentId ? swap.text : text).trim()).filter(Boolean).join(" ");
  }
  /** The whole turn as first heard, then with one segment replaced by each of its other guesses. */
  function turnCandidates(): string[] {
    const candidates = [heardSoFar()];
    for (const [segmentId, guesses] of [...sessionAlternatives.entries()].sort(([a], [b]) => a - b)) {
      for (const text of guesses) candidates.push(heardSoFar({ segmentId, text }));
    }
    return [...new Set(candidates)].slice(0, MAX_TURN_GUESSES);
  }
  function clearTurn(): void {
    sessionFinals = new Map();
    sessionAlternatives = new Map();
    turnGuesses = null;
  }

  function handleSpeechEvent(event: SpeechEvent): void {
    if (disposed) return;
    switch (event.type) {
      case "capabilities": setCapabilities(event.capabilities); return;
      case "interim":
        if (event.sessionId === activeSession && !view.speaking) update({ interim: event.text });
        return;
      case "final": {
        const t = event.transcript, key = `${t.sessionId}#${t.segmentId}`;
        if (t.sessionId !== activeSession || consumedFinals.has(key)) return;
        consumedFinals.add(key);
        sessionHeard = true;
        if (view.speaking) return; // output can never become input, including a late final
        // Collect, don't parse yet: the recogniser splits a sentence at short pauses, and parsing
        // half of it would answer her mid-sentence and switch the mic off (TRD §3: parse on turn end).
        sessionFinals.set(t.segmentId, t.text);
        sessionAlternatives.set(t.segmentId, alternativesOf(t));
        update({ lastFinal: heardSoFar(), interim: "" });
        return;
      }
      case "ended":
        if (event.sessionId === activeSession) {
          const text = heardSoFar(), candidates = turnCandidates();
          activeSession = null;
          clearTurn();
          cue("listenStop");
          update({ listening: false, interim: "", heardNothing: !sessionHeard && !view.speaking });
          // The whole turn is parsed once, as one transcript; its other guesses wait for that parse.
          if (text && !view.speaking) {
            turnGuesses = { text, candidates };
            dispatch({ type: "final_transcript", transcript: { sessionId: event.sessionId, segmentId: 0, text } });
          }
        }
        return;
      case "error":
        update({ lastError: event.message });
        // The adapter both emits an error and rejects speak on TTS failure. Its
        // promise drives reduced mode; forwarding this echo would revoke readback.
        if (!view.speaking) {
          // The turn failed: drop what it heard so far, so the "ended" that follows the error
          // doesn't parse half a sentence after the app has said voice is unavailable.
          clearTurn();
          update({ listening: false });
          dispatch({ type: "speech_error", message: event.message });
        }
        return;
    }
  }

  function blocked(): boolean {
    return view.speaking || view.model.state === "READBACK" || view.model.state === "SAVING" || view.model.state === "UNVERIFIED" || view.model.suspended;
  }
  /** A cue must never break listening. */
  function cue(kind: keyof Cues): void {
    try { ports.cues?.[kind](); } catch { /* ignore */ }
  }
  function pressTalk(): void {
    if (disposed || activeSession || blocked()) return;
    if (!view.capabilities.recognition) { handleSpeechEvent({ type: "error", message: "Speech recognition unavailable" }); return; }
    const purpose = view.model.state === "AWAITING_CONFIRM" ? "confirm" : view.model.requestedField ? "clarify" : view.model.draft ? "amend" : "create";
    dispatch({ type: "listen", purpose });
    if (disposed || blocked()) return; // listen may trigger a fresh readback/reload
    const sessionId = `app-speech-${++recognitionSequence}`;
    activeSession = sessionId;
    sessionHeard = false;
    clearTurn();
    update({ listening: true, interim: "", lastFinal: "", heardNothing: false });
    cue("listenStart");
    try { ports.speech.start(sessionId); }
    catch (cause) { activeSession = null; handleSpeechEvent({ type: "error", message: String(cause) }); }
  }
  function command(result: ParseResult): void { dispatch({ type: "parsed", result }); }
  const actions: AppActions = {
    pressTalk,
    releaseTalk: () => { if (!disposed) stopMic(); },
    selectBatch: batchId => dispatch({ type: "select_batch", batchId }),
    typedFields: fields => dispatch({ type: "typed_fields", fields }),
    setSimulation: simulation => {
      if (!disposed && !view.model.pendingOperation && ["none", "fail_before_write", "ack_lost_after_write"].includes(simulation)) update({ simulation });
    },
    confirm: () => command({ kind: "confirm" }), cancel: () => command({ kind: "cancel" }),
    replay: () => command({ kind: "replay" }), queryBalance: () => command({ kind: "query", target: null }),
    explain: () => command({ kind: "explain", target: null }),
    retry: () => {
      if (view.model.state === "UNVERIFIED" || view.model.state === "SAVE_FAILED" || view.model.suspended) {
        dispatch({ type: "listen", purpose: view.model.draft ? "confirm" : "query" });
      }
    },
    exportBackup: () => {
      if (disposed || !ports.store.exportBackup) return { status: "UNAVAILABLE", reason: "Backup is not available here." };
      try { return ports.store.exportBackup(); } catch (cause) { fail(cause); return { status: "UNAVAILABLE", reason: "The backup could not be made." }; }
    },
    importBackup: text => {
      const none = { added: 0, alreadyHere: 0, conflicts: 0, invalid: 0 };
      if (disposed || !ports.store.importBackup) return { status: "UNAVAILABLE", ...none, reason: "Restore is not available here." };
      try {
        const summary = ports.store.importBackup(text);
        // New records arrived outside the workflow: re-read them as a storage change would.
        if (summary.added > 0) dispatch({ type: "storage_changed", change: { key: null, batchId: null } });
        else if (summary.names) refreshContractors();
        return summary;
      } catch (cause) { fail(cause); return { status: "UNAVAILABLE", ...none, reason: "The backup could not be restored." }; }
    },
    setContractor: (batchId, name) => {
      if (disposed || !ports.store.setContractor) return "UNAVAILABLE";
      try { return ports.store.setContractor(batchId, name); } catch (cause) { fail(cause); return "UNAVAILABLE"; } finally { refreshContractors(); }
    },
  };

  try { setCapabilities(ports.speech.capabilities()); } catch (cause) { fail(cause); }
  refreshBatches();
  try {
    unsubscribeStore = guard("store", ports.store.subscribeToExternalChanges)(change => {
      if (disposed) return;
      // A cleared/changed ledger invalidates displayed record figures too. Never
      // keep an old explanation or receipt looking like the current balance.
      interruptOutput();
      update({ captions: [], reducedFunction: false });
      dispatch({ type: "storage_changed", change });
      refreshBatches();
    });
  } catch (cause) { fail(cause); }

  return {
    view: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch,
    handleSpeechEvent,
    actions,
    idle: async () => {
      // Speech can queue more speech (a reply after readback_completed); wait until it is quiet.
      let seen: Promise<void> | null = null;
      while (seen !== speechChain) {
        seen = speechChain;
        await seen;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      queue.length = 0;
      listeners.clear();
      activeSession = null;
      for (const cleanup of [unsubscribeStore, ports.speech.cancelSpeech, ports.speech.stop, ports.speech.dispose]) {
        try { cleanup?.(); } catch { /* Shutting down: attempt every cleanup independently. */ }
      }
      consumedFinals.clear();
    },
  };
}
