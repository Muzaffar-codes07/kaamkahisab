// Lane A screens: pure components drawn from the runtime's view. No Hindi reply wording here:
// spoken replies come from lane B's formatReply; these are fixed interface labels only.
import type { WorkflowState } from "../contract";
import type { AppActions, AppView, Caption } from "./runtime";

/** Same rule as the runtime: no listening while the app speaks or a save is unresolved. */
export function micBlocked(view: AppView): boolean {
  const s = view.model.state;
  return view.speaking || s === "READBACK" || s === "SAVING" || s === "UNVERIFIED" || view.model.suspended;
}

/** Status line for each workflow state. "Save ho gaya" appears only once a save is verified. */
export const STATUS_TEXT: Readonly<Record<WorkflowState, string>> = {
  IDLE: "Button dabaa kar batch batayiye",
  LISTENING: "Sun rahe hain…",
  DRAFT: "Thodi aur jaankari chahiye",
  READBACK: "Padh kar suna rahe hain…",
  AWAITING_CONFIRM: "Sahi hai to \"haan\" boliye, galat hai to sahi number boliye",
  SAVING: "Save ho raha hai…",
  SAVED: "Save ho gaya",
  SAVE_FAILED: "Save nahi hua",
  UNVERIFIED: "Pakka nahi — save hua ya nahi, check kar rahe hain",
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
      {view.listening ? "Bol rahe hain — chhodiye jab ho jaaye" : "Dabaa kar boliye"}
    </button>
  );
}

/** What she is saying now (may change) is kept apart from what was finally heard. */
/** Shown when a press ends with nothing heard: most often the button was released too soon. */
export const HOLD_LONGER_HINT = "Kuch sunai nahi diya. Button dabaa kar rakhiye, \"Sun rahe hain…\" dikhne ke baad boliye, phir chhodiye.";

export function Heard({ view }: { readonly view: AppView }) {
  if (view.heardNothing && !view.listening) return <p className="hint" role="status">{HOLD_LONGER_HINT}</p>;
  if (!view.interim && !view.lastFinal) return null;
  return (
    <div className="heard">
      {view.interim ? <p className="interim" lang="hi">{view.interim}</p> : null}
      {view.lastFinal ? <p className="final" lang="hi"><span className="label">Aapne kaha:</span> {view.lastFinal}</p> : null}
    </div>
  );
}

/** Captions show exactly what was spoken; a developer fallback is marked and never spoken. */
export function Captions({ captions }: { readonly captions: readonly Caption[] }) {
  return (
    <section className="captions" aria-live="polite" aria-label="Jawab">
      {captions.map((c, i) => (
        <p key={`${c.replyId}-${i}`} className={c.developerFallback ? "caption dev" : "caption"} lang={c.developerFallback ? "en" : "hi"}>
          {c.developerFallback ? <span className="badge">DEV · not spoken</span> : null}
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
        Aapki aawaz browser ki speech service ko ja sakti hai, aur app ke bole gaye jawab (unke number bhi)
        network voice se bole ja sakte hain. Isliye bole gaye hisaab ke number phone se bahar ja sakte hain.
        Saved hisaab sirf is phone ke browser mein rehta hai — koi account ya encryption nahi.
        Browser data saaf karne se hisaab mit jaayega, isliye "Hisaab ka backup" se file bana kar rakhiye.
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
      <button type="button" className="confirm" disabled={!canConfirm} onClick={() => actions.confirm()}>Haan, sahi hai</button>
      <button type="button" disabled={!canReplay} onClick={() => actions.replay()}>Dobara sunaiye</button>
      <button type="button" disabled={!canCancel} onClick={() => actions.cancel()}>Rehne do</button>
    </div>
  );
}
