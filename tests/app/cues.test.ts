import { describe, expect, it, vi } from "vitest";
import { createCues } from "../../src/app/cues";
import { FakeSpeech, makeRuntime } from "./fakes";

function fakeAudio() {
  const tones: { from: number; to: number }[] = [];
  let created = 0;
  class Ctx {
    currentTime = 0; destination = {}; state = "running";
    constructor() { created += 1; }
    createOscillator() {
      const tone = { from: 0, to: 0 };
      tones.push(tone);
      return { type: "", frequency: { setValueAtTime: (v: number) => { tone.from = v; }, linearRampToValueAtTime: (v: number) => { tone.to = v; } },
        connect: () => ({}), start: () => {}, stop: () => {} };
    }
    createGain() { return { gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, connect: () => ({}) }; }
  }
  return { Ctx, tones, created: () => created };
}

describe("listening cues", () => {
  it("a rising tone and a short vibration when listening starts; a falling tone when it stops", () => {
    const audio = fakeAudio(), vibrate = vi.fn(() => true);
    const cues = createCues({ AudioContext: audio.Ctx, navigator: { vibrate } });
    cues.listenStart(); cues.listenStop();
    expect(audio.tones).toEqual([{ from: 660, to: 880 }, { from: 660, to: 440 }]);
    expect(vibrate).toHaveBeenCalledOnce(); expect(vibrate).toHaveBeenCalledWith(30);
    expect(audio.created()).toBe(1); // one audio context, reused
  });
  it("a phone without audio or vibration gets no cue and no error", () => {
    expect(() => { const c = createCues({}); c.listenStart(); c.listenStop(); }).not.toThrow();
    const broken = createCues({ AudioContext: class { constructor() { throw new Error("no audio"); } } as never, navigator: { vibrate: () => { throw new Error("no"); } } });
    expect(() => { broken.listenStart(); broken.listenStop(); }).not.toThrow();
  });
  it("a rejected audio resume is contained and does not interrupt the cue call", async () => {
    const audio = fakeAudio();
    class SuspendedContext extends audio.Ctx {
      state = "suspended";
      resume() { return Promise.reject(new Error("audio unavailable")); }
    }
    const cues = createCues({ AudioContext: SuspendedContext });
    expect(() => cues.listenStart()).not.toThrow();
    await Promise.resolve();
    expect(audio.tones).toEqual([{ from: 660, to: 880 }]);
  });
  it("the runtime cues once when the mic opens and once when that turn ends", async () => {
    const listenStart = vi.fn(), listenStop = vi.fn();
    const speech = new FakeSpeech(); speech.outcome = "hold";
    const { runtime } = makeRuntime({ speech, cues: { listenStart, listenStop } });
    runtime.actions.pressTalk();
    expect(listenStart).toHaveBeenCalledOnce(); expect(listenStop).not.toHaveBeenCalled();
    const session = speech.calls.find((c) => c.startsWith("start:"))!.slice(6);
    runtime.actions.releaseTalk(); speech.onEvent({ type: "ended", sessionId: session }); await runtime.idle();
    expect(listenStop).toHaveBeenCalledOnce();
  });
  it("a cue that throws never stops listening", () => {
    const speech = new FakeSpeech(); speech.outcome = "hold";
    const { runtime } = makeRuntime({ speech, cues: { listenStart: () => { throw new Error("boom"); }, listenStop: () => {} } });
    runtime.actions.pressTalk();
    expect(runtime.view().listening).toBe(true);
    expect(speech.calls.some((c) => c.startsWith("start:"))).toBe(true);
  });
});
