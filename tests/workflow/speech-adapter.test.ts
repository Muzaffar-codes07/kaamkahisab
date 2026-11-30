// Browser stand-ins exercise event ordering and failures; they never perform real speech.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SpeechEvent } from "../../src/contract";
import { createSpeechAdapter } from "../../src/speech";

interface ResultEvent { results: { isFinal: boolean; 0: { transcript: string } }[] }
const hindi = { voiceURI: "hi-voice", name: "Hindi test voice", lang: "hi-IN", localService: false };
const english = { voiceURI: "en-voice", name: "English test voice", lang: "en-US", localService: true };
function browser(options: { prefixed?: boolean; noRecognition?: boolean; noSynthesis?: boolean; onEvent?: (e: SpeechEvent) => void } = {}) {
  const recognitions: FakeRecognition[] = [];
  class FakeRecognition {
    lang = ""; continuous = false; interimResults = false; maxAlternatives = 1;
    onresult: ((e: ResultEvent) => void) | null = null;
    onerror: ((e: { error: string; message?: string }) => void) | null = null;
    onend: (() => void) | null = null;
    onstart: (() => void) | null = null;
    start = vi.fn(); stop = vi.fn(); abort = vi.fn();
    constructor() { recognitions.push(this); }
  }
  const utterances: FakeUtterance[] = [];
  class FakeUtterance {
    lang = ""; rate = 1; voice: unknown = null;
    onend: (() => void) | null = null;
    onerror: ((e: { error: string }) => void) | null = null;
    constructor(readonly text: string) { utterances.push(this); }
  }
  const listeners = new Set<() => void>();
  const synthesis = {
    getVoices: vi.fn(() => [english, hindi]), speak: vi.fn(), cancel: vi.fn(),
    addEventListener: vi.fn((_type: string, f: () => void) => { listeners.add(f); }),
    removeEventListener: vi.fn((_type: string, f: () => void) => { listeners.delete(f); }),
  };
  const win = {
    ...(!options.noRecognition ? options.prefixed ? { webkitSpeechRecognition: FakeRecognition } : { SpeechRecognition: FakeRecognition } : {}),
    ...(!options.noSynthesis ? { speechSynthesis: synthesis, SpeechSynthesisUtterance: FakeUtterance } : {}),
  };
  vi.stubGlobal("window", win);
  const events: SpeechEvent[] = [];
  const adapter = createSpeechAdapter({ lang: "hi-IN", onEvent: event => { events.push(event); options.onEvent?.(event); } });
  const emitResult = (items: readonly [string, boolean][]) => recognitions.at(-1)!.onresult?.({
    results: items.map(([transcript, isFinal]) => ({ isFinal, 0: { transcript } })),
  });
  return { adapter, events, recognitions, utterances, synthesis, listeners, emitResult };
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("speech: capabilities and listening", () => {
  it("reports no API without throwing and gives actionable recognition/synthesis failures", async () => {
    vi.stubGlobal("window", undefined);
    const events: SpeechEvent[] = [];
    const a = createSpeechAdapter({ lang: "hi-IN", onEvent: e => events.push(e) });
    expect(a.capabilities()).toEqual({ recognition: false, synthesis: false, hindiVoices: [] });
    a.start("s1");
    expect(events).toContainEqual({ type: "error", message: "Speech recognition unavailable" });
    expect(events).toContainEqual({ type: "ended", sessionId: "s1" });
    await expect(a.speak("परीक्षण", "missing")).rejects.toThrow("unavailable");
    a.stop(); a.cancelSpeech(); a.dispose();
  });
  it("lists only hi-IN voices, including network/local metadata, and updates on voiceschanged", () => {
    const b = browser();
    expect(b.adapter.capabilities()).toEqual({ recognition: true, synthesis: true, hindiVoices: [hindi] });
    b.synthesis.getVoices.mockReturnValue([]);
    for (const listener of b.listeners) listener();
    expect(b.events.at(-1)).toEqual({ type: "capabilities", capabilities: { recognition: true, synthesis: true, hindiVoices: [] } });
  });
  it("handles an unavailable voice list as empty capability and a rejected speak", async () => {
    const b = browser(); b.synthesis.getVoices.mockImplementation(() => { throw Error("voice service denied"); });
    expect(b.adapter.capabilities().hindiVoices).toEqual([]);
    await expect(b.adapter.speak("परीक्षण", hindi.voiceURI)).rejects.toThrow("Voice list unavailable");
    expect(b.events.some(e => e.type === "error" && e.message.includes("voice service denied"))).toBe(true);
  });
  it("uses the prefixed constructor, hi-IN, continuous listening and interim results", () => {
    const b = browser({ prefixed: true }); b.adapter.start("s1");
    expect(b.recognitions[0]).toMatchObject({ lang: "hi-IN", continuous: true, interimResults: true });
    expect(b.recognitions[0]!.start).toHaveBeenCalledOnce();
  });
  it("keeps interim separate and emits each final index exactly once, even if result events repeat", () => {
    const b = browser(); b.adapter.start("s1");
    b.emitResult([["बीस", false]]);
    expect(b.events.at(-1)).toEqual({ type: "interim", sessionId: "s1", text: "बीस" });
    expect(b.events.filter(e => e.type === "final")).toHaveLength(0);
    b.emitResult([["बीस पीस", true], ["छह", false]]);
    b.emitResult([["बीस पीस", true], ["छह रुपये", true]]);
    b.emitResult([["बीस पीस", true], ["छह रुपये", true]]);
    expect(b.events.filter(e => e.type === "final")).toEqual([
      { type: "final", transcript: { sessionId: "s1", segmentId: 0, text: "बीस पीस" } },
      { type: "final", transcript: { sessionId: "s1", segmentId: 1, text: "छह रुपये" } },
    ]);
    expect(b.events.at(-1)).toEqual({ type: "interim", sessionId: "s1", text: "" });
  });
  it("never evicts a final ID in a long session", () => {
    const b = browser(); b.adapter.start("s1");
    const items: [string, boolean][] = Array.from({ length: 601 }, (_, i) => [String(i), true]);
    b.emitResult(items); b.emitResult(items);
    expect(b.events.filter(e => e.type === "final")).toHaveLength(601);
  });
  it("stop lets final text arrive, is idempotent and emits one ended event", () => {
    const b = browser(); b.adapter.start("s1"); const r = b.recognitions[0]!;
    b.adapter.stop(); b.adapter.stop(); expect(r.stop).toHaveBeenCalledOnce();
    b.emitResult([["आखिरी", true]]); const lateEnd = r.onend!;
    lateEnd(); lateEnd();
    expect(b.events.filter(e => e.type === "ended")).toEqual([{ type: "ended", sessionId: "s1" }]);
    expect(b.events.filter(e => e.type === "final")).toHaveLength(1);
  });
  it("a release before listening starts is re-applied on start, so a quick tap still ends the turn", () => {
    const b = browser(); b.adapter.start("s1");
    const r = b.recognitions[0]!;
    b.adapter.stop(); // released before the browser reported onstart; Chrome ignores this stop
    expect(r.stop).toHaveBeenCalledTimes(1);
    r.onstart?.();
    expect(r.stop).toHaveBeenCalledTimes(2);
    r.onend?.();
    expect(b.events.filter(e => e.type === "ended")).toEqual([{ type: "ended", sessionId: "s1" }]);
  });
  it("a held press is not stopped when listening starts", () => {
    const b = browser(); b.adapter.start("s1");
    b.recognitions[0]!.onstart?.();
    expect(b.recognitions[0]!.stop).not.toHaveBeenCalled();
  });
  it("new sessions can reuse segment indexes but not session IDs; old callbacks stay inert", () => {
    const b = browser(); b.adapter.start("s1"); const oldResult = b.recognitions[0]!.onresult!;
    b.emitResult([["पहला", true]]); b.recognitions[0]!.onend!();
    b.adapter.start("s1"); expect(b.recognitions).toHaveLength(1);
    b.adapter.start("s2"); b.emitResult([["दूसरा", true]]);
    oldResult({ results: [{ isFinal: true, 0: { transcript: "late" } }] });
    expect(b.events.filter(e => e.type === "final").map(e => e.transcript.sessionId)).toEqual(["s1", "s2"]);
  });
  it("refuses overlapping sessions without replacing the active one", () => {
    const b = browser(); b.adapter.start("s1"); b.adapter.start("s2");
    expect(b.recognitions).toHaveLength(1);
    expect(b.events.at(-1)?.type).toBe("error");
    b.recognitions[0]!.onend!(); b.adapter.start("s2"); expect(b.recognitions).toHaveLength(2);
  });
  it("reports recognition errors, ends once and permits a new session", () => {
    const b = browser(); b.adapter.start("s1"); const r = b.recognitions[0]!;
    const oldEnd = r.onend!; r.onerror!({ error: "not-allowed", message: "mic denied" }); oldEnd();
    expect(b.events).toContainEqual({ type: "error", message: "Recognition: not-allowed — mic denied" });
    expect(b.events.filter(e => e.type === "ended")).toHaveLength(1);
    b.adapter.start("s2"); expect(b.recognitions).toHaveLength(2);
  });
  it("reports a synchronous stop failure, aborts the turn and allows recovery", () => {
    const b = browser(); b.adapter.start("s1");
    b.recognitions[0]!.stop.mockImplementation(() => { throw Error("stop denied"); }); b.adapter.stop();
    expect(b.events.some(e => e.type === "error" && e.message.includes("stop denied"))).toBe(true);
    expect(b.recognitions[0]!.abort).toHaveBeenCalledOnce();
    b.adapter.start("s2"); expect(b.recognitions).toHaveLength(2);
    b.recognitions[1]!.onend!();
  });
  it("reports constructor/start exceptions without claiming a successful turn", () => {
    for (const failAt of ["constructor", "start"]) {
      const events: SpeechEvent[] = [];
      class BadRecognition {
        constructor() { if (failAt === "constructor") throw Error("construct denied"); }
        start() { throw Error("start denied"); }
      }
      vi.stubGlobal("window", { SpeechRecognition: BadRecognition });
      const a = createSpeechAdapter({ lang: "hi-IN", onEvent: e => events.push(e) }); a.start(failAt);
      expect(events.some(e => e.type === "error")).toBe(true);
      expect(events.filter(e => e.type === "ended")).toHaveLength(1); a.dispose();
    }
  });
});

describe("speech: playback and lifecycle", () => {
  it("speaks the selected Hindi voice at .9; resolves only when playback ends", async () => {
    const b = browser(); let resolved = false;
    const promise = b.adapter.speak("बीस पीस", hindi.voiceURI).then(() => { resolved = true; });
    const u = b.utterances[0]!;
    expect(u).toMatchObject({ text: "बीस पीस", lang: "hi-IN", rate: 0.9, voice: hindi });
    expect(b.synthesis.speak).toHaveBeenCalledWith(u);
    await Promise.resolve(); expect(resolved).toBe(false);
    u.onend!(); await promise; expect(resolved).toBe(true);
  });
  it("rejects unknown and missing voices and missing synthesis without speaking", async () => {
    const b = browser();
    await expect(b.adapter.speak("परीक्षण", "no-such-voice")).rejects.toThrow("hi-IN voice unavailable");
    b.synthesis.getVoices.mockReturnValue([]);
    await expect(b.adapter.speak("परीक्षण", hindi.voiceURI)).rejects.toThrow("hi-IN voice unavailable");
    expect(b.synthesis.speak).not.toHaveBeenCalled();
    const missing = browser({ noSynthesis: true });
    await expect(missing.adapter.speak("परीक्षण", hindi.voiceURI)).rejects.toThrow("synthesis unavailable");
  });
  it("speaks English with an English voice and its own language tag, for the English screen language", () => {
    const b = browser();
    void b.adapter.speak("Is that right?", english.voiceURI).catch(() => {});
    expect(b.utterances.at(-1)).toMatchObject({ text: "Is that right?", lang: "en-US", voice: english });
    expect(b.synthesis.speak).toHaveBeenCalledOnce();
  });
  it("aborts and detaches listening before speech; a late final cannot become a command", async () => {
    const b = browser(); b.adapter.start("s1"); const r = b.recognitions[0]!, lateResult = r.onresult!;
    const p = b.adapter.speak("सही है?", hindi.voiceURI);
    expect(r.abort).toHaveBeenCalledOnce(); expect(b.events).toContainEqual({ type: "ended", sessionId: "s1" });
    lateResult({ results: [{ isFinal: true, 0: { transcript: "haan" } }] });
    expect(b.events.filter(e => e.type === "final")).toHaveLength(0);
    b.adapter.start("s2"); expect(b.recognitions).toHaveLength(1);
    b.utterances[0]!.onend!(); await p;
    b.adapter.start("s2"); expect(b.recognitions).toHaveLength(2);
  });
  it("rejects speaking if stopping the microphone failed", async () => {
    const b = browser(); b.adapter.start("s1"); b.recognitions[0]!.abort.mockImplementation(() => { throw Error("cannot abort"); });
    await expect(b.adapter.speak("परीक्षण", hindi.voiceURI)).rejects.toThrow("Cannot stop microphone");
    expect(b.synthesis.speak).not.toHaveBeenCalled();
  });
  it("cannot restart the mic reentrantly from the ended callback during speech handoff", async () => {
    let restart = () => {};
    const b = browser({ onEvent: e => { if (e.type === "ended") restart(); } });
    restart = () => b.adapter.start("s2");
    b.adapter.start("s1"); const p = b.adapter.speak("परीक्षण", hindi.voiceURI);
    expect(b.recognitions).toHaveLength(1);
    b.utterances[0]!.onend!(); await p;
  });
  it("rejects on synthesis error and synchronous speak failure, then allows another playback", async () => {
    const b = browser(); const p = b.adapter.speak("परीक्षण", hindi.voiceURI);
    b.utterances[0]!.onerror!({ error: "network" }); await expect(p).rejects.toThrow("Synthesis: network");
    b.synthesis.speak.mockImplementationOnce(() => { throw Error("service blocked"); });
    await expect(b.adapter.speak("फिर", hindi.voiceURI)).rejects.toThrow("service blocked");
    const next = b.adapter.speak("फिर", hindi.voiceURI); b.utterances.at(-1)!.onend!(); await next;
  });
  it("cancelSpeech rejects even if the browser emits nothing, and old callbacks cannot resolve a replacement", async () => {
    const b = browser(); const first = b.adapter.speak("पहला", hindi.voiceURI); const oldEnd = b.utterances[0]!.onend!;
    const rejected = expect(first).rejects.toMatchObject({ name: "AbortError" });
    b.adapter.cancelSpeech(); await rejected; expect(b.synthesis.cancel).toHaveBeenCalledOnce();
    let resolved = false; const second = b.adapter.speak("दूसरा", hindi.voiceURI).then(() => { resolved = true; });
    oldEnd(); await Promise.resolve(); expect(resolved).toBe(false);
    b.utterances[1]!.onend!(); await second;
  });
  it("a new speak cancels the earlier one instead of queuing duplicate read-backs", async () => {
    const b = browser(); const first = b.adapter.speak("पहला", hindi.voiceURI);
    const cancelled = expect(first).rejects.toMatchObject({ name: "AbortError" });
    const second = b.adapter.speak("दूसरा", hindi.voiceURI); await cancelled;
    b.utterances[1]!.onend!(); await second;
  });
  it("dispose aborts recognition, removes voice listeners and makes late callbacks inert", () => {
    const b = browser(); b.adapter.start("s1"); const r = b.recognitions[0]!;
    const lateResult = r.onresult!, lateError = r.onerror!, lateEnd = r.onend!;
    const count = b.events.length; b.adapter.dispose(); b.adapter.dispose();
    expect(r.abort).toHaveBeenCalledOnce(); expect(b.listeners.size).toBe(0);
    lateResult({ results: [{ isFinal: true, 0: { transcript: "late" } }] }); lateError({ error: "late" }); lateEnd();
    b.adapter.start("s2"); b.adapter.stop();
    expect(b.events).toHaveLength(count); expect(b.recognitions).toHaveLength(1);
  });
  it("dispose settles pending speech and rejects any later speak", async () => {
    const b = browser(); const pending = b.adapter.speak("परीक्षण", hindi.voiceURI);
    const rejection = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    b.adapter.dispose(); await rejection;
    expect(b.synthesis.cancel).toHaveBeenCalledOnce();
    await expect(b.adapter.speak("फिर", hindi.voiceURI)).rejects.toThrow("disposed");
  });
});

describe("speech: the recogniser's other guesses (#24)", () => {
  it("asks for three guesses and passes a final's other guesses along, best first, without repeats", () => {
    const b = browser(); b.adapter.start("s1");
    expect(b.recognitions[0]!.maxAlternatives).toBe(3);
    b.recognitions[0]!.onresult?.({ results: [
      { isFinal: true, 0: { transcript: "बीस पीस साथ रुपये" }, 1: { transcript: "बीस पीस सात रुपये" }, 2: { transcript: " बीस पीस साथ रुपये " } },
    ] } as never);
    expect(b.events).toContainEqual({ type: "final", transcript: { sessionId: "s1", segmentId: 0, text: "बीस पीस साथ रुपये", alternatives: ["बीस पीस सात रुपये"] } });
  });
  it("a final with no other guess is sent exactly as before", () => {
    const b = browser(); b.adapter.start("s1");
    b.emitResult([["बीस पीस", true]]);
    expect(b.events).toContainEqual({ type: "final", transcript: { sessionId: "s1", segmentId: 0, text: "बीस पीस" } });
  });
});
