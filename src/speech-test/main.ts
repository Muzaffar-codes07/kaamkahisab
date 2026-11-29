// Standalone diagnostic: no contract, app or lane imports.

interface RecognitionResult {
  readonly isFinal: boolean;
  readonly [index: number]: { readonly transcript: string } | undefined;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string; message?: string }) => void) | null;
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionConstructor = new () => Recognition;
const speechWindow = window as Window & {
  SpeechRecognition?: RecognitionConstructor;
  webkitSpeechRecognition?: RecognitionConstructor;
};
const RecognitionApi = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
const synthesis = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window
  ? window.speechSynthesis : null;
const TEST_SENTENCE = "बीस पीस दिए, छह रुपये हर पीस, चालीस रुपये मिले।";
const root = document.getElementById("speech-test");
if (!root) throw new Error("Missing speech test root");
root.innerHTML = `
<main>
  <header><span class="eyebrow">KAAMKAHISAB · DEVICE CHECK</span>
    <h1>Can this device hear<br>and speak Hindi?</h1>
    <p>A standalone speech test. Use synthetic figures. Nothing here parses or saves a batch.</p></header>
  <aside>Speech recognition may send audio to a browser speech service. A network voice may send reply text.
    Run on localhost or HTTPS; allow the microphone when prompted.</aside>
  <section><h2>1. Check availability</h2>
    <dl><dt>Recognition API</dt><dd id="recognition-cap"></dd><dt>Synthesis API</dt><dd id="synthesis-cap"></dd>
    <dt>Secure context</dt><dd id="secure-cap"></dd></dl></section>
  <section><h2>2. Hold to talk · hi-IN</h2>
    <p>Hold while speaking, then release. On a keyboard, hold Space or Enter.
    Release after granting permission; press again if needed.</p>
    <p class="sentence" lang="hi">${TEST_SENTENCE}</p>
    <button id="talk" type="button" aria-pressed="false">Hold to talk</button>
    <p id="recognition-state" role="status">Not started</p>
    <div class="transcripts"><div><h3>Interim · may change</h3><p id="interim" lang="hi">—</p></div>
    <div><h3>Final · current attempt</h3><p id="final" lang="hi" aria-live="polite">—</p></div></div></section>
  <section><h2>3. Listen to a Hindi voice</h2>
    <label for="voices">Available hi-IN voices</label><select id="voices"></select><p id="voice-summary"></p>
    <div class="actions"><button id="refresh-voices" type="button">Refresh voices</button>
    <button id="speak" type="button">Speak test sentence</button><button id="stop-speech" type="button">Stop speech</button></div>
    <p id="synthesis-state" role="status">Not started</p></section>
  <section><h2>4. Copy the result</h2>
    <p>Copy this into the sentence log with the device and tested commit.
    API availability alone is not a successful microphone or listening test.</p>
    <label for="result">Device result log</label><textarea id="result" rows="13" readonly spellcheck="false"></textarea>
    <button id="copy" type="button">Copy result</button><span id="copy-state" role="status"></span>
    <h3>Errors</h3><pre id="errors" role="log">None reported</pre></section>
  <footer>Real microphone and voice quality must be checked on the intended device.</footer>
</main>`;

function element<T extends HTMLElement>(id: string): T {
  const value = document.getElementById(id);
  if (!value) throw new Error(`Missing #${id}`);
  return value as T;
}
const talk = element<HTMLButtonElement>("talk");
const voiceSelect = element<HTMLSelectElement>("voices");
const speak = element<HTMLButtonElement>("speak");
const stopSpeech = element<HTMLButtonElement>("stop-speech");
const resultText = element<HTMLTextAreaElement>("result");
const errorLines: string[] = [];
const attempts: { id: number; startedAt: string; final: string; interim: string; outcome: string }[] = [];
let current: Recognition | null = null;
let held = false;
let voices: SpeechSynthesisVoice[] = [];
let currentUtterance: SpeechSynthesisUtterance | null = null;
let synthesisState = "Not started";
element("recognition-cap").textContent = RecognitionApi ? "Available (device test required)" : "Unavailable";
element("synthesis-cap").textContent = synthesis ? "Available (hi-IN voice checked below)" : "Unavailable";
element("secure-cap").textContent = window.isSecureContext ? "Yes" : "No — use localhost or HTTPS";

function updateLog() {
  resultText.value = [
    "KaamKaHisab hi-IN speech diagnostic", `Captured: ${new Date().toISOString()}`,
    `URL: ${location.origin}${location.pathname}`, `Browser: ${navigator.userAgent}`,
    `Secure context: ${window.isSecureContext}`, `Recognition API: ${Boolean(RecognitionApi)}`,
    `Synthesis API: ${Boolean(synthesis)}`, `Test sentence: ${TEST_SENTENCE}`,
    `hi-IN voices: ${voices.map(v => `${v.name} (${v.voiceURI}; ${v.localService ? "local" : "network"})`).join("; ") || "none"}`,
    `Selected voice: ${voiceSelect.selectedOptions[0]?.textContent ?? "none"}`,
    `Synthesis result: ${synthesisState}`, "Recognition attempts:",
    ...attempts.map(a => `${a.id}. ${a.startedAt} — ${a.outcome}\nFinal: ${a.final || "(none)"}\nInterim: ${a.interim || "(none)"}`),
    "Errors:", ...(errorLines.length ? errorLines : ["None reported"]),
    "Manual listening judgement: [fill in after listening]", "Device / tested commit: [fill in]",
  ].join("\n");
}
function reportError(message: string) {
  errorLines.push(`${new Date().toISOString()} ${message}`);
  element("errors").textContent = errorLines.join("\n"); updateLog();
}
function updateControls() {
  talk.disabled = !RecognitionApi || currentUtterance !== null;
  speak.disabled = !synthesis || voices.length === 0 || current !== null || currentUtterance !== null;
  stopSpeech.disabled = currentUtterance === null;
  talk.setAttribute("aria-pressed", String(held));
}
function stopRecognition() {
  held = false; updateControls();
  if (!current) return;
  element("recognition-state").textContent = "Stopping — waiting for final text";
  try { current.stop(); } catch (error) { reportError(`Recognition stop: ${String(error)}`); }
}
function startRecognition() {
  if (!RecognitionApi || current || currentUtterance) return;
  held = true;
  const recognition = new RecognitionApi();
  current = recognition;
  recognition.lang = "hi-IN"; recognition.continuous = true; recognition.interimResults = true;
  const attempt = { id: attempts.length + 1, startedAt: new Date().toISOString(), final: "", interim: "", outcome: "starting" };
  attempts.push(attempt);
  element("final").textContent = "—"; element("interim").textContent = "—";
  element("recognition-state").textContent = "Starting — allow microphone access if asked";
  recognition.onstart = () => {
    attempt.outcome = "listening"; element("recognition-state").textContent = "Listening · hi-IN";
    if (!held) stopRecognition();
    updateLog();
  };
  recognition.onresult = event => {
    // Rebuild the complete session list so repeated final events never append twice.
    const finals: string[] = [], interim: string[] = [];
    for (let i = 0; i < event.results.length; i++) {
      const item = event.results[i];
      if (item) (item.isFinal ? finals : interim).push(item[0]?.transcript ?? "");
    }
    attempt.final = finals.join(" ").trim(); attempt.interim = interim.join(" ").trim();
    element("final").textContent = attempt.final || "—";
    element("interim").textContent = attempt.interim || "—"; updateLog();
  };
  recognition.onerror = event => {
    attempt.outcome = `error: ${event.error}`; element("recognition-state").textContent = attempt.outcome;
    reportError(`Recognition: ${event.error}${event.message ? ` — ${event.message}` : ""}`);
  };
  recognition.onend = () => {
    if (!attempt.outcome.startsWith("error:")) attempt.outcome = attempt.final ? "ended with final text" : "ended without final text";
    element("recognition-state").textContent = attempt.outcome;
    if (current === recognition) current = null;
    held = false; updateControls(); updateLog();
  };
  updateControls(); updateLog();
  try { recognition.start(); } catch (error) {
    attempt.outcome = `start failed: ${String(error)}`; current = null; held = false;
    element("recognition-state").textContent = attempt.outcome;
    reportError(`Recognition ${attempt.outcome}`); updateControls();
  }
}
talk.addEventListener("pointerdown", event => {
  if (event.button !== 0) return;
  event.preventDefault(); talk.setPointerCapture(event.pointerId); startRecognition();
});
talk.addEventListener("pointerup", stopRecognition);
talk.addEventListener("pointercancel", stopRecognition);
talk.addEventListener("lostpointercapture", () => { if (held) stopRecognition(); });
talk.addEventListener("keydown", event => {
  if (event.code === "Space" || event.code === "Enter") {
    event.preventDefault(); if (!event.repeat) startRecognition();
  }
});
talk.addEventListener("keyup", event => {
  if (event.code === "Space" || event.code === "Enter") { event.preventDefault(); stopRecognition(); }
});
window.addEventListener("blur", () => { if (held) stopRecognition(); });

function refreshVoices() {
  const previous = voiceSelect.value;
  try { voices = synthesis?.getVoices().filter(v => v.lang.toLowerCase().replace("_", "-") === "hi-in") ?? []; }
  catch (error) { voices = []; reportError(`Voice list: ${String(error)}`); }
  voiceSelect.replaceChildren();
  for (const voice of voices) {
    const option = document.createElement("option"); option.value = voice.voiceURI;
    option.textContent = `${voice.name} · ${voice.lang} · ${voice.localService ? "local" : "network"}`;
    voiceSelect.append(option);
  }
  if (voices.some(v => v.voiceURI === previous)) voiceSelect.value = previous;
  voiceSelect.disabled = voices.length === 0;
  element("voice-summary").textContent = voices.length ? `${voices.length} hi-IN voice(s). Listen and record whether the sentence is understandable.`
    : "No hi-IN voice available. Try Refresh voices after a moment; record unavailable if it stays empty.";
  updateControls(); updateLog();
}
element("refresh-voices").addEventListener("click", refreshVoices);
voiceSelect.addEventListener("change", updateLog);
synthesis?.addEventListener("voiceschanged", refreshVoices);
speak.addEventListener("click", () => {
  const voice = voices.find(v => v.voiceURI === voiceSelect.value);
  if (!synthesis || !voice || current || currentUtterance) return;
  const utterance = new SpeechSynthesisUtterance(TEST_SENTENCE); currentUtterance = utterance;
  utterance.lang = "hi-IN"; utterance.voice = voice; utterance.rate = 0.9;
  const finish = (status: string) => {
    if (currentUtterance !== utterance) return;
    currentUtterance = null; synthesisState = status; element("synthesis-state").textContent = status;
    updateControls(); updateLog();
  };
  utterance.onend = () => finish("Playback ended — manual listening judgement required");
  utterance.onerror = event => { reportError(`Synthesis: ${event.error}`); finish(`Synthesis error: ${event.error}`); };
  synthesisState = "Speaking test sentence"; element("synthesis-state").textContent = synthesisState;
  updateControls(); updateLog();
  try { synthesis.speak(utterance); } catch (error) { reportError(`Synthesis: ${String(error)}`); finish("Synthesis failed"); }
});
stopSpeech.addEventListener("click", () => {
  currentUtterance = null; synthesis?.cancel(); synthesisState = "Playback cancelled";
  element("synthesis-state").textContent = synthesisState; updateControls(); updateLog();
});
element("copy").addEventListener("click", async () => {
  updateLog();
  try { await navigator.clipboard.writeText(resultText.value); element("copy-state").textContent = "Copied"; }
  catch { resultText.focus(); resultText.select(); element("copy-state").textContent = "Copy unavailable — log selected; use your device's Copy command."; }
});
refreshVoices();
