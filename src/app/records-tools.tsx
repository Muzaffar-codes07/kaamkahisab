// Lane A record tools, in the final design: a batch's statement and a contractor's whole account
// (WhatsApp or copy), the contractor's name, backup / restore, and the demo link's sample. The
// statements she sends stay in Hindi. Nothing here changes a figure; restore re-verifies every record.
import { useState } from "react";
import type { Batch } from "../contract";
import type { RestoreSummary } from "../store/backup";
import { MAX_CONTRACTOR_NAME } from "../store/contractors";
import { formatPaise } from "./keypad";
import { remainingOf } from "./panels";
import type { AppActions, AppView } from "./runtime";
import { Ic, useL } from "./ui-kit";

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
export function contractorNote(result: ReturnType<AppActions["setContractor"]>, lang: "hi" | "en" = "hi"): string {
  const L = (hi: string, en: string) => (lang === "en" ? en : hi);
  return result === "SAVED" ? L("नाम सेव हो गया।", "Name saved.") : result === "CLEARED" ? L("नाम हटा दिया।", "Name removed.") : L("नाम सेव नहीं हो सका।", "The name couldn't be saved.");
}

/** Pure form for Node render tests; ContractorField owns the unsaved text. */
export function ContractorForm({ text, note, known, onText, onSubmit }: {
  readonly text: string; readonly note: string | null; readonly known: readonly string[];
  readonly onText: (text: string) => void; readonly onSubmit: () => void;
}) {
  const { L } = useL();
  return <form className="contractor" onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
    <label htmlFor="contractor-name">{L("किसका काम है? ठेकेदार का नाम", "Whose work is it? Contractor's name")}</label>
    <div className="contractor-row">
      <input id="contractor-name" list="contractor-names" maxLength={MAX_CONTRACTOR_NAME} autoComplete="off" value={text}
        onChange={(event) => onText(event.target.value)} />
      <button type="submit" className="btn sec">{L("नाम सेव करें", "Save name")}</button>
    </div>
    <datalist id="contractor-names">{known.map((name) => <option key={name} value={name} />)}</datalist>
    {note ? <p className="k-sub" role="status">{note}</p> : null}
  </form>;
}

function ContractorField({ batchId, current, known, onSave }: {
  readonly batchId: string; readonly current: string | undefined; readonly known: readonly string[];
  readonly onSave: AppActions["setContractor"];
}) {
  const { lang } = useL();
  const [text, setText] = useState(current ?? "");
  const [note, setNote] = useState<string | null>(null);
  return <ContractorForm text={text} note={note} known={known}
    onText={(value) => { setText(value); setNote(null); }}
    onSubmit={() => setNote(contractorNote(onSave(batchId, text), lang))} />;
}

/** "WhatsApp पर भेजें" and "कॉपी करें" for one statement, with what happened in plain words. */
function ShareButtons({ text }: { readonly text: string }) {
  const { L } = useL();
  const [note, setNote] = useState<string | null>(null);
  return <>
    <div className="share-actions">
      <button type="button" className="btn pri" onClick={() => { void shareStatement(text).then((r) => setNote(r === "cancelled" ? null : L("भेजने के लिए खुल गया।", "Opened to send."))); }}>{L("WhatsApp पर भेजें", "Send on WhatsApp")}</button>
      <button type="button" className="btn sec" onClick={() => {
        const clip = browser().navigator?.clipboard;
        if (!clip) { setNote(L("कॉपी नहीं हो सका।", "Couldn't copy.")); return; }
        void clip.writeText(text).then(() => setNote(L("कॉपी हो गया।", "Copied.")), () => setNote(L("कॉपी नहीं हो सका।", "Couldn't copy.")));
      }}>{L("कॉपी करें", "Copy")}</button>
    </div>
    {note ? <p className="k-sub" role="status">{note}</p> : null}
  </>;
}

/** The whole account with one contractor: proof she can send him in a dispute. */
export function ContractorAccount({ name, batches, contractors, sampleIds = [] }: {
  readonly name: string; readonly batches: readonly Batch[]; readonly contractors: Readonly<Record<string, string>>;
  readonly sampleIds?: readonly string[];
}) {
  const { L } = useL();
  const statement = contractorStatement(name, batches, contractors, sampleIds);
  return <div className="card panel contractor-account">
    <h2>{L(`${name} का पूरा हिसाब`, `${name}: whole account`)}</h2>
    <p className="account-total"><span className="k-sub">{L(`${statement.count} बैच`, `${statement.count} batches`)}</span><strong className="num">{L("कुल बाकी", "Total due")} {statement.owedPaise === null ? "—" : formatPaise(statement.owedPaise)}</strong></p>
    <details className="fold"><summary>{L("भेजने से पहले देखिए", "See before sending")}</summary><pre className="statement" lang="hi">{statement.text}</pre></details>
    <ShareButtons text={statement.text} />
  </div>;
}

/** On a batch's screen: who gave the work, the statement to send, and the contractor's whole account. */
export function ShareBatch({ view, actions, batch }: { readonly view: AppView; readonly actions: Pick<AppActions, "setContractor">; readonly batch: Batch }) {
  const { L } = useL();
  const list = view.batches?.status === "READABLE" ? view.batches.batches : [batch];
  const contractor = view.contractors[batch.id];
  const known = [...new Set(Object.values(view.contractors))].sort((a, b) => a.localeCompare(b, "hi"));
  const text = batchStatement(batch, contractor, view.sampleIds.includes(batch.id));
  return <div className="extras">
    <div className="card panel"><ContractorField key={batch.id} batchId={batch.id} current={contractor} known={known} onSave={actions.setContractor} /></div>
    <div className="card panel"><h2>{L(`बैच ${batch.id} का हिसाब भेजें`, `Send batch ${batch.id}'s account`)}</h2>
      <pre className="statement" lang="hi">{text}</pre><div style={{ marginTop: 10 }}><ShareButtons text={text} /></div></div>
    {contractor ? <ContractorAccount name={contractor} batches={list} contractors={view.contractors} sampleIds={view.sampleIds} /> : null}
  </div>;
}

export function restoreMessage(summary: RestoreSummary, lang: "hi" | "en" = "hi"): string {
  const en = lang === "en";
  if (summary.status === "INVALID") return en ? "This is not a KaamKaHisab backup file. Nothing changed." : "यह KaamKaHisab की बैकअप फ़ाइल नहीं है। कुछ नहीं बदला।";
  if (summary.status === "UNAVAILABLE") return en ? "The backup couldn't be restored in this browser. Nothing changed." : "इस ब्राउज़र में बैकअप वापस नहीं लाया जा सका। कुछ नहीं बदला।";
  const parts = [en ? `${summary.added} batches restored` : `${summary.added} बैच वापस आए`];
  if (summary.alreadyHere) parts.push(en ? `${summary.alreadyHere} were already here` : `${summary.alreadyHere} पहले से यहीं थे`);
  if (summary.conflicts) parts.push(en ? `${summary.conflicts} clashed with a different batch of the same number and were skipped (the ones here are unchanged)` : `${summary.conflicts} बैच इसी नंबर के अलग बैच से टकराए, उन्हें छोड़ दिया (यहाँ वाले नहीं बदले)`);
  if (summary.invalid) parts.push(en ? `${summary.invalid} records failed the check and were not added` : `${summary.invalid} रिकॉर्ड जाँच में सही नहीं निकले, उन्हें नहीं जोड़ा`);
  if (summary.names) parts.push(en ? `${summary.names} contractor names restored too` : `${summary.names} ठेकेदार के नाम भी वापस आए`);
  if (summary.stock) parts.push(en ? `${summary.stock} stock entries restored` : `${summary.stock} बार आया माल भी वापस आया`);
  return `${parts.join("; ")}${en ? "." : "।"}`;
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
  const { lang, L } = useL();
  const [note, setNote] = useState<string | null>(null);
  return <div className="card panel">
    <h2>{L("हिसाब का बैकअप", "Backup")}</h2>
    <p className="k-sub">{L("फ़ोन बदलें या ब्राउज़र साफ़ करें, तो हिसाब इस फ़ाइल से वापस आ जाएगा। फ़ाइल अपने पास, या WhatsApp पर खुद को भेजकर रखिए।", "If you change phones or clear the browser, your account comes back from this file. Keep it, or send it to yourself on WhatsApp.")}</p>
    <div className="qa"><button type="button" className="btn sec" onClick={() => {
      const result = actions.exportBackup();
      if (result.status !== "OK") { setNote(L("बैकअप नहीं बन सका।", "The backup couldn't be made.")); return; }
      download(result.json);
      setNote(L(`${result.count} बैच की फ़ाइल बन गई${result.skipped ? ` (${result.skipped} पढ़े न जा सकने वाले रिकॉर्ड शामिल नहीं)` : ""}।`, `A file with ${result.count} batches was made${result.skipped ? ` (${result.skipped} unreadable records left out)` : ""}.`));
    }}><Ic n="down" s={20} />{L("बैकअप फ़ाइल बनाइए", "Make a backup file")}</button></div>
    <label className="restore">{L("बैकअप फ़ाइल से वापस लाइए", "Restore from a backup file")}
      <input type="file" accept="application/json,.json" onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (!file) return;
        void file.text().then((text) => setNote(restoreMessage(actions.importBackup(text), lang)), () => setNote(L("फ़ाइल पढ़ी नहीं जा सकी। कुछ नहीं बदला।", "The file couldn't be read. Nothing changed.")));
      }} />
    </label>
    {note ? <p className="k-sub" role="status">{note}</p> : null}
  </div>;
}

/** What she reads after loading or removing the sample. */
export function sampleNote(result: ReturnType<AppActions["loadSample"]>, lang: "hi" | "en" = "hi"): string {
  const en = lang === "en";
  switch (result.status) {
    case "LOADED": return en ? `Sample loaded: ${result.count} batches, each marked "Sample".` : `नमूना हिसाब भर गया: ${result.count} बैच, हर बैच पर "नमूना" लिखा है।`;
    case "REMOVED": return en ? "Sample removed. None of your real batches changed." : "नमूना हिसाब हटा दिया। आपका कोई असली बैच नहीं बदला।";
    case "ALREADY": return en ? "The sample is already loaded." : "नमूना हिसाब पहले से भरा है।";
    case "NOT_EMPTY": return en ? "The sample only loads into an empty account, so it never mixes with real batches." : "नमूना सिर्फ़ खाली हिसाब में भरता है, ताकि असली बैच के साथ न मिले।";
    case "NONE": return en ? "There is no sample." : "कोई नमूना हिसाब नहीं है।";
    default: return en ? "The sample couldn't change." : "नमूना हिसाब नहीं बदल सका।";
  }
}

/** Demo link only: a first-time visitor fills an empty account with the marked sample, or removes it. */
export function SampleHisaab({ view, actions }: { readonly view: AppView; readonly actions: Pick<AppActions, "loadSample" | "removeSample"> }) {
  const { lang, L } = useL();
  const [note, setNote] = useState<string | null>(null);
  const list = view.batches, loaded = view.sampleIds.length > 0;
  const empty = list?.status === "READABLE" && list.batches.length === 0 && list.unreadable.length === 0;
  if (!loaded && !empty) return note ? <p className="k-sub" role="status">{note}</p> : null;
  return <aside className="sample-card" aria-label={L("नमूना हिसाब", "Sample account")}>
    {loaded ? <>
      <p><strong>{L("नमूना हिसाब भरा है", "A sample account is loaded")}</strong>: {L(`6 हफ़्ते, ${view.sampleIds.length} बैच, 3 ठेकेदार और माल — हर बैच पर "नमूना" लिखा है।`, `6 weeks, ${view.sampleIds.length} batches, 3 contractors and stock — each batch marked "Sample".`)}</p>
      <button type="button" className="btn sec" onClick={() => setNote(sampleNote(actions.removeSample(), lang))}>{L("नमूना हटाएँ", "Remove sample")}</button>
    </> : <>
      <p><strong>{L("पहली बार?", "First time?")}</strong> {L("6 हफ़्ते का नमूना हिसाब भरकर देखिए कि ऐप क्या-क्या करता है — 12 बैच, 3 ठेकेदार, पैसे, रिजेक्ट और माल। असली हिसाब से पहले एक बटन से हटा सकते हैं।", "Load six weeks of sample records to see everything the app does — 12 batches, 3 contractors, payments, rejects and stock. One button removes it before your real account.")}</p>
      <button type="button" className="btn pri" onClick={() => { const r = actions.loadSample(); setNote(r.status === "LOADED" ? null : sampleNote(r, lang)); }}>{L("नमूना हिसाब भरें", "Load sample")}</button>
    </>}
    {note ? <p role="status">{note}</p> : null}
  </aside>;
}
