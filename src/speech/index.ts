import type { FinalTranscript, SpeechAdapter, SpeechAdapterOptions, SpeechCapabilities, SpeechEvent, SpeechVoice } from "../contract";

/** A final result plus the recogniser's other guesses for the same audio, best first (#24).
 * Still a FinalTranscript: the frozen contract is unchanged, and a reader may ignore them. */
export type HeardTranscript = FinalTranscript & { readonly alternatives?: readonly string[] };
/** The first guess plus up to two alternatives. */
const MAX_ALTERNATIVES = 3;

// Browser-only details stay in this lane. No parser, money, store or workflow dependency.
interface RecognitionResult {
  readonly isFinal: boolean;
  readonly [index: number]: { readonly transcript: string } | undefined;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((event: { error: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  onstart?: (() => void) | null;
  start(): void;
  stop(): void;
  abort?(): void;
}
type BrowserWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
  SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance;
};
interface Session {
  readonly id: string;
  readonly recognition: Recognition;
  readonly finals: Set<number>;
  stopping: boolean;
}
interface Playback {
  readonly utterance: SpeechSynthesisUtterance;
  readonly reject: (reason: Error) => void;
}

/** No speech starts at construction. The caller starts a fresh, uniquely named
 * recognition session per press. stop() lets final results arrive until end;
 * speak()/dispose() abort and detach recognition so output cannot become input.
 * speak resolves only on end and rejects on error, cancellation or unavailability.
 */
export function createSpeechAdapter(options: SpeechAdapterOptions): SpeechAdapter {
  const browser = typeof window === "undefined" ? undefined : window as BrowserWindow;
  const RecognitionApi = browser?.SpeechRecognition ?? browser?.webkitSpeechRecognition;
  const Utterance = browser?.SpeechSynthesisUtterance;
  const synthesis = browser?.speechSynthesis;
  const usedSessions = new Set<string>();
  let disposed = false;
  let active: Session | null = null;
  let playback: Playback | null = null;
  let preparingSpeech = false;

  function emit(event: SpeechEvent) {
    if (!disposed) options.onEvent(event);
  }
  function error(message: string) { emit({ type: "error", message }); }
  function hindiVoices(): SpeechSynthesisVoice[] {
    return synthesis?.getVoices().filter(v => v.lang.toLowerCase().replace("_", "-") === "hi-in") ?? [];
  }
  /** Hindi voices, plus English ones for the English screen language (listEnglishVoices). */
  function speakableVoices(): SpeechSynthesisVoice[] {
    return synthesis?.getVoices().filter(v => { const l = v.lang.toLowerCase().replace("_", "-"); return l === "hi-in" || l.startsWith("en"); }) ?? [];
  }
  function capabilities(): SpeechCapabilities {
    let voices: SpeechSynthesisVoice[] = [];
    try { voices = hindiVoices(); } catch { /* Availability does not imply a usable voice. */ }
    return {
      recognition: Boolean(RecognitionApi), synthesis: Boolean(synthesis && Utterance),
      hindiVoices: voices.map(({ name, lang, voiceURI, localService }) => ({ name, lang, voiceURI, localService })),
    };
  }
  const voicesChanged = () => emit({ type: "capabilities", capabilities: capabilities() });
  synthesis?.addEventListener("voiceschanged", voicesChanged);

  function finishSession(session: Session) {
    if (active !== session) return;
    active = null;
    session.recognition.onresult = null;
    session.recognition.onerror = null;
    session.recognition.onend = null;
    session.recognition.onstart = null;
    emit({ type: "ended", sessionId: session.id });
  }
  function abortRecognition(): boolean {
    if (!active) return true;
    const session = active;
    // Detach before invoking the browser: abort may synchronously deliver events.
    finishSession(session);
    try {
      if (session.recognition.abort) session.recognition.abort();
      else session.recognition.stop();
      return true;
    } catch (cause) { error(`Recognition abort failed: ${String(cause)}`); return false; }
  }
  function start(sessionId: string) {
    if (disposed) return;
    if (!sessionId.trim() || usedSessions.has(sessionId)) { error("Use a fresh, non-empty recognition session ID"); return; }
    if (active || playback || preparingSpeech) { error("Recognition cannot start during another listening or speaking turn"); return; }
    usedSessions.add(sessionId);
    if (!RecognitionApi) {
      error("Speech recognition unavailable"); emit({ type: "ended", sessionId }); return;
    }
    let session: Session;
    try {
      const recognition = new RecognitionApi();
      recognition.lang = options.lang;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = MAX_ALTERNATIVES;
      session = { id: sessionId, recognition, finals: new Set(), stopping: false };
      active = session;
      recognition.onresult = event => {
        if (disposed || active !== session) return;
        const interim: string[] = [];
        for (let i = 0; i < event.results.length; i++) {
          if (disposed || active !== session) return;
          const item = event.results[i];
          if (!item) continue;
          const text = item[0]?.transcript ?? "";
          if (item.isFinal) {
            if (session.finals.has(i)) continue;
            session.finals.add(i);
            const alternatives: string[] = [];
            for (let k = 1; k < MAX_ALTERNATIVES; k++) {
              const guess = item[k]?.transcript?.trim();
              if (guess && guess !== text.trim() && !alternatives.includes(guess)) alternatives.push(guess);
            }
            const transcript: HeardTranscript = alternatives.length ? { sessionId, segmentId: i, text, alternatives } : { sessionId, segmentId: i, text };
            emit({ type: "final", transcript });
          } else interim.push(text);
        }
        // Empty interim text explicitly clears any previous tentative caption.
        if (!disposed && active === session) emit({ type: "interim", sessionId, text: interim.join(" ").trim() });
      };
      recognition.onerror = event => {
        if (disposed || active !== session) return;
        error(`Recognition: ${event.error}${event.message ? ` — ${event.message}` : ""}`);
        abortRecognition();
      };
      recognition.onend = () => { if (!disposed) finishSession(session); };
      // Chrome ignores stop() before listening has begun. Without this, a quick tap keeps
      // the mic open after release and the turn never ends. Stop again once it has started.
      recognition.onstart = () => {
        if (disposed || active !== session || !session.stopping) return;
        try { recognition.stop(); }
        catch (cause) { error(`Recognition stop failed: ${String(cause)}`); abortRecognition(); }
      };
      recognition.start();
    } catch (cause) {
      error(`Recognition start failed: ${String(cause)}`);
      if (active?.id === sessionId) finishSession(active);
      else emit({ type: "ended", sessionId });
    }
  }
  function stop() {
    if (disposed || !active || active.stopping) return;
    const session = active;
    session.stopping = true;
    try { session.recognition.stop(); }
    catch (cause) { error(`Recognition stop failed: ${String(cause)}`); abortRecognition(); }
  }
  function cancelled(): Error {
    const reason = new Error("Speech cancelled"); reason.name = "AbortError"; return reason;
  }
  function cancelSpeech() {
    const pending = playback;
    if (!pending) return;
    playback = null;
    pending.utterance.onend = null;
    pending.utterance.onerror = null;
    // Settle ourselves: browsers need not fire an end/error event after cancel().
    pending.reject(cancelled());
    try { synthesis?.cancel(); } catch (cause) { error(`Speech cancellation failed: ${String(cause)}`); }
  }
  function speak(text: string, voiceURI: string): Promise<void> {
    if (disposed) return Promise.reject(new Error("Speech adapter disposed"));
    if (!synthesis || !Utterance) {
      error("Speech synthesis unavailable"); return Promise.reject(new Error("Speech synthesis unavailable"));
    }
    let voice: SpeechSynthesisVoice | undefined;
    try { voice = speakableVoices().find(v => v.voiceURI === voiceURI); }
    catch (cause) { error(`Voice list failed: ${String(cause)}`); return Promise.reject(new Error("Voice list unavailable")); }
    if (!voice) { error("Requested hi-IN voice unavailable"); return Promise.reject(new Error("Requested hi-IN voice unavailable")); }
    preparingSpeech = true;
    try {
      cancelSpeech();
      if (!abortRecognition()) return Promise.reject(new Error("Cannot stop microphone before speech"));
      if (disposed) return Promise.reject(new Error("Speech adapter disposed"));
      return new Promise<void>((resolve, reject) => {
      let utterance: SpeechSynthesisUtterance;
      try { utterance = new Utterance(text); }
      catch (cause) { error(`Speech construction failed: ${String(cause)}`); reject(new Error("Speech construction failed")); return; }
      utterance.lang = voice.lang.toLowerCase().replace("_", "-").startsWith("en") ? voice.lang : options.lang;
      utterance.voice = voice; utterance.rate = 0.9;
      const pending: Playback = { utterance, reject };
      playback = pending;
      const finish = (reason?: Error) => {
        if (playback !== pending) return;
        playback = null; utterance.onend = null; utterance.onerror = null;
        if (reason) { error(reason.message); reject(reason); } else resolve();
      };
      utterance.onend = () => finish();
      utterance.onerror = event => finish(new Error(`Synthesis: ${event.error}`));
      try { synthesis.speak(utterance); }
      catch (cause) { finish(new Error(`Synthesis failed: ${String(cause)}`)); }
      });
    } finally { preparingSpeech = false; }
  }
  function dispose() {
    if (disposed) return;
    disposed = true; // No callbacks after disposal, including synchronous abort/cancel callbacks.
    abortRecognition(); cancelSpeech();
    synthesis?.removeEventListener("voiceschanged", voicesChanged);
    usedSessions.clear();
  }
  const adapter: SpeechAdapter = { capabilities, start, stop, speak, cancelSpeech, dispose };
  voicesChanged();
  return adapter;
}

/** English voices for the English screen language, Indian English first. Recognition stays hi-IN. */
export function listEnglishVoices(): SpeechVoice[] {
  try {
    const voices = typeof window === "undefined" ? [] : window.speechSynthesis?.getVoices() ?? [];
    return voices.filter(v => v.lang.toLowerCase().startsWith("en"))
      .sort((a, b) => Number(/in$/i.test(b.lang)) - Number(/in$/i.test(a.lang)))
      .map(({ name, lang, voiceURI, localService }) => ({ name, lang, voiceURI, localService }));
  } catch {
    return [];
  }
}
