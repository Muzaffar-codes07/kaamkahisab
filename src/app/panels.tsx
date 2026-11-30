import { useState } from "react";
import type { Batch, DraftFields, SaveSimulation, WorkflowDraft } from "../contract";
import { calculate } from "../money";
import type { AppActions, AppView, Caption } from "./runtime";
import { formatPaise, initialKeypad, parseKeypad, type KeypadValues } from "./keypad";
import { batchDisplayOrder } from "../workflow";

const busy = (view: AppView) => view.model.state === "SAVING" || view.model.state === "UNVERIFIED";
const TYPE_INSTEAD = "या नीचे टाइप करके भरिए।";

/**
 * What she reads when voice fails: plain Hindi with what to do next. The technical message
 * (from the browser or adapter) stays in the view for tests and is shown folded for support.
 */
export function errorText(raw: string): string {
  if (/not-allowed|service-not-allowed/.test(raw)) return `माइक की इजाज़त नहीं मिली। ब्राउज़र की सेटिंग में इस साइट के लिए माइक चालू कीजिए, ${TYPE_INSTEAD}`;
  if (/network/i.test(raw)) return `आवाज़ पहचानने के लिए इंटरनेट चाहिए। नेटवर्क देखकर फिर बोलिए, ${TYPE_INSTEAD}`;
  if (/audio-capture/.test(raw)) return `माइक नहीं मिला। माइक देखकर फिर बोलिए, ${TYPE_INSTEAD}`;
  if (/no-speech/.test(raw)) return "कुछ सुनाई नहीं दिया। बटन दबाकर फिर से बोलिए।";
  if (/aborted/.test(raw)) return "सुनना बीच में रुक गया। बटन दबाकर फिर से बोलिए।";
  if (/language-not-supported|Speech recognition unavailable/.test(raw)) return `इस ब्राउज़र में बोलकर लिखना नहीं चलता। Chrome में खोलिए, ${TYPE_INSTEAD}`;
  if (/hi-IN voice|Speech synthesis unavailable|Voice list/.test(raw)) return "इस फ़ोन में हिंदी आवाज़ नहीं मिली, इसलिए जवाब लिखकर दिखाए जा रहे हैं।";
  if (/^Synthesis:|Speech construction/.test(raw)) return "जवाब बोलकर नहीं सुनाया जा सका। ऊपर लिखा जवाब पढ़िए।";
  return "कुछ गड़बड़ हुई। फिर से कोशिश कीजिए।";
}

export function Readiness({ view }: { readonly view: AppView }) {
  const labels = { parser: "बात समझना", "speech-text": "पढ़कर सुनाना", money: "हिसाब जोड़ना", store: "हिसाब सहेजना" };
  return <>
    {view.notReady.length ? <aside className="notice not-ready" role="status">
      <strong>कुछ हिस्से अभी तैयार नहीं हैं</strong>
      <p>{view.notReady.map(lane => labels[lane]).join(", ")}। सेव हुआ या नहीं, ऊपर देखिए; यह सूचना सेव की रसीद नहीं है।</p>
    </aside> : null}
    {!view.capabilities.recognition ? <aside className="notice">यहाँ बोलकर लिखना नहीं चलता। नीचे टाइप करके भरिए।</aside> : null}
    {view.reducedFunction && view.model.state === "AWAITING_CONFIRM" ? <aside className="notice reduced" role="status">
      <strong>पढ़कर पक्का कीजिए</strong><p>हिसाब बोलकर नहीं सुनाया जा सका। ऊपर हर संख्या पढ़िए, फिर “हाँ, सही है” दबाइए या सही संख्या बताइए।</p>
    </aside> : null}
    {view.lastError ? <div className="error" role="status">
      <p>{errorText(view.lastError)}</p>
      <details><summary>तकनीकी जानकारी</summary><code lang="en">{view.lastError}</code></details>
    </div> : null}
  </>;
}

export function FigureSummary({ view }: { readonly view: AppView }) {
  const caption = [...view.captions].reverse().find(c => ["readback", "saved", "query_balance"].includes(c.replyId));
  if (!caption) return null;
  const v = caption.values;
  const label = caption.developerFallback ? "डेवलपर झलक — पढ़कर सुनाया नहीं गया"
    : caption.replyId === "saved" ? "सेव हो गया, जाँचा हुआ" : caption.replyId === "query_balance" ? "सेव किए बैच का हिसाब" : "अभी सेव नहीं हुआ";
  return <section className="figure-card" aria-label="बैच का हिसाब">
    <span className="badge">{label}</span>
    {v.batchId ? <p>बैच {v.batchId}</p> : null}
    <dl className="figures">
      <div><dt>पीस</dt><dd>{v.pieces ?? "—"}</dd></div>
      <div><dt>हर पीस का रेट</dt><dd>{formatPaise(v.ratePaise)}</dd></div>
      <div><dt>मिले</dt><dd>{formatPaise(v.receivedPaise)}</dd></div>
      <div className="remaining"><dt>बाकी</dt><dd>{formatPaise(v.remainingPaise)}</dd></div>
    </dl>
  </section>;
}

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("hi-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(date) : "तारीख नहीं मिली";
}
/** What is still owed on one saved batch; null when its figures don't calculate (never guessed). */
export function remainingOf(batch: Batch): number | null {
  const result = calculate(batch);
  return result.status === "VALID" ? result.totals.remainingPaise : null;
}
/** Total still owed across the readable batches. Unreadable records are never counted. */
export function totalOwed(batches: readonly Batch[]): { readonly paise: number; readonly counted: number } | null {
  let paise = 0, counted = 0;
  for (const batch of batches) {
    const remaining = remainingOf(batch);
    if (remaining === null) continue;
    paise += remaining; counted += 1;
  }
  return counted > 0 && Number.isSafeInteger(paise) ? { paise, counted } : null;
}
/** What is owed per contractor, largest first, batches without a name last. Empty when no batch is named. */
export function owedByContractor(batches: readonly Batch[], names: Readonly<Record<string, string>>): { readonly name: string | null; readonly paise: number }[] {
  const owed = new Map<string | null, number>();
  for (const batch of batches) {
    const remaining = remainingOf(batch);
    if (remaining === null) continue;
    const name = names[batch.id] ?? null;
    owed.set(name, (owed.get(name) ?? 0) + remaining);
  }
  if (![...owed.keys()].some(name => name !== null)) return [];
  return [...owed].map(([name, paise]) => ({ name, paise }))
    .filter(group => Number.isSafeInteger(group.paise))
    .sort((a, b) => (a.name === null ? 1 : 0) - (b.name === null ? 1 : 0) || b.paise - a.paise);
}
export function BatchList({ view, actions }: { readonly view: AppView; readonly actions: Pick<AppActions, "selectBatch"> }) {
  const list = view.batches, names = view.contractors;
  const total = list?.status === "READABLE" ? totalOwed(list.batches) : null;
  const byContractor = list?.status === "READABLE" ? owedByContractor(list.batches, names) : [];
  // Newest first: the batch she is most likely asking about is at the top.
  const batches = list?.status === "READABLE" ? [...list.batches].sort(batchDisplayOrder) : [];
  return <section className="batch-list" aria-labelledby="batches-heading">
    <h2 id="batches-heading">आपके बैच</h2>
    {total && list?.status === "READABLE" ? <div className="total-owed" aria-label="कुल बाकी">
      <span>कुल बाकी</span><strong>{formatPaise(total.paise)}</strong>
      <small>{total.counted} बैच का जोड़{view.sampleIds.length ? " · नमूना हिसाब" : ""}{list.unreadable.length ? " · जो रिकॉर्ड पढ़े नहीं जा सके, वे इसमें नहीं हैं" : ""}</small>
      {byContractor.length ? <ul className="owed-by" aria-label="किस ठेकेदार पर कितना बाकी">
        {byContractor.map(group => <li key={group.name ?? ""}><span>{group.name ?? "बिना नाम"}</span><span>{formatPaise(group.paise)}</span></li>)}
      </ul> : null}
    </div> : null}
    <p>{view.model.selectedBatchId ? `चुना हुआ: बैच ${view.model.selectedBatchId}` : "कोई बैच नहीं चुना। पूछने या बदलने के लिए नीचे से बैच चुनिए।"}</p>
    {list === null ? <p>हिसाब खुल रहा है…</p> : list.status === "UNREADABLE" ? <p role="status">हिसाब पढ़ा नहीं जा सका। इस सूची से कोई बाकी रकम नहीं दिखा सकते।</p>
      : <>
        {!list.batches.length && !list.unreadable.length ? <p>इस फ़ोन के ब्राउज़र में अभी कोई बैच सेव नहीं है।</p> : null}
        <ul>{batches.map(batch => { const remaining = remainingOf(batch); return <li key={batch.id}>
          <button type="button" disabled={busy(view)} aria-pressed={view.model.selectedBatchId === batch.id} onClick={() => actions.selectBatch(batch.id)}>
            <span className="batch-head"><strong>बैच {batch.id}{names[batch.id] ? ` · ${names[batch.id]}` : ""}{view.sampleIds.includes(batch.id) ? <span className="sample-badge"> नमूना</span> : null}</strong><span className="due">{remaining === null ? "—" : `${formatPaise(remaining)} बाकी`}</span></span>
            <span>{batch.pieces} पीस · {formatPaise(batch.ratePaise)} हर पीस</span>
            <small>{dateLabel(batch.createdAt)}</small>
          </button>
        </li>; })}
        {list.unreadable.map(record => <li className="unreadable" key={record.key}>
          <strong>{record.batchId ? `बैच ${record.batchId}` : "रिकॉर्ड"} — पढ़ा नहीं जा सका</strong>
          <span>रिकॉर्ड मिटाया नहीं गया, और इसकी कोई बाकी रकम नहीं गिनी गई। कोई दूसरा बैच चुनिए।</span>
        </li>)}</ul>
      </>}
  </section>;
}

export function BatchActions({ view, actions }: { readonly view: AppView; readonly actions: Pick<AppActions, "queryBalance" | "explain" | "retry" | "queryTotal"> }) {
  const waiting = busy(view), retryable = view.model.state === "UNVERIFIED" || view.model.state === "SAVE_FAILED" || view.model.suspended;
  return <div className="batch-actions">
    <button type="button" disabled={waiting || view.speaking} onClick={() => actions.queryBalance()}>कितना बाकी है?</button>
    <button type="button" disabled={waiting || view.speaking} onClick={() => actions.explain()}>हिसाब समझाओ</button>
    {retryable ? <button type="button" onClick={() => actions.retry()}>{view.model.state === "UNVERIFIED" ? "सेव हुआ या नहीं, जाँचिए" : "दोबारा खोलकर सुनाइए"}</button> : null}
    <button type="button" disabled={waiting || view.speaking} onClick={() => actions.queryTotal()}>सब मिलाकर कितना बाकी?</button>
  </div>;
}

/** A testing aid shown only with ?demo, so it stays in English and says so. */
export function Simulations({ view, actions }: { readonly view: AppView; readonly actions: Pick<AppActions, "setSimulation"> }) {
  const options: readonly [SaveSimulation, string][] = [
    ["none", "Off"], ["fail_before_write", "Simulation: save fails before writing"], ["ack_lost_after_write", "Simulation: acknowledgement lost after writing"],
  ];
  return <details className="simulations" lang="en"><summary>Demo simulations</summary>
    <fieldset disabled={view.model.pendingOperation !== null}>
      <legend>Simulation — synthetic testing only</legend>
      <p>These switches demonstrate save outcomes. They never change the figures or record a real payment.</p>
      {options.map(([value, label]) => <label key={value}><input type="radio" name="save-simulation" value={value} checked={view.simulation === value} onChange={() => actions.setSimulation(value)} />{label}</label>)}
    </fieldset>
  </details>;
}

function explanationText(c: Caption): string | null {
  const v = c.values;
  switch (c.replyId) {
    case "explain_gross": return `${v.pieces} × ${formatPaise(v.ratePaise)} = ${formatPaise(v.grossPaise)}`;
    case "explain_received": return `मिले: ${formatPaise(v.receivedPaise)}`;
    case "explain_remaining": return `बाकी: ${formatPaise(v.remainingPaise)}`;
    case "rejected_count": return `रिजेक्ट: ${v.rejectedCount} पीस (पैसे नहीं कटे)`;
    default: return null;
  }
}
export function Explanation({ view }: { readonly view: AppView }) {
  const rows = view.captions.map(explanationText).filter((row): row is string => row !== null);
  return <section className="explanation" aria-labelledby="explanation-heading">
    <h2 id="explanation-heading">हिसाब समझाओ</h2>
    <p>सेव किए बैच का हिसाब। जो बदलाव अभी पक्के नहीं हुए, वे इसमें नहीं हैं।</p>
    {rows.length ? <ol>{rows.map((row, i) => <li key={i}>{row}</li>)}</ol> : <p>कोई बैच चुनिए, फिर “हिसाब समझाओ” दबाइए।</p>}
  </section>;
}

interface KeypadFormProps {
  readonly values: KeypadValues;
  readonly kind: WorkflowDraft["kind"];
  readonly disabled: boolean;
  readonly error: string | null;
  readonly onChange: (field: keyof KeypadValues, value: string) => void;
  readonly onSubmit: () => void;
}
/** Pure form for Node render tests; its wrapper only owns unsubmitted text. */
export function KeypadForm({ values, kind, disabled, error, onChange, onSubmit }: KeypadFormProps) {
  const show = (field: keyof KeypadValues) => kind === "create" || (kind === "correct_rate" && field === "rate") || (kind === "add_payment" && field === "received") || (kind === "set_rejected" && field === "rejected");
  const labels: Record<keyof KeypadValues, string> = { pieces: "कितने पीस", rate: "हर पीस का रेट (₹)", received: kind === "add_payment" ? "और कितने मिले (₹)" : "कितने पैसे मिले (₹)", rejected: "रिजेक्ट पीस (नए बैच में ज़रूरी नहीं)" };
  return <form className="keypad-form" onSubmit={event => { event.preventDefault(); if (!disabled) onSubmit(); }}>
    <p>टाइप किया हिसाब भी पढ़कर सुनाया जाएगा, और आपके “हाँ” कहने पर ही सेव होगा।</p>
    <fieldset disabled={disabled}>
      <legend>{kind === "create" ? "बैच का हिसाब भरिए" : "यह बदलाव ठीक कीजिए"}</legend>
      {(Object.keys(labels) as (keyof KeypadValues)[]).filter(show).map(field => <label htmlFor={`keypad-${field}`} key={field}>
        {labels[field]}<input id={`keypad-${field}`} name={field} inputMode={field === "rate" || field === "received" ? "decimal" : "numeric"} type="text" autoComplete="off"
          value={values[field]} onChange={event => onChange(field, event.target.value)} aria-invalid={Boolean(error)} aria-describedby={error ? "keypad-error" : undefined} />
      </label>)}
      {error ? <p id="keypad-error" role="alert">{error}</p> : null}
      <button type="submit">पढ़कर सुनाइए</button>
    </fieldset>
  </form>;
}
function KeypadEditor({ view, submit }: { readonly view: AppView; readonly submit: (fields: DraftFields) => void }) {
  const [values, setValues] = useState<KeypadValues>(() => initialKeypad(view.model.draft));
  const [error, setError] = useState<string | null>(null);
  const kind = view.model.draft?.kind ?? "create";
  return <KeypadForm values={values} kind={kind} disabled={busy(view) || view.model.suspended} error={error}
    onChange={(field, value) => { setValues(current => ({ ...current, [field]: value })); setError(null); }}
    onSubmit={() => {
      const result = parseKeypad(values, kind);
      if (!result.ok) { setError(result.error); return; }
      setError(null); submit(result.fields);
    }} />;
}
export function Keypad({ view, actions }: { readonly view: AppView; readonly actions: Pick<AppActions, "typedFields"> }) {
  return <details className="keypad"><summary>टाइप करके भरिए</summary>
    <KeypadEditor key={`${view.model.draftRevision}-${view.model.draft?.kind ?? "new"}`} view={view} submit={actions.typedFields} />
  </details>;
}
