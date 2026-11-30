// Lane A app shell for the final design: phone app with a top bar and a dock (the voice panel is
// the home screen and an overlay elsewhere), or on desktop a sidebar + workspace + voice panel.
// It draws the runtime's view and passes her actions back; it holds only screen state.
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { AppActions, AppRuntime, AppView, Lang } from "./runtime";
import { KeypadSheet, type KeyField, type KeypadState } from "./keypad-sheet";
import { LangContext } from "./ui-kit";
import { HomeExtras, Sidebar, Workspace, type Screen } from "./views";
import { TabBar, VoicePanel, flowState } from "./voice-panel";

/** The demo aids (sample hisaab, save simulations, sentence picker) appear only with ?demo. */
function demoRequested(): boolean {
  return typeof window !== "undefined" && new URLSearchParams(window.location.search).has("demo");
}
function savedLang(): Lang {
  try { return localStorage.getItem("kkh.pref.lang") === "en" ? "en" : "hi"; } catch { return "hi"; }
}
function useDesk(): boolean {
  const q = "(min-width:1024px)";
  const [desk, setDesk] = useState(() => typeof matchMedia === "function" && matchMedia(q).matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const m = matchMedia(q), f = () => setDesk(m.matches);
    m.addEventListener?.("change", f); return () => m.removeEventListener?.("change", f);
  }, []);
  return desk;
}

export function App({ runtime }: { readonly runtime: AppRuntime }) {
  const view = useSyncExternalStore(runtime.subscribe, runtime.view, runtime.view);
  const inject = useCallback((text: string) => {
    runtime.actions.releaseTalk();
    runtime.dispatch({ type: "final_transcript", transcript: { sessionId: `demo-${Date.now()}`, segmentId: 0, text } });
  }, [runtime]);
  return <AppScreen view={view} actions={runtime.actions} demo={demoRequested()} inject={inject} />;
}

type KeyMode = { readonly kind: "create"; readonly got: Readonly<Record<string, number>> } | { readonly kind: "answer" | "edit" | "stock" };
const FIELD_OF: Readonly<Record<string, "pieces" | "ratePaise" | "receivedPaise" | "rejectedCount">> = { pieces: "pieces", rate: "ratePaise", recv: "receivedPaise", rej: "rejectedCount" };
const ASKED: Readonly<Record<string, KeyField>> = { pieces: "pieces", ratePaise: "rate", receivedPaise: "recv", rejectedCount: "rej" };

/** The whole app for one view. Pure enough to render in Node tests. */
export function AppScreen({ view, actions, demo = false, inject = () => {}, desk: deskProp }: {
  readonly view: AppView; readonly actions: AppActions; readonly demo?: boolean; readonly inject?: (text: string) => void; readonly desk?: boolean;
}) {
  const deskQuery = useDesk(), desk = deskProp ?? deskQuery;
  const [lang, setLangState] = useState<Lang>(savedLang);
  const [screen, setScreen] = useState<Screen>("today");
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [keypad, setKeypad] = useState<KeypadState | null>(null);
  const [keyMode, setKeyMode] = useState<KeyMode>({ kind: "answer" });
  const [dismissed, setDismissed] = useState<AppView["captions"] | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const L = (hi: string, en: string) => (lang === "en" ? en : hi);

  useEffect(() => { actions.setLang(lang); document.documentElement.lang = lang === "en" ? "en" : "hi"; }, [lang, actions]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 4000); return () => clearTimeout(t); }, [toast]);
  const setLang = (l: Lang) => { setLangState(l); try { localStorage.setItem("kkh.pref.lang", l); } catch { /* per-device convenience only */ } setToast(l === "en" ? "Language: English" : "भाषा: हिंदी"); };
  const langToggle = <div className="lang" role="group" aria-label={L("भाषा", "Language")}>
    <button type="button" aria-pressed={lang === "hi"} lang="hi" onClick={() => setLang("hi")}>हिं</button>
    <button type="button" aria-pressed={lang === "en"} lang="en" onClick={() => setLang("en")}>EN</button></div>;

  const isDismissed = dismissed !== null && dismissed === view.captions;
  const { wf: rawWf, stock } = flowState(view);
  const wf = isDismissed && rawWf === "SAVED" && !stock ? "IDLE" : rawWf;
  const active = view.listening || keypad !== null || wf !== "IDLE" || view.notice !== null || (!isDismissed && view.captions.some((c) => c.replyId !== "intro"));
  const mode = desk ? "dock" : screen === "today" ? "home" : voiceOpen || active ? "overlay" : "hidden";
  const sticky = ["AWAITING_CONFIRM", "SAVE_FAILED", "UNVERIFIED", "SAVED"].includes(wf);
  useEffect(() => {
    document.body.dataset.vp = mode;
    document.body.toggleAttribute("data-cta", sticky && mode !== "hidden");
  }, [mode, sticky]);

  const go = (s: string) => { setScreen(s as Screen); if (wf === "IDLE" && !view.listening) { setVoiceOpen(false); setDismissed(view.captions); actions.clearNotice(); } if (typeof scrollTo === "function") scrollTo(0, 0); };
  // One selected batch for the whole app: the runtime's (a batch chosen by voice is the one shown).
  const selected = view.model.selectedBatchId;
  const pick = (id: string) => { actions.selectBatch(id); go("detail"); };
  const done = () => { setDismissed(view.captions); actions.clearNotice(); actions.closeStock(); actions.clearError(); setVoiceOpen(false); };

  const labels: Record<KeyField, string> = {
    pieces: L("कितने पीस दिए?", "How many pieces did you hand over?"), rate: L("हर पीस का रेट कितना?", "Rate per piece?"),
    recv: L("कितने रुपये मिले?", "How much money did you receive?"), rej: L("कितने पीस रिजेक्ट हुए?", "How many pieces were rejected?"),
    stock: L("कितने पीस माल आया?", "How many pieces came in?"),
  };
  const asked = view.model.draft && view.model.requestedField ? ASKED[view.model.requestedField] ?? null : null, field = asked;
  const keypadUsable = !view.model.draft || asked !== null;
  const openKeypad = (edit?: "pieces" | "rate" | "recv") => {
    setVoiceOpen(true);
    if (edit) { setKeyMode({ kind: "edit" }); setKeypad({ field: edit, label: labels[edit], val: "", edit: true }); return; }
    if (field) { setKeyMode({ kind: "answer" }); setKeypad({ field, label: labels[field], val: "" }); return; }
    // A new batch only when no draft is open: a typed figure must never land in another draft's field.
    if (!view.model.draft) { setKeyMode({ kind: "create", got: {} }); setKeypad({ field: "pieces", label: labels.pieces, val: "" }); }
  };
  const openStockKeypad = () => { setVoiceOpen(true); setKeyMode({ kind: "stock" }); setKeypad({ field: "stock", label: labels.stock, val: "" }); };
  const onOk = (value: number) => {
    const k = keypad; if (!k) return;
    if (keyMode.kind === "stock") { setKeypad(null); actions.startStock(value, "typed"); return; }
    if (keyMode.kind === "create") {
      const got = { ...keyMode.got, [FIELD_OF[k.field]!]: value }, nextField: KeyField | null = got.ratePaise === undefined ? "rate" : got.receivedPaise === undefined ? "recv" : null;
      if (nextField) { setKeyMode({ kind: "create", got }); setKeypad({ field: nextField, label: labels[nextField], val: "" }); return; }
      setKeypad(null); actions.typedFields(got); return;
    }
    setKeypad(null); actions.typedFields({ [FIELD_OF[k.field]!]: value });
  };

  const home = <HomeExtras view={view} actions={actions} go={go} pick={pick} selected={selected} desk={desk} demo={demo} langToggle={langToggle} openStockKeypad={openStockKeypad} openKeypad={() => openKeypad()} />;
  return <LangContext.Provider value={lang}>
    <div className="shell">
      <Sidebar screen={screen} go={go} langToggle={langToggle} />
      <main className="work" id="work" tabIndex={-1}>
        <Workspace screen={screen} view={view} actions={actions} go={go} pick={pick} selected={selected} desk={desk} demo={demo} langToggle={langToggle} openStockKeypad={openStockKeypad} />
      </main>
      <VoicePanel view={view} actions={actions} desk={desk} demo={demo} mode={mode} keypadOpen={keypad !== null} keypadUsable={keypadUsable} dismissed={isDismissed}
        openKeypad={openKeypad} openStockKeypad={openStockKeypad} go={go} done={done} close={done} inject={inject} home={home} langToggle={langToggle} />
    </div>
    {desk ? null : <TabBar view={view} actions={actions} screen={screen} overlay={mode === "overlay"} go={go} />}
    <KeypadSheet k={keypad} onChange={setKeypad} onOk={onOk} onClose={() => setKeypad(null)} />
    {toast ? <div className="toast" role="status" aria-live="polite">{toast}</div> : null}
  </LangContext.Provider>;
}
