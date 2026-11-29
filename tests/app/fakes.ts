// Stand-ins for the app runtime's ports. The parser knows a few fixed sentences; nothing here
// is tuned to make a particular assertion pass.
import type {
  ParseContext, ParseResult, ReplyId, ReplyValues, SpeechAdapter, SpeechCapabilities, SpeechEvent,
} from "../../src/contract";
import { createAppRuntime, type AppPorts, type AppRuntime } from "../../src/app/runtime";
import { fakeDeps } from "../workflow/fakes";

export const notImplemented = () => {
  throw new Error("not implemented");
};

/** A fake browser speech adapter that records every call in order. */
export class FakeSpeech implements SpeechAdapter {
  readonly calls: string[] = [];
  readonly spoken: string[] = [];
  voices: SpeechCapabilities["hindiVoices"] = [{ voiceURI: "hi-voice", name: "Hindi", lang: "hi-IN", localService: true }];
  /** "resolve" finishes speaking; "reject" fails it; "hold" waits for finish()/fail(). */
  outcome: "resolve" | "reject" | "hold" = "resolve";
  private held: { resolve: () => void; reject: (e: Error) => void }[] = [];
  /** Ends the oldest held utterance. */
  finish = () => this.held.shift()?.resolve();
  fail = () => this.held.shift()?.reject(new Error("synthesis-failed"));
  onEvent: (event: SpeechEvent) => void = () => {};

  capabilities = (): SpeechCapabilities => ({ recognition: true, synthesis: true, hindiVoices: this.voices });
  start = (sessionId: string) => { this.calls.push(`start:${sessionId}`); };
  stop = () => { this.calls.push("stop"); };
  speak = (text: string, voiceURI: string): Promise<void> => {
    this.calls.push(`speak:${voiceURI}`);
    this.spoken.push(text);
    if (this.outcome === "hold") return new Promise<void>((resolve, reject) => this.held.push({ resolve, reject }));
    if (this.outcome === "reject") {
      this.onEvent({ type: "error", message: "Synthesis: synthesis-failed" });
      return Promise.reject(new Error("synthesis-failed"));
    }
    return Promise.resolve();
  };
  /** Like the real adapter: cancelling settles the playing utterance by rejecting it. */
  cancelSpeech = () => {
    this.calls.push("cancelSpeech");
    for (const h of this.held.splice(0)) h.reject(new Error("Speech cancelled"));
  };
  dispose = () => { this.calls.push("dispose"); };
}

/** A small fixed phrase table standing in for lane B's parser. */
export function fakeParse(words: string, _context: ParseContext): ParseResult {
  switch (words.trim()) {
    case "bees piece diye chhe rupaye chaalis mile":
      return { kind: "draft", intent: "create", fields: { pieces: 20, ratePaise: 600, receivedPaise: 4000 }, target: null };
    case "haan": return { kind: "confirm" };
    case "rehne do": return { kind: "cancel" };
    default: return { kind: "not_understood" };
  }
}

/** Stand-in for lane B's formatReply: readable, not Hindi wording. */
export function fakeFormat(replyId: ReplyId, values: ReplyValues): string {
  return `${replyId}(${Object.entries(values).map(([k, v]) => `${k}:${v}`).join(",")})`;
}

export function makeRuntime(overrides: Partial<AppPorts> = {}): { runtime: AppRuntime; speech: FakeSpeech; deps: ReturnType<typeof fakeDeps> } {
  const deps = fakeDeps();
  const speech = (overrides.speech as FakeSpeech | undefined) ?? new FakeSpeech();
  const runtime = createAppRuntime({
    parse: fakeParse,
    formatReply: fakeFormat,
    store: {
      apply: (change, options) => deps.store.apply(change, options?.simulate ?? "none"),
      lookup: deps.store.lookup,
      listBatches: deps.store.listBatches,
      subscribeToExternalChanges: () => () => {},
    },
    workflowDeps: deps,
    ...overrides,
    speech,
  });
  speech.onEvent = runtime.handleSpeechEvent;
  return { runtime, speech, deps };
}

export const heard = (text: string, segmentId = 0, sessionId = "s1") =>
  ({ type: "final_transcript", transcript: { sessionId, segmentId, text } }) as const;
