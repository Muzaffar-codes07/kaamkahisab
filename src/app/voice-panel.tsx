// The design's voice panel (home on phones, an overlay on other phone screens, a side panel on
// desktop), drawn from the real runtime: workflow state, spoken replies, the draft and the stock
// entry. Consent rules are the runtime's: "हाँ" is enabled only for a completed current read-back.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Batch, WorkflowState } from "../contract";
import { stockStats } from "./ledger";
import { errorText } from "./panels";
import { OrbCanvas, type OrbMode } from "./orb";
import { Receipt, StockCard, type ChipStatus, type RowKey } from "./receipt";
import type { AppActions, AppView } from "./runtime-types";
import { Ic, R, dateLine, dl, dayKey, greet, pttProps, useL } from "./ui-kit";

export type Wf = WorkflowState | "MICDENIED";
/** How the title reads: plain, a warning (amber) or something that didn't work (red, shakes once). */
type Tone = "err" | "warn" | null;
/** Same rule as the runtime: no listening while the app speaks or a save is unresolved. */
export function micBlocked(view: AppView): boolean {
  const s = view.model.state, st = view.stock.status;
  return view.speaking || s === "READBACK" || s === "SAVING" || s === "UNVERIFIED" || view.model.suspended || st === "readback" || st === "saving";
}
/** The workflow state the panel shows; an open stock entry shows its own steps. */
export function flowState(view: AppView): { readonly wf: Wf; readonly stock: boolean } {
  const st = view.stock.status;
  if (st !== "idle") {
    const map: Record<string, Wf> = { readback: "READBACK", confirm: "AWAITING_CONFIRM", saving: "SAVING", saved: "SAVED", failed: "SAVE_FAILED" };
    return { wf: map[st] ?? "IDLE", stock: true };
  }
  const s = view.model.state;
  if (s === "IDLE" && view.lastError && /not-allowed|service-not-allowed/.test(view.lastError)) return { wf: "MICDENIED", stock: false };
  // The workflow can sit in LISTENING after a turn that heard nothing: the mic is what counts.
  return { wf: view.listening ? "LISTENING" : s === "LISTENING" ? "IDLE" : s, stock: false };
}

const PH: Readonly<Record<string, readonly [string, string, string, string]>> = {
  create: ["बीस पीस दिए, छह रुपये हर पीस, चालीस रुपये मिले", "Bees piece diye, chhe rupaye har piece, chaalis rupaye mile", "नया काम", "New work: 20 pcs, ₹6 each, ₹40 received"],
  missing: ["20 पीस 6 रुपये वाले", "20 piece 6 rupaye wale", "मिले पैसे नहीं बताए", "Money received not said"],
  aaye: ["बीस पीस आए", "Bees piece aaye", "माल या काम?", "Stock or work?"],
  total: ["कुल कितना बाकी है?", "Kul kitna baaki hai?", "हिसाब", "Total due"],
  query: ["इस बैच का कितना बाकी है?", "Is batch ka kitna baaki hai?", "सवाल", "How much is due on this batch?"],
  pay3: ["बैच तीन में पचास रुपये और मिले", "Batch teen mein pachaas rupaye aur mile", "पैसे जोड़ें", "₹50 more received on batch 3"],
  rej: ["दो पीस रिजेक्ट हुए", "Do piece reject hue", "रिजेक्ट", "2 pieces rejected"],
  weekq: ["इस हफ़्ते कितना कमाया?", "Is hafte kitna kamaaya?", "हिसाब", "How much this week?"],
  stockq: ["माल कितना बचा है?", "Maal kitna bacha hai?", "माल", "How much stock is left?"],
  kuchnahi: ["कुछ नहीं", "Kuch nahi", "", "Nothing"], recv40: ["चालीस रुपये मिले", "Chaalis rupaye mile", "", "₹40 received"],
  chheyasaat: ["छह या सात", "Chhe ya saat", "", "Six or seven"], dedh: ["डेढ़ रुपया", "Dedh rupaya", "", "₹1.50"], saat: ["सात रुपये", "Saat rupaye", "", "₹7"],
  haan: ["हाँ, सही है", "Haan, sahi hai", "", "Yes, correct"], corr7: ["छह नहीं, सात रुपये", "Chhe nahi, saat rupaye", "", "Not 6, ₹7"], rehne: ["रहने दो", "Rehne do", "", "Leave it"],
};
export const phText = (id: string, lang: string) => (lang === "en" ? PH[id]![1] : PH[id]![0]);
export const phSub = (id: string, lang: string) => (lang === "en" ? PH[id]![3] : PH[id]![2]);
/** The design's demo sentences for the moment she is in (the ?demo stand-in for speaking). */
function phrases(view: AppView, wf: Wf): string[] {
  const f = view.model.requestedField;
  if (f === "receivedPaise") return ["kuchnahi", "recv40"];
  if (f === "ratePaise") return ["chheyasaat", "dedh", "saat"];
  if (wf === "AWAITING_CONFIRM") return ["haan", "corr7", "rehne"];
  return wf === "IDLE" ? ["create", "missing", "aaye", "weekq", "stockq", "total", "query", "pay3", "rej"] : [];
}

/** A long spoken reply shown the design's way: its first sentence as the heading, the rest as the
 * caption (the whole reply is also spoken). */
export function splitReply(text: string): [string, string] {
  const m = /^(.{6,}?[?।!.])\s+(\S[\s\S]*)$/u.exec(text.trim());
  return m ? [m[1]!, m[2]!] : [text, ""];
}
/** The newest words while she speaks (the caption keeps a fixed height). */
const tail = (text: string) => (text.length > 60 ? `…${text.slice(-60)}` : text);

export interface PanelProps {
  readonly view: AppView;
  readonly actions: AppActions;
  readonly desk: boolean;
  readonly demo: boolean;
  readonly mode: "home" | "overlay" | "hidden" | "dock";
  readonly keypadOpen: boolean;
  /** False while a draft is open that the keypad can't answer (it would land in the wrong field). */
  readonly keypadUsable: boolean;
  /** Captions of a turn she dismissed with "ठीक है" are not shown again. */
  readonly dismissed: boolean;
  readonly openKeypad: (edit?: "pieces" | "rate" | "recv") => void;
  readonly openStockKeypad: () => void;
  readonly go: (screen: string) => void;
  readonly done: () => void;
  readonly close: () => void;
  readonly inject: (text: string) => void;
  readonly home: ReactNode;
  readonly langToggle: ReactNode;
}

const SEGMENTS: Readonly<Record<string, readonly RowKey[]>> = {
  create: ["pieces", "rate", "gross", "recv", "rem"], correct_rate: ["rate", "gross", "rem"], add_payment: ["recv", "rem"], set_rejected: ["rej", "rem"], stock: ["pieces", "rem"],
};

export function VoicePanel(p: PanelProps) {
  const { view, actions, desk } = p;
  const { lang, L } = useL();
  const flow = flowState(view), stock = flow.stock;
  // A saved turn she closed with "ठीक है" shows the home again.
  const wf: Wf = p.dismissed && flow.wf === "SAVED" && !stock ? "IDLE" : flow.wf;
  // The opening intro on an empty start (#78) is a hint, not a turn: the design's home greeting covers it.
  const m = view.model, draft = m.draft, captions = p.dismissed ? [] : view.captions.filter((c) => c.replyId !== "intro"), last = captions.at(-1);
  const batches: readonly Batch[] = view.batches?.status === "READABLE" ? view.batches.batches : [];
  // Read-back: the receipt lights up line by line as it is read (the design's highlight).
  const [hl, setHl] = useState<RowKey | null>(null);
  useEffect(() => {
    if (wf !== "READBACK") { setHl(null); return; }
    const segs = SEGMENTS[stock ? "stock" : draft?.kind ?? "create"] ?? [];
    const ids = segs.map((k, i) => setTimeout(() => setHl(k), i * 1300));
    return () => ids.forEach(clearTimeout);
  }, [wf, stock, draft?.kind, m.draftRevision]);
  // The line she just changed stays marked until the next change.
  const prev = useRef<{ rev: number; v: typeof draft } | null>(null);
  const [changed, setChanged] = useState<RowKey | null>(null);
  useEffect(() => {
    const before = prev.current;
    if (draft && before?.v && before.rev !== m.draftRevision) {
      const a = before.v.values, b = draft.values;
      setChanged(a.pieces !== b.pieces ? "pieces" : a.ratePaise !== b.ratePaise ? "rate" : a.receivedPaise !== b.receivedPaise ? "recv" : a.rejectedCount !== b.rejectedCount ? "rej" : null);
    } else if (!draft) setChanged(null);
    prev.current = { rev: m.draftRevision, v: draft };
  }, [draft, m.draftRevision]);

  const infoBatch = wf === "IDLE" && last && ["query_balance", "explain_gross", "explain_received", "explain_remaining", "rejected_count"].includes(last.replyId)
    ? batches.find((b) => b.id === String(last.values.batchId ?? "")) : undefined;
  // Title, caption and tone. Something that didn't work turns the title red (and shakes it once);
  // the caption then gives only the one-line cause or next step, never the same message again.
  const ERROR_REPLIES = ["voice_unavailable", "not_understood", "save_failed", "conflict", "unreadable_record"];
  const cause = view.lastError ? errorText(view.lastError, lang) : "";
  const [head, cap, tone] = ((): [string, string, Tone] => {
    if (view.interim) return [L("सुन रहे हैं…", "Listening…"), tail(view.interim), null];
    if (wf === "LISTENING") return [L("सुन रहे हैं…", "Listening…"), L("बोलिए, फिर बटन छोड़िए", "Speak, then let go"), null];
    if (wf === "READBACK") return [L("पढ़कर सुना रहे हैं", "Reading it back"), stock ? "" : last?.text ?? "", null];
    if (wf === "AWAITING_CONFIRM") {
      const reduced = stock ? view.stock.status === "confirm" && view.stock.reduced : view.reducedFunction;
      return [L("सही है?", "Is this right?"), reduced ? L("आवाज़ में नहीं सुना सकते — कार्ड पढ़कर “हाँ” दबाएँ", "Can't read aloud — read the card, then press “Yes”")
        : L("“हाँ” बोलें, या जो गलत है वो बताएँ", "Say “haan”, or say what is wrong"), null];
    }
    if (wf === "SAVING") return [L("सेव हो रहा है…", "Saving…"), L("रुकिए, जाँच रहे हैं", "Please wait, checking"), null];
    if (wf === "SAVED") {
      if (stock) return [L("माल में जुड़ गया", "Added to stock"), "", null];
      const v = last?.replyId === "saved" ? last.values : null;
      return [L("सेव हो गया", "Saved"), v?.batchId ? L(`बैच ${v.batchId} · ${R(Number(v.remainingPaise))} बाकी`, `Batch ${v.batchId} · ${R(Number(v.remainingPaise))} due`) : "", null];
    }
    if (wf === "SAVE_FAILED") return [L("सेव नहीं हुआ", "Not saved"), L("ड्राफ्ट नीचे है — पेज रिफ़्रेश न करें, फिर से सेव करें", "Your draft is below — don't refresh, save again"), "err"];
    if (wf === "UNVERIFIED") return [L("पक्का नहीं", "Not sure"), L(`जाँचे बिना दोबारा न करें · पहचान ${m.pendingOperation?.opId ?? ""}`, `Check before trying again · ref ${m.pendingOperation?.opId ?? ""}`), "warn"];
    if (wf === "MICDENIED") return [L("माइक बंद है", "Microphone is off"), cause || L("ब्राउज़र में माइक चालू कीजिए, या कीपैड से लिखिए", "Allow the mic in the browser, or use the keypad"), "err"];
    if (view.notice) return [view.notice.head, view.notice.text, null];
    if (last && ERROR_REPLIES.includes(last.replyId)) { const [h, rest] = splitReply(last.text); return [h, cause || rest, "err"]; }
    if (wf === "DRAFT" && last) { const [h, rest] = splitReply(last.text); return [h, rest || L("बोलकर या कीपैड से बताइए", "Say it, or use the keypad"), null]; }
    if (infoBatch && last) {
      if (last.replyId === "query_balance") return [L(`बैच ${infoBatch.id}: ${R(Number(last.values.remainingPaise))} बाकी`, `Batch ${infoBatch.id}: ${R(Number(last.values.remainingPaise))} due`), L("यह रहा पूरा हिसाब", "Here is how it adds up"), null];
      const g = captions.find((c) => c.replyId === "explain_gross")?.values;
      return [L("हिसाब समझिए", "How it adds up"), g ? L(`${g.pieces} × ${R(Number(g.ratePaise))} = ${R(Number(g.grossPaise))}, उसमें से ${R(infoBatch.receivedPaise)} मिले`, `${g.pieces} × ${R(Number(g.ratePaise))} = ${R(Number(g.grossPaise))}, of which ${R(infoBatch.receivedPaise)} received`) : last.text, null];
    }
    if (last?.replyId === "cancelled") return [L("कुछ सेव नहीं हुआ", "Nothing was saved"), L("ड्राफ्ट छोड़ दिया", "Draft discarded"), null];
    if (last?.replyId === "total_owed") return [L("कुल बाकी", "Total due"), last.text, null];
    if (last) { const [h, rest] = splitReply(last.text); return [h, rest, null]; }
    if (view.lastError) return [L("आवाज़ नहीं पकड़ी गई", "Voice wasn't picked up"), cause, "err"];
    if (view.heardNothing) return [L("कुछ सुनाई नहीं दिया", "Nothing was heard"), L("बटन दबाए रखिए, बोलिए, फिर छोड़िए", "Hold the button, speak, then let go"), "warn"];
    return [greet(new Date(), lang), L("आज कौनसा काम दिया?", "What work did you hand over today?"), null];
  })();
  // Each new thing that didn't work shakes the title once (and buzzes a phone briefly).
  const [shake, setShake] = useState(0);
  const lastProblem = useRef<unknown>(null);
  const problemId = tone ? (view.captions.at(-1) ?? view.lastError ?? `${wf}|${view.heardNothing}`) : null;
  useEffect(() => {
    if (!problemId || problemId === lastProblem.current) { if (!problemId) lastProblem.current = null; return; }
    lastProblem.current = problemId;
    setShake((n) => n + 1);
    if (tone === "err") { try { navigator.vibrate?.([30, 50, 30]); } catch { /* no vibration */ } }
  }, [problemId, tone]);
  const atHome = wf === "IDLE" && !last && !view.notice && !view.heardNothing && !view.interim;
  // Opening the overlay moves focus to its heading, as in the design.
  useEffect(() => { if (p.mode === "overlay") document.getElementById("vh")?.focus({ preventScroll: true }); }, [p.mode]);

  const busy = micBlocked(view);
  const listening = view.listening;
  const ptt = pttProps(actions);
  const drafty = !!draft && (wf === "DRAFT" || wf === "AWAITING_CONFIRM" || wf === "SAVE_FAILED");
  const helpB = <button type="button" className="ibtn b" aria-label={L("मदद और सेटिंग", "Help & settings")} onClick={() => p.go("help")}><Ic n="help" /></button>;
  const top = !desk && (drafty || (stock && wf !== "SAVED"))
    ? <><button type="button" className="ibtn b" aria-label={L("रहने दो — ड्राफ्ट छोड़ें", "Leave it — discard draft")} onClick={() => (stock ? actions.cancelStock() : actions.cancel())}><Ic n="x" /></button><span className="vlbl">{L("नया हिसाब", "New entry")}</span>{helpB}</>
    : desk ? <><span className="vlbl">{L("आवाज़ से लिखें", "Record by voice")}</span>{helpB}</>
    : p.mode === "overlay" ? <><button type="button" className="ibtn b" aria-label={L("वापस", "Back")} disabled={busy} onClick={p.close}><Ic n="back" /></button><span className="vlbl">{L("आवाज़", "Voice")}</span>{helpB}</>
    : <div className="topbar" style={{ width: "100%" }}><span className="bn"><span className="mark" aria-hidden="true" />{L("काम का हिसाब", "KaamKaHisab")}</span>{p.langToggle}{helpB}</div>;


  // The card under the sphere.
  const savedVals = wf === "SAVED" && !stock && last?.replyId === "saved" ? last.values : null;
  const dayOf = (b: Batch) => dl(dayKey(b.createdAt), lang);
  let card: ReactNode = null;
  if (stock && view.stock.status !== "idle") {
    // "You will have": counted exactly as the Stock screen will count it once saved.
    const pending = { id: "pending", opId: view.stock.opId, pieces: view.stock.pieces, source: view.stock.source, createdAt: new Date().toISOString() };
    const after = stockStats(batches, wf === "SAVED" ? view.stockRecords : [...view.stockRecords, pending]).left;
    card = <StockCard pieces={view.stock.pieces} after={Math.max(after, 0)} cls={wf === "SAVED" ? "saved" : "draft"}
      chip={wf === "SAVED" ? "saved" : wf === "SAVE_FAILED" ? "failed" : "draft"} said={view.stock.source === "voice" ? view.lastFinal : null} hl={hl} />;
  } else if (draft && (["READBACK", "AWAITING_CONFIRM", "SAVING", "SAVE_FAILED", "UNVERIFIED"].includes(wf) || (wf === "DRAFT" && !p.keypadOpen))) {
    const baseId = draft.target?.kind === "selected" ? draft.target.batchId : null;
    const chip: ChipStatus = wf === "SAVE_FAILED" ? "failed" : wf === "UNVERIFIED" ? "unver" : "draft";
    card = <Receipt v={draft.values} cls="draft" chip={chip} hl={hl} changed={changed} said={draft.values.source === "voice" ? view.lastFinal : null}
      typed={draft.values.source === "typed"} delta={draft.kind === "add_payment" ? draft.paymentDeltaPaise : null}
      title={baseId ? L(`बैच ${baseId} · बदलाव`, `Batch ${baseId} · change`) : L("नया काम", "New work")}
      onEdit={wf === "AWAITING_CONFIRM" && draft.kind === "create" ? p.openKeypad : null} />;
  } else if (savedVals) {
    card = <Receipt v={{ pieces: Number(savedVals.pieces), ratePaise: Number(savedVals.ratePaise), receivedPaise: Number(savedVals.receivedPaise), rejectedCount: Number(savedVals.rejectedCount) }}
      cls="saved" chip="saved" title={L(`बैच ${savedVals.batchId}`, `Batch ${savedVals.batchId}`)} />;
  } else if (infoBatch) {
    card = <Receipt v={infoBatch} cls="saved" chip="saved" title={L(`बैच ${infoBatch.id}`, `Batch ${infoBatch.id}`)} date={dayOf(infoBatch)}
      typed={infoBatch.source === "typed"} sample={view.sampleIds.includes(infoBatch.id)} />;
  } else if (atHome) card = desk ? <><p className="orbhint">{L("गोला या माइक दबाए रखकर बोलिए, फिर छोड़िए", "Hold the sphere or the mic, speak, then let go")}</p>
    <div className="card pad" style={{ marginTop: 18, textAlign: "left" }}><div className="k-lbl">{L("ऐसे बोलें", "Try saying")}</div><div style={{ marginTop: 4, fontSize: 16 }}>“{phText("create", lang)}”</div></div></> : p.home;

  // Buttons under the card.
  const confirmReady = stock ? view.stock.status === "confirm" : m.confirmationRevision === m.draftRevision;
  let x: ReactNode = null;
  const incoming = wf === "DRAFT" && last?.replyId === "incoming_or_handed_over";
  if (wf === "AWAITING_CONFIRM") x = <>
    {!stock && draft?.kind === "create" ? <p className="orbhint" style={{ marginTop: 10 }}>{L("कोई लाइन गलत है? उसे छूकर बदलें, या “बदलना है” दबाकर बोलें।", "A line is wrong? Tap it to fix, or press “Change” and say it.")}</p> : null}
    <div className="cta stick">
      <button type="button" className="btn pri" disabled={!confirmReady} onClick={() => (stock ? actions.confirmStock() : actions.confirm())}>{L("हाँ, सही है", "Yes, correct")}</button>
      {stock ? <button type="button" className="btn sec" onClick={() => { actions.cancelStock(); p.openStockKeypad(); }}>{L("बदलना है", "Change")}</button>
        : <button type="button" className="btn sec ptt" disabled={busy && !listening} {...pttProps(actions)} aria-label={L("बदलना है — दबाए रखकर बोलें", "Change — hold and say it")}>{listening ? L("बोलिए…", "Speak…") : L("बदलना है", "Change")}</button>}
    </div>
    <div style={{ textAlign: "center" }}><button type="button" className="btn q" onClick={() => (stock ? actions.cancelStock() : actions.cancel())}>{L("रहने दो", "Leave it")}</button></div></>;
  else if (m.requestedField === "batch" && wf === "DRAFT" || (wf === "IDLE" && m.requestedField === "batch")) x = <div className="chips">{batches.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3).map((b) =>
    <button type="button" key={b.id} className="chip-b" onClick={() => actions.selectBatch(b.id)}>{L(`बैच ${b.id} · ${b.pieces} पीस`, `Batch ${b.id} · ${b.pieces} pcs`)}</button>)}</div>;
  else if (incoming) x = <div className="chips">
    <button type="button" className="chip-b" onClick={() => actions.answerHandedOver()}>{L("मैंने काम दिया", "I handed over work")}</button>
    <button type="button" className="chip-b" onClick={() => { const n = draft?.values.pieces; if (typeof n === "number") actions.startStock(n, "voice"); }}>{L("मेरे पास माल आया", "Stock came to me")}</button></div>;
  else if (wf === "SAVE_FAILED") x = <div className="cta stick"><button type="button" className="btn pri" onClick={() => (stock ? actions.retryStock() : actions.retry())}>{L("फिर से सेव करें", "Save again")}</button><button type="button" className="btn sec" onClick={() => (stock ? actions.cancelStock() : actions.cancel())}>{L("रहने दो", "Leave it")}</button></div>;
  else if (wf === "UNVERIFIED") x = <div className="cta stick"><button type="button" className="btn pri" onClick={() => actions.retry()}>{L("जाँचें", "Check")}</button></div>;
  else if (wf === "SAVED") x = <div className="cta stick"><button type="button" className="btn pri" onClick={p.done}>{L("ठीक है", "Done")}</button><button type="button" className="btn sec ptt" disabled={busy && !listening} {...pttProps(actions, p.done)} aria-label={L("नया काम — दबाए रखकर बोलें", "New work — hold and say it")}>{L("नया काम", "New work")}</button></div>;
  else if (wf === "MICDENIED") x = <div className="cta"><button type="button" className="btn pri" onClick={() => p.openKeypad()}>{L("कीपैड खोलें", "Open keypad")}</button></div>;
  else if (wf === "DRAFT" && m.requestedField && !p.keypadOpen && p.keypadUsable) x = <div className="cta"><button type="button" className="btn sec" onClick={() => p.openKeypad()}><Ic n="key" s={20} /> {L("कीपैड से बताएँ", "Answer with keypad")}</button></div>;
  else if (wf === "IDLE" && !atHome && !view.heardNothing) x = <div className="cta"><button type="button" className="btn pri" onClick={p.done}>{L("ठीक है", "Done")}</button></div>;
  // ?demo only: the design's sentence picker stands in for speaking (each goes through the real parser).
  const sims = p.demo && !listening && !busy && !p.keypadOpen && !stock ? phrases(view, wf) : [];
  const simBlock = sims.length ? <details className="sim" open={!atHome}><summary className="lab">{L("सिम्युलेशन — बोलने की जगह एक वाक्य चुनें", "Simulation — pick a sentence instead of speaking")}</summary>
    <div className="row">{sims.map((id) => <button type="button" key={id} className="ph" onClick={() => p.inject(phText(id, lang))}>“{phText(id, lang)}”{phSub(id, lang) ? <small>{phSub(id, lang)}</small> : null}</button>)}</div></details> : null;

  const orbMode: OrbMode = listening ? "listen" : busy ? "speak" : "idle";
  return <section className="vp" id="vp" aria-label={L("आवाज़", "Voice")}>
    <div className="vtop">{top}</div>
    {/* The sphere never moves between states: the date keeps its space (hidden when not shown), the heading
        and caption keep a fixed height (app.css), and notices sit below the sphere. */}
    <div className="vhead"><div className="datel" style={{ visibility: wf === "IDLE" && atHome ? "visible" : "hidden" }}>{desk ? "" : dateLine(new Date(), lang)}</div>
      <div className="vtext"><h1 id="vh" tabIndex={-1} key={shake} className={tone ? `${tone}${shake ? " shake" : ""}` : undefined}>{head}</h1>
        <p id="vs" aria-live="polite">{cap}{view.interim ? <span className="tmp">{L("अस्थायी", "interim")}</span> : null}</p></div></div>
    <div className="stage">
      <button type="button" className={`orb ptt${card && !atHome ? " mini" : ""}${wf === "SAVING" ? " off" : ""}`} disabled={busy && !listening} {...ptt}
        aria-label={listening ? L("बोलिए, फिर छोड़िए", "Speak, then let go") : L("दबाए रखें और बोलें", "Hold to speak")}><OrbCanvas mode={orbMode} /></button>
      <div id="vcard">{card}</div>
    </div>
    <div id="vx">{x}{simBlock}</div>
    {desk ? <div className="vbar"><div className="dctl">
      <button type="button" className={`btn pri ptt${listening ? " live" : ""}`} disabled={busy && !listening} style={{ flex: 1 }} {...ptt}>
        <Ic n={listening ? "stop" : "mic"} s={22} />{busy && !listening ? (wf === "SAVING" ? L("सेव हो रहा है…", "Saving…") : L("सुना रहे हैं…", "Reading out…")) : listening ? L("बोलिए — छोड़ें तो रुकेगा", "Speak — let go to stop") : L("दबाए रखें और बोलें", "Hold and speak")}</button>
      <button type="button" className="ibtn b" disabled={busy || wf === "SAVED" || !p.keypadUsable} aria-label={L("कीपैड से लिखें", "Type with keypad")} title={L("कीपैड", "Keypad")} onClick={() => p.openKeypad()}><Ic n="key" /></button>
    </div></div> : null}
  </section>;
}

/** The phone tab bar with the raised mic in the middle (the design's Montra-style dock). */
export function TabBar({ view, actions, screen, overlay, go }: { readonly view: AppView; readonly actions: AppActions; readonly screen: string; readonly overlay: boolean; readonly go: (s: string) => void }) {
  const { L } = useL();
  const listening = view.listening, busy = micBlocked(view) && !listening, { wf } = flowState(view);
  const on = (v: string) => (screen === v || (v === "work" && screen === "detail")) && !overlay;
  const tab = (v: string, i: string, l: string) => <button type="button" className="tab" aria-current={on(v) ? "page" : undefined} onClick={() => go(v)}><span className="c"><Ic n={i} /></span>{l}</button>;
  return <nav className="mbar" aria-label={L("मुख्य बटन", "Main buttons")}><div className="tabs">
    {tab("today", "home", L("आज", "Today"))}{tab("money", "chart", L("हिसाब", "Money"))}
    <button type="button" className={`fab ptt${listening ? " live" : ""}`} disabled={busy} {...pttProps(actions)}
      aria-label={busy ? L("सुना रहे हैं, रुकिए", "Reading out, please wait") : listening ? L("बोलिए, फिर छोड़िए", "Speak, then let go") : L("दबाए रखें और बोलें", "Hold to speak")}>
      <span className="c"><Ic n={listening ? "stop" : "mic"} s={26} /></span>{busy ? (wf === "SAVING" ? L("सेव…", "Saving…") : L("सुना रहे", "Reading")) : listening ? L("छोड़ें", "Let go") : L("दबाकर बोलें", "Hold")}</button>
    {tab("work", "list", L("काम", "Work"))}{tab("stock", "box", L("माल", "Stock"))}
  </div></nav>;
}
