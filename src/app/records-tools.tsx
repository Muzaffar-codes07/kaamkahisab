// Lane A record tools: share one batch's statement (WhatsApp or any app) and back up / restore
// every saved batch as a file. Nothing here changes a figure; restore re-verifies every record.
import { useState } from "react";
import type { Batch } from "../contract";
import type { RestoreSummary } from "../store/backup";
import { MAX_CONTRACTOR_NAME } from "../store/contractors";
import { formatPaise } from "./keypad";
import { remainingOf } from "./panels";
import type { AppActions, AppView } from "./runtime";

function hindiDate(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("hi-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(date) : "";
}

/** The written statement she can send to the contractor or keep as proof. Figures only from the saved record. */
export function batchStatement(batch: Batch, contractor?: string, sample = false): string {
  const remaining = remainingOf(batch);
  const gross = remaining === null ? null : batch.pieces * batch.ratePaise;
  const lines = [
    `KaamKaHisab · ${sample ? "नमूना · " : ""}बैच ${batch.id}${hindiDate(batch.createdAt) ? ` · ${hindiDate(batch.createdAt)}` : ""}`,
    ...(contractor ? [`ठेकेदार: ${contractor}`] : []),
    `${batch.pieces} पीस × ${formatPaise(batch.ratePaise)} = ${gross === null ? "—" : formatPaise(gross)}`,
    `मिले: ${formatPaise(batch.receivedPaise)}`,
    `बाकी: ${remaining === null ? "—" : formatPaise(remaining)}`,
  ];
  if (batch.rejectedCount > 0) lines.push(`रिजेक्ट: ${batch.rejectedCount} पीस (पैसे नहीं कटे)`);
  return lines.join("\n");
}

/** One line per batch for a contractor's full statement. */
function batchLine(batch: Batch): string {
  const remaining = remainingOf(batch), date = hindiDate(batch.createdAt);
  const head = `बैच ${batch.id}${date ? ` · ${date}` : ""}`;
  if (remaining === null) return `${head}: हिसाब जाँच में सही नहीं निकला, जोड़ में शामिल नहीं`;
  const rejected = batch.rejectedCount > 0 ? `, रिजेक्ट ${batch.rejectedCount} पीस (पैसे नहीं कटे)` : "";
  return `${head}: ${batch.pieces} पीस × ${formatPaise(batch.ratePaise)} = ${formatPaise(batch.pieces * batch.ratePaise)}, मिले ${formatPaise(batch.receivedPaise)}, बाकी ${formatPaise(remaining)}${rejected}`;
}

/** Every batch she gave this contractor's name, oldest first, and the total he still owes.
 * Figures only from the saved records; a batch that doesn't calculate is listed but never added. */
export function contractorStatement(name: string, batches: readonly Batch[], contractors: Readonly<Record<string, string>>,
  sampleIds: readonly string[] = []): { readonly text: string; readonly count: number; readonly owedPaise: number | null } {
  const mine = batches.filter((b) => contractors[b.id] === name)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  // Every partial sum must stay an exact whole number of paise; past that the total is not stated.
  let owedPaise: number | null = 0, counted = 0;
  for (const batch of mine) {
    const remaining = remainingOf(batch);
    if (remaining === null) continue;
    counted += 1;
    owedPaise = owedPaise !== null && Number.isSafeInteger(owedPaise + remaining) ? owedPaise + remaining : null;
  }
  const sample = mine.some((b) => sampleIds.includes(b.id));
  const lines = [`KaamKaHisab · ${sample ? "नमूना · " : ""}${name} का हिसाब`, ...mine.map(batchLine),
    owedPaise === null ? `कुल बाकी: रकम इतनी बड़ी है कि पक्का जोड़ नहीं बता सकते (${counted} बैच)` : `कुल बाकी: ${formatPaise(owedPaise)} (${counted} बैच)`];
  return { text: lines.join("\n"), count: mine.length, owedPaise };
}

type Browser = {
  readonly navigator?: { share?: (data: { title?: string; text?: string }) => Promise<void>; clipboard?: { writeText: (text: string) => Promise<void> } };
  readonly open?: (url: string, target?: string, features?: string) => unknown;
};
const browser = (): Browser => (typeof window === "undefined" ? {} : (window as unknown as Browser));

/** The phone's share sheet when it has one (WhatsApp is listed there); otherwise WhatsApp directly. */
export async function shareStatement(text: string, b: Browser = browser()): Promise<"shared" | "opened" | "cancelled"> {
  if (b.navigator?.share) {
    try { await b.navigator.share({ title: "KaamKaHisab", text }); return "shared"; }
    catch { return "cancelled"; } // she closed the share sheet
  }
  b.open?.(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  return "opened";
}

/** What she sees after saving a name. */
export function contractorNote(result: ReturnType<AppActions["setContractor"]>): string {
  return result === "SAVED" ? "नाम सेव हो गया।" : result === "CLEARED" ? "नाम हटा दिया।" : "नाम सेव नहीं हो सका।";
}

/** Pure form for Node render tests; ContractorField owns the unsaved text. */
export function ContractorForm({ text, note, known, onText, onSubmit }: {
  readonly text: string; readonly note: string | null; readonly known: readonly string[];
  readonly onText: (text: string) => void; readonly onSubmit: () => void;
}) {
  return <form className="contractor" onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
    <label htmlFor="contractor-name">किसका काम है? ठेकेदार का नाम</label>
    <div className="contractor-row">
      <input id="contractor-name" list="contractor-names" maxLength={MAX_CONTRACTOR_NAME} autoComplete="off" value={text}
        onChange={(event) => onText(event.target.value)} />
      <button type="submit">नाम सेव करें</button>
    </div>
    <datalist id="contractor-names">{known.map((name) => <option key={name} value={name} />)}</datalist>
    {note ? <p role="status">{note}</p> : null}
  </form>;
}

/** Who gave the work: typed once per batch, suggested from names she used before. */
function ContractorField({ batchId, current, known, onSave }: {
  readonly batchId: string; readonly current: string | undefined; readonly known: readonly string[];
  readonly onSave: AppActions["setContractor"];
}) {
  const [text, setText] = useState(current ?? "");
  const [note, setNote] = useState<string | null>(null);
  return <ContractorForm text={text} note={note} known={known}
    onText={(value) => { setText(value); setNote(null); }}
    onSubmit={() => setNote(contractorNote(onSave(batchId, text)))} />;
}

/** "WhatsApp पर भेजें" and "कॉपी करें" for one statement, with what happened in plain Hindi. */
function ShareButtons({ text }: { readonly text: string }) {
  const [note, setNote] = useState<string | null>(null);
  return <>
    <div className="share-actions">
      <button type="button" onClick={() => { void shareStatement(text).then((r) => setNote(r === "cancelled" ? null : "भेजने के लिए खुल गया।")); }}>WhatsApp पर भेजें</button>
      <button type="button" onClick={() => {
        const clip = browser().navigator?.clipboard;
        if (!clip) { setNote("कॉपी नहीं हो सका।"); return; }
        void clip.writeText(text).then(() => setNote("कॉपी हो गया।"), () => setNote("कॉपी नहीं हो सका।"));
      }}>कॉपी करें</button>
    </div>
    {note ? <p role="status">{note}</p> : null}
  </>;
}

/** The whole account with one contractor: proof she can send him in a dispute. */
export function ContractorAccount({ name, batches, contractors, sampleIds = [] }: {
  readonly name: string; readonly batches: readonly Batch[]; readonly contractors: Readonly<Record<string, string>>;
  readonly sampleIds?: readonly string[];
}) {
  const statement = contractorStatement(name, batches, contractors, sampleIds);
  return <div className="contractor-account">
    <h3>{name} का पूरा हिसाब</h3>
    <p className="account-total"><span>{statement.count} बैच</span><strong>कुल बाकी {statement.owedPaise === null ? "—" : formatPaise(statement.owedPaise)}</strong></p>
    <details><summary>भेजने से पहले देखिए</summary><pre className="statement" lang="hi">{statement.text}</pre></details>
    <ShareButtons text={statement.text} />
  </div>;
}

export function ShareBatch({ view, actions }: { readonly view: AppView; readonly actions: Pick<AppActions, "setContractor"> }) {
  const list = view.batches, id = view.model.selectedBatchId;
  const batch = list?.status === "READABLE" && id ? list.batches.find((b) => b.id === id) : undefined;
  if (!batch || list?.status !== "READABLE") return null;
  const contractor = view.contractors[batch.id];
  const known = [...new Set(Object.values(view.contractors))].sort((a, b) => a.localeCompare(b, "hi"));
  const text = batchStatement(batch, contractor, view.sampleIds.includes(batch.id));
  return <section className="share-batch" aria-labelledby="share-heading">
    <h2 id="share-heading">बैच {batch.id} का हिसाब</h2>
    <ContractorField key={batch.id} batchId={batch.id} current={contractor} known={known} onSave={actions.setContractor} />
    <pre className="statement" lang="hi">{text}</pre>
    <ShareButtons text={text} />
    {contractor ? <ContractorAccount name={contractor} batches={list.batches} contractors={view.contractors} sampleIds={view.sampleIds} /> : null}
  </section>;
}

/** What she reads after loading or removing the sample. */
export function sampleNote(result: ReturnType<AppActions["loadSample"]>): string {
  switch (result.status) {
    case "LOADED": return `नमूना हिसाब भर गया: ${result.count} बैच, हर बैच पर "नमूना" लिखा है।`;
    case "REMOVED": return "नमूना हिसाब हटा दिया। आपका कोई असली बैच नहीं बदला।";
    case "ALREADY": return "नमूना हिसाब पहले से भरा है।";
    case "NOT_EMPTY": return "नमूना सिर्फ़ खाली हिसाब में भरता है, ताकि असली बैच के साथ न मिले।";
    case "NONE": return "कोई नमूना हिसाब नहीं है।";
    default: return "नमूना हिसाब नहीं बदल सका।";
  }
}

/** Demo link only: a first-time visitor fills an empty hisaab with the marked sample, or removes it. */
export function SampleHisaab({ view, actions }: { readonly view: AppView; readonly actions: Pick<AppActions, "loadSample" | "removeSample"> }) {
  const [note, setNote] = useState<string | null>(null);
  const list = view.batches, loaded = view.sampleIds.length > 0;
  const empty = list?.status === "READABLE" && list.batches.length === 0 && list.unreadable.length === 0;
  if (!loaded && !empty) return note ? <p className="sample-note" role="status">{note}</p> : null;
  return <aside className="sample" aria-label="नमूना हिसाब">
    {loaded ? <>
      <p><strong>नमूना हिसाब भरा है</strong>: {view.sampleIds.length} बैच, 2 ठेकेदार, हर बैच पर "नमूना" लिखा है। कोई बैच चुनिए, "हिसाब समझाओ" दबाइए, या ठेकेदार का पूरा हिसाब भेजकर देखिए।</p>
      <button type="button" onClick={() => setNote(sampleNote(actions.removeSample()))}>नमूना हटाएँ</button>
    </> : <>
      <p><strong>पहली बार?</strong> 3 बैच और 2 ठेकेदार का नमूना हिसाब भरकर देखिए कि ऐप क्या-क्या करता है। असली हिसाब से पहले एक बटन से हटा सकते हैं।</p>
      <button type="button" onClick={() => { const result = actions.loadSample(); setNote(result.status === "LOADED" ? null : sampleNote(result)); }}>नमूना हिसाब भरें</button>
    </>}
    {note ? <p role="status">{note}</p> : null}
  </aside>;
}

export function restoreMessage(summary: RestoreSummary): string {
  if (summary.status === "INVALID") return "यह KaamKaHisab की बैकअप फ़ाइल नहीं है। कुछ नहीं बदला।";
  if (summary.status === "UNAVAILABLE") return "इस ब्राउज़र में बैकअप वापस नहीं लाया जा सका। कुछ नहीं बदला।";
  const parts = [`${summary.added} बैच वापस आए`];
  if (summary.alreadyHere) parts.push(`${summary.alreadyHere} पहले से यहीं थे`);
  if (summary.conflicts) parts.push(`${summary.conflicts} बैच इसी नंबर के अलग बैच से टकराए, उन्हें छोड़ दिया (यहाँ वाले नहीं बदले)`);
  if (summary.invalid) parts.push(`${summary.invalid} रिकॉर्ड जाँच में सही नहीं निकले, उन्हें नहीं जोड़ा`);
  if (summary.names) parts.push(`${summary.names} ठेकेदार के नाम भी वापस आए`);
  return `${parts.join("; ")}।`;
}

function download(json: string, now: Date = new Date()): void {
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  const day = (n: number) => String(n).padStart(2, "0");
  // The phone's own date, so a backup made at 5 am in India isn't named after yesterday (UTC).
  a.download = `kaamkahisab-backup-${now.getFullYear()}-${day(now.getMonth() + 1)}-${day(now.getDate())}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Backup({ actions }: { readonly actions: Pick<AppActions, "exportBackup" | "importBackup"> }) {
  const [note, setNote] = useState<string | null>(null);
  return <details className="backup">
    <summary>हिसाब का बैकअप</summary>
    <p>फ़ोन बदलें या ब्राउज़र साफ़ करें, तो हिसाब इस फ़ाइल से वापस आ जाएगा। फ़ाइल अपने पास, या WhatsApp पर खुद को भेजकर रखिए।</p>
    <button type="button" onClick={() => {
      const result = actions.exportBackup();
      if (result.status !== "OK") { setNote("बैकअप नहीं बन सका।"); return; }
      download(result.json);
      setNote(`${result.count} बैच की फ़ाइल बन गई${result.skipped ? ` (${result.skipped} पढ़े न जा सकने वाले रिकॉर्ड शामिल नहीं)` : ""}।`);
    }}>बैकअप फ़ाइल बनाइए</button>
    <label className="restore">बैकअप फ़ाइल से वापस लाइए
      <input type="file" accept="application/json,.json" onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (!file) return;
        void file.text().then((text) => setNote(restoreMessage(actions.importBackup(text))), () => setNote("फ़ाइल पढ़ी नहीं जा सकी। कुछ नहीं बदला।"));
      }} />
    </label>
    {note ? <p role="status">{note}</p> : null}
  </details>;
}
