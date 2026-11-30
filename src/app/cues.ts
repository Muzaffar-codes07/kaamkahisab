// Lane A listening cues: a short rising tone and a tap of vibration when the mic opens, a falling
// tone when it closes, so she knows it is listening without looking at the screen (#26).
export interface Cues {
  readonly listenStart: () => void;
  readonly listenStop: () => void;
}

type AudioContextLike = {
  readonly currentTime: number;
  readonly destination: unknown;
  readonly state?: string;
  resume?: () => Promise<void>;
  createOscillator: () => {
    type: string;
    frequency: { setValueAtTime: (v: number, t: number) => void; linearRampToValueAtTime: (v: number, t: number) => void };
    connect: (node: unknown) => unknown; start: (t: number) => void; stop: (t: number) => void;
  };
  createGain: () => {
    gain: { setValueAtTime: (v: number, t: number) => void; exponentialRampToValueAtTime: (v: number, t: number) => void };
    connect: (node: unknown) => unknown;
  };
};
type CueBrowser = {
  readonly AudioContext?: new () => AudioContextLike;
  readonly webkitAudioContext?: new () => AudioContextLike;
  readonly navigator?: { vibrate?: (pattern: number | number[]) => boolean };
};

/** Never throws: a phone without audio or vibration simply gets no cue. */
export function createCues(browser: CueBrowser = typeof window === "undefined" ? {} : (window as unknown as CueBrowser)): Cues {
  let context: AudioContextLike | null = null;
  function tone(from: number, to: number): void {
    try {
      const Ctor = browser.AudioContext ?? browser.webkitAudioContext;
      if (!Ctor) return;
      context ??= new Ctor();
      if (context.state === "suspended") {
        const resumed = context.resume?.();
        if (resumed) void resumed.catch(() => { /* audio may remain unavailable */ });
      }
      const now = context.currentTime, osc = context.createOscillator(), gain = context.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(from, now);
      osc.frequency.linearRampToValueAtTime(to, now + 0.09);
      gain.gain.setValueAtTime(0.08, now); // quiet: a cue, not an alarm
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      osc.connect(gain); gain.connect(context.destination);
      osc.start(now); osc.stop(now + 0.13);
    } catch { /* no audio: no cue */ }
  }
  function buzz(ms: number): void {
    try { browser.navigator?.vibrate?.(ms); } catch { /* no vibration */ }
  }
  return {
    listenStart: () => { tone(660, 880); buzz(30); },
    listenStop: () => { tone(660, 440); },
  };
}
