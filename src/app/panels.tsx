import { useState } from "react";
import type { Batch, DraftFields, SaveSimulation, WorkflowDraft } from "../contract";
import { calculate } from "../money";
import type { AppActions, AppView, Caption } from "./runtime";
import { formatPaise, initialKeypad, parseKeypad, type KeypadValues } from "./keypad";

const busy = (view: AppView) => view.model.state === "SAVING" || view.model.state === "UNVERIFIED";

export function Readiness({ view }: { readonly view: AppView }) {
  const labels = { parser: "Understanding speech", "speech-text": "Read-back text", money: "Calculations", store: "Record storage" };
  return <>
    {view.notReady.length ? <aside className="notice not-ready" role="status">
      <strong>Some features are not ready yet</strong>
      <p>{view.notReady.map(lane => labels[lane]).join(", ")}. Check the save status above; this notice is not a save receipt.</p>
    </aside> : null}
    {!view.capabilities.recognition ? <aside className="notice">Voice input is unavailable here. Use the typed keypad below.</aside> : null}
    {view.reducedFunction && view.model.state === "AWAITING_CONFIRM" ? <aside className="notice reduced" role="status">
      <strong>Caption confirmation</strong><p>The read-back could not be spoken. Read every figure above, then explicitly confirm or correct it.</p>
    </aside> : null}
    {view.lastError ? <p className="error" role="status">{view.lastError}</p> : null}
  </>;
}

export function FigureSummary({ view }: { readonly view: AppView }) {
  const caption = [...view.captions].reverse().find(c => ["readback", "saved", "query_balance"].includes(c.replyId));
  if (!caption) return null;
  const v = caption.values;
  const label = caption.developerFallback ? "Developer preview — not a completed read-back"
    : caption.replyId === "saved" ? "Verified saved batch" : caption.replyId === "query_balance" ? "Saved batch details" : "Draft — not saved";
  return <section className="figure-card" aria-label="Batch figures">
    <span className="badge">{label}</span>
    {v.batchId ? <p>Batch {v.batchId}</p> : null}
    <dl className="figures">
      <div><dt>Pieces handed over</dt><dd>{v.pieces ?? "—"}</dd></div>
      <div><dt>Rate per piece</dt><dd>{formatPaise(v.ratePaise)}</dd></div>
      <div><dt>Reported received</dt><dd>{formatPaise(v.receivedPaise)}</dd></div>
      <div className="remaining"><dt>Remaining</dt><dd>{formatPaise(v.remainingPaise)}</dd></div>
    </dl>
  </section>;
}

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(date) : "Date unavailable";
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
export function BatchList({ view, actions }: { readonly view: AppView; readonly actions: Pick<AppActions, "selectBatch"> }) {
  const list = view.batches;
  const total = list?.status === "READABLE" ? totalOwed(list.batches) : null;
  // Newest first: the batch she is most likely asking about is at the top.
  const batches = list?.status === "READABLE" ? [...list.batches].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)) : [];
  return <section className="batch-list" aria-labelledby="batches-heading">
    <h2 id="batches-heading">Your batches</h2>
    {total && list?.status === "READABLE" ? <div className="total-owed" aria-label="Total still owed">
      <span>कुल बाकी</span><strong>{formatPaise(total.paise)}</strong>
      <small>{total.counted} बैच का जोड़{list.unreadable.length ? " · जो रिकॉर्ड पढ़े नहीं जा सके, वे इसमें नहीं हैं" : ""}</small>
    </div> : null}
    <p>{view.model.selectedBatchId ? `Selected: batch ${view.model.selectedBatchId}` : "No batch selected. Choose one explicitly for a query or update."}</p>
    {list === null ? <p>Loading records…</p> : list.status === "UNREADABLE" ? <p role="status">Records could not be read. No balance can be shown from this list.</p>
      : <>
        {!list.batches.length && !list.unreadable.length ? <p>No saved batches in this browser yet.</p> : null}
        <ul>{batches.map(batch => { const remaining = remainingOf(batch); return <li key={batch.id}>
          <button type="button" disabled={busy(view)} aria-pressed={view.model.selectedBatchId === batch.id} onClick={() => actions.selectBatch(batch.id)}>
            <span className="batch-head"><strong>Batch {batch.id}</strong><span className="due">{remaining === null ? "—" : `${formatPaise(remaining)} बाकी`}</span></span>
            <span>{batch.pieces} pieces · {formatPaise(batch.ratePaise)} per piece</span>
            <small>{dateLabel(batch.createdAt)} IST</small>
          </button>
        </li>; })}
        {list.unreadable.map(record => <li className="unreadable" key={record.key}>
          <strong>{record.batchId ? `Batch ${record.batchId}` : "Record"} — unreadable</strong>
          <span>Kept in storage. Select a readable batch; no balance is claimed for this record.</span>
        </li>)}</ul>
      </>}
  </section>;
}

export function BatchActions({ view, actions }: { readonly view: AppView; readonly actions: Pick<AppActions, "queryBalance" | "explain" | "retry"> }) {
  const waiting = busy(view), retryable = view.model.state === "UNVERIFIED" || view.model.state === "SAVE_FAILED" || view.model.suspended;
  return <div className="batch-actions">
    <button type="button" disabled={waiting || view.speaking} onClick={() => actions.queryBalance()}>Remaining balance</button>
    <button type="button" disabled={waiting || view.speaking} onClick={() => actions.explain()}>Hisaab samjhao</button>
    {retryable ? <button type="button" onClick={() => actions.retry()}>{view.model.state === "UNVERIFIED" ? "Check pending save" : "Reload and read back again"}</button> : null}
  </div>;
}

export function Simulations({ view, actions }: { readonly view: AppView; readonly actions: Pick<AppActions, "setSimulation"> }) {
  const options: readonly [SaveSimulation, string][] = [
    ["none", "Off"], ["fail_before_write", "Simulation: save fails before writing"], ["ack_lost_after_write", "Simulation: acknowledgement lost after writing"],
  ];
  return <details className="simulations"><summary>Demo simulations</summary>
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
    case "explain_received": return `Reported received: ${formatPaise(v.receivedPaise)}`;
    case "explain_remaining": return `Remaining: ${formatPaise(v.remainingPaise)}`;
    case "rejected_count": return `Rejected pieces: ${v.rejectedCount} (no money deducted)`;
    default: return null;
  }
}
export function Explanation({ view }: { readonly view: AppView }) {
  const rows = view.captions.map(explanationText).filter((row): row is string => row !== null);
  return <section className="explanation" aria-labelledby="explanation-heading">
    <h2 id="explanation-heading">Hisaab samjhao</h2>
    <p>Explanation of a saved batch. Unconfirmed changes are excluded.</p>
    {rows.length ? <ol>{rows.map((row, i) => <li key={i}>{row}</li>)}</ol> : <p>Choose a saved batch, then press “Hisaab samjhao”.</p>}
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
  const labels: Record<keyof KeypadValues, string> = { pieces: "Pieces handed over", rate: "Rate per piece (₹)", received: kind === "add_payment" ? "Additional payment (₹)" : "Reported received (₹)", rejected: "Rejected pieces (optional for a new batch)" };
  return <form className="keypad-form" onSubmit={event => { event.preventDefault(); if (!disabled) onSubmit(); }}>
    <p>Typed input is marked as typed. It always needs a read-back and your explicit confirmation.</p>
    <fieldset disabled={disabled}>
      <legend>{kind === "create" ? "Enter batch figures" : "Correct this amendment"}</legend>
      {(Object.keys(labels) as (keyof KeypadValues)[]).filter(show).map(field => <label htmlFor={`keypad-${field}`} key={field}>
        {labels[field]}<input id={`keypad-${field}`} name={field} inputMode={field === "rate" || field === "received" ? "decimal" : "numeric"} type="text" autoComplete="off"
          value={values[field]} onChange={event => onChange(field, event.target.value)} aria-invalid={Boolean(error)} aria-describedby={error ? "keypad-error" : undefined} />
      </label>)}
      {error ? <p id="keypad-error" role="alert">{error}</p> : null}
      <button type="submit">Read back typed figures</button>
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
  return <details className="keypad"><summary>Use the typed keypad</summary>
    <KeypadEditor key={`${view.model.draftRevision}-${view.model.draft?.kind ?? "new"}`} view={view} submit={actions.typedFields} />
  </details>;
}
