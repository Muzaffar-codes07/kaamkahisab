// Lane A screens: pure components drawn from the runtime's view. Fixed interface labels only, in
// Devanagari like the spoken replies (#23); the reply wording itself comes from formatReply.
import type { WorkflowState } from "../contract";
import type { AppActions, AppView, Caption } from "./runtime";

/** Same rule as the runtime: no listening while the app speaks or a save is unresolved. */
export function micBlocked(view: AppView): boolean {
  const s = view.model.state;
  return view.speaking || s === "READBACK" || s === "SAVING" || s === "UNVERIFIED" || view.model.suspended;
}

/** Status line for each workflow state. "सेव हो गया" appears only once a save is verified. */
export const STATUS_TEXT: Readonly<Record<WorkflowState, string>> = {
  IDLE: "बटन दबाकर बैच का हिसाब बोलिए",
  LISTENING: "सुन रहे हैं…",
  DRAFT: "थोड़ी और जानकारी चाहिए",
  READBACK: "पढ़कर सुना रहे हैं…",
  AWAITING_CONFIRM: "सही है तो “हाँ” बोलिए, गलत है तो सही संख्या बोलिए",
  SAVING: "सेव हो रहा है…",
  SAVED: "सेव हो गया",
  SAVE_FAILED: "सेव नहीं हुआ",
  UNVERIFIED: "पक्का नहीं — सेव हुआ या नहीं, जाँच रहे हैं",
};

export function StatusBanner({ view }: { readonly view: AppView }) {
  const state = view.model.state;
  return (
    <p className={`status status-${state.toLowerCase()}`} role="status" data-state={state}>
      {STATUS_TEXT[state]}
    </p>
  );
}

export function TalkButton({ view, actions }: { readonly view: AppView; readonly actions: Pick<AppActions, "pressTalk" | "releaseTalk"> }) {
  const blocked = micBlocked(view);
  return (
    <button
      type="button"
      className="talk"
      aria-pressed={view.listening}
      disabled={blocked}
      onPointerDown={(e) => {
        if (e.button !== 0) return; // primary button or touch only
        e.currentTarget.setPointerCapture?.(e.pointerId);
        actions.pressTalk();
      }}
      onPointerUp={() => actions.releaseTalk()}
      onPointerCancel={() => actions.releaseTalk()}
      // Losing the pointer or focus before release must never leave the mic open.
      onLostPointerCapture={() => actions.releaseTalk()}
      onBlur={() => actions.releaseTalk()}
      onKeyDown={(e) => {
        if (e.key !== " " && e.key !== "Enter") return;
        e.preventDefault(); // always: no scrolling or click from a held key
        if (!e.repeat) actions.pressTalk();
      }}
      onKeyUp={(e) => {
        if (e.key !== " " && e.key !== "Enter") return;
        e.preventDefault();
        actions.releaseTalk();
      }}
    >
      {view.listening ? "बोलिए — हो जाए तो छोड़िए" : "दबाकर बोलिए"}
    </button>
  );
}

/** What she is saying now (may change) is kept apart from what was finally heard. */
/** Shown when a press ends with nothing heard: most often the button was released too soon. */
export const HOLD_LONGER_HINT = "कुछ सुनाई नहीं दिया। बटन दबाए रखिए, “सुन रहे हैं…” दिखने के बाद बोलिए, फिर छोड़िए।";

export function Heard({ view }: { readonly view: AppView }) {
  if (view.heardNothing && !view.listening) return <p className="hint" role="status">{HOLD_LONGER_HINT}</p>;
  if (!view.interim && !view.lastFinal) return null;
  return (
    <div className="heard">
      {view.interim ? <p className="interim" lang="hi">{view.interim}</p> : null}
      {view.lastFinal ? <p className="final" lang="hi"><span className="label">आपने कहा:</span> {view.lastFinal}</p> : null}
    </div>
  );
}

/** Captions show exactly what was spoken; a developer fallback is marked and never spoken. The
 * opening intro on an empty start (#78) is the one reply shown without being spoken. */
export function Captions({ captions }: { readonly captions: readonly Caption[] }) {
  return (
    <section className="captions" aria-live="polite" aria-label="जवाब">
      {captions.map((c, i) => (
        <p key={`${c.replyId}-${i}`} className={c.developerFallback ? "caption dev" : "caption"} lang={c.developerFallback ? "en" : "hi"}>
          {c.developerFallback ? <span className="badge" lang="en">DEV · not spoken</span> : null}
          {c.text}
        </p>
      ))}
    </section>
  );
}

export function PrivacyNotice() {
  return (
    <aside className="privacy">
      <p>
        आपकी आवाज़ ब्राउज़र की स्पीच सर्विस को जा सकती है, और ऐप के बोले गए जवाब (उनकी संख्याएँ भी)
        नेटवर्क वॉइस से बोले जा सकते हैं। इसलिए बोले गए हिसाब की संख्याएँ फ़ोन से बाहर जा सकती हैं।
        सेव किया हिसाब सिर्फ़ इस फ़ोन के ब्राउज़र में रहता है — कोई अकाउंट या एन्क्रिप्शन नहीं।
        ब्राउज़र का डेटा साफ़ करने से हिसाब मिट जाएगा, इसलिए “हिसाब का बैकअप” से फ़ाइल बनाकर रखिए।
      </p>
    </aside>
  );
}

/** On-screen consent and control: the disclosed fallback when speech can't be used. */
export function ConfirmControls({ view, actions }: { readonly view: AppView; readonly actions: Pick<AppActions, "confirm" | "replay" | "cancel"> }) {
  const s = view.model.state;
  const canConfirm = s === "AWAITING_CONFIRM" && view.model.confirmationRevision === view.model.draftRevision;
  const canReplay = view.model.draft !== null && (s === "AWAITING_CONFIRM" || s === "DRAFT");
  const canCancel = view.model.draft !== null || view.model.awaitingBatch !== null || s === "SAVING" || s === "UNVERIFIED";
  return (
    <div className="controls">
      <button type="button" className="confirm" disabled={!canConfirm} onClick={() => actions.confirm()}>हाँ, सही है</button>
      <button type="button" disabled={!canReplay} onClick={() => actions.replay()}>दोबारा सुनाइए</button>
      <button type="button" disabled={!canCancel} onClick={() => actions.cancel()}>रहने दो</button>
    </div>
  );
}
