// The design's receipt card: what she said becomes pieces × rate = total − received = due.
// Figures only from the draft or saved record; a missing one shows "पूछ रहे हैं…", never a guess.
import { calculate } from "../money";
import { Ic, R, useL } from "./ui-kit";

export type ChipStatus = "draft" | "saved" | "failed" | "unver";
export type RowKey = "pieces" | "rate" | "gross" | "recv" | "rej" | "rem";

export function StatusChip({ st }: { readonly st: ChipStatus }) {
  const { L } = useL();
  if (st === "saved") return <span className="st s-ok">✓ {L("सेव हो गया", "Saved")}</span>;
  if (st === "failed") return <span className="st s-er">✕ {L("सेव नहीं हुआ", "Not saved")}</span>;
  if (st === "unver") return <span className="st s-un">? {L("पक्का नहीं", "Not sure")}</span>;
  return <span className="st s-dr">✎ {L("ड्राफ्ट", "Draft")}</span>;
}

export interface ReceiptValues {
  readonly pieces?: number | undefined;
  readonly ratePaise?: number | undefined;
  readonly receivedPaise?: number | undefined;
  readonly rejectedCount?: number | undefined;
}
interface ReceiptProps {
  readonly v: ReceiptValues;
  readonly title: string;
  readonly cls?: "draft" | "saved" | "";
  readonly chip?: ChipStatus;
  readonly date?: string;
  readonly said?: string | null;
  readonly typed?: boolean;
  readonly hl?: RowKey | null;
  readonly changed?: RowKey | null;
  readonly delta?: number | null;
  readonly sample?: boolean;
  /** While she confirms a new batch, each line can be tapped to fix it with the keypad. */
  readonly onEdit?: ((field: "pieces" | "rate" | "recv") => void) | null;
}

const has = (x: number | undefined): x is number => typeof x === "number" && Number.isSafeInteger(x);

export function Receipt({ v, title, cls = "", chip, date, said, typed, hl, changed, delta, sample, onEdit }: ReceiptProps) {
  const { L } = useL();
  // Gross and due come only from the money lane's calculate(): a draft that doesn't calculate
  // (received above earned, rejected above pieces, a zero rate) shows "—", never a figure.
  const base = has(v.pieces) && has(v.ratePaise)
    ? calculate({ pieces: v.pieces, ratePaise: v.ratePaise, receivedPaise: has(v.receivedPaise) ? v.receivedPaise : 0, rejectedCount: has(v.rejectedCount) ? v.rejectedCount : 0, source: "voice" }) : null;
  const valid = base?.status === "VALID" ? base.totals : null;
  const g = valid ? valid.grossPaise : null;
  const full = g !== null && has(v.receivedPaise), r = full ? valid!.remainingPaise : null;
  const pct = full && g ? Math.min(100, Math.round((v.receivedPaise! / g) * 100)) : 0;
  const row = (k: "pieces" | "rate" | "recv", op: string, label: string, val: string | null, extra?: string) => {
    const c = `rr${hl === k ? " hl" : ""}${changed === k ? " chg" : ""}${val === null ? " miss" : ""}`;
    const inner = <><span className="op">{op}</span><span className="k">{label}{extra ? <small>{extra}</small> : null}</span>
      <span className="v num">{val ?? L("पूछ रहे हैं…", "Asking…")}</span></>;
    return onEdit
      ? <button type="button" className={`${c} ed`} onClick={() => onEdit(k)} aria-label={`${label}: ${val ?? ""}. ${L("बदलने के लिए दबाएँ", "Press to change")}`}>{inner}<span className="pen"><Ic n="pen" s={16} /></span></button>
      : <div className={c}>{inner}</div>;
  };
  return <article className={`rc ${cls}`} aria-label={title}>
    <div className="rc-h">
      <span className="rc-t">{title}{sample ? <span className="sample-badge">{L("नमूना", "Sample")}</span> : null}{date ? <small> · {date}</small> : null}</span>
      <span>{typed ? <><span className="st s-ty">{L("टाइप किया", "Typed")}</span> </> : null}{chip ? <StatusChip st={chip} /> : null}</span>
    </div>
    {said ? <p className="rc-q" lang="hi"><span>{L("आपने कहा", "You said")}</span>“{said}”</p> : null}
    <div className="rows">
      {row("pieces", "", L("दिए गए पीस", "Pieces handed over"), has(v.pieces) ? String(v.pieces) : null)}
      {row("rate", "×", L("हर पीस का रेट", "Rate per piece"), has(v.ratePaise) ? R(v.ratePaise) : null)}
      <div className={`rr sum${hl === "gross" ? " hl" : ""}`}><span className="op">=</span><span className="k">{L("कुल कमाई", "Total earned")}</span><span className="v num">{g !== null ? R(g) : "—"}</span></div>
      {row("recv", "−", L("मिले", "Received"), has(v.receivedPaise) ? R(v.receivedPaise) : null,
        delta && has(v.receivedPaise) ? L(`पहले ${R(v.receivedPaise - delta)} + अभी ${R(delta)}`, `${R(v.receivedPaise - delta)} before + ${R(delta)} now`) : undefined)}
      {v.rejectedCount ? <div className={`rr rej${hl === "rej" ? " hl" : ""}${changed === "rej" ? " chg" : ""}`}><span className="op">!</span>
        <span className="k">{L("रिजेक्ट पीस", "Rejected pieces")}<small>{L("पैसे नहीं काटे गए", "No money deducted")}</small></span><span className="v num">{v.rejectedCount}</span></div> : null}
    </div>
    <div className={`due${hl === "rem" ? " hl" : ""}`}>
      <span className="l">{L("बाकी (आपके हिसाब से)", "Due (by your account)")}</span><b className="num">{r !== null ? R(r) : "—"}</b>
      <span className="s">{full ? L(`${R(g)} में से ${R(v.receivedPaise)} मिले`, `${R(v.receivedPaise)} of ${R(g)} received`) : L("सब जानकारी मिलने पर", "Once all details are in")}</span>
      {full ? <div className="bar" role="img" aria-label={`${pct}%`}><i style={{ width: `${pct}%` }} /></div> : null}
    </div>
    <div className="rfoot">{L("आपका हिसाब, आपके बताए हुए", "Your own account, as you told it")}</div>
  </article>;
}

export function StockCard({ pieces, after, cls, chip, said, hl }: {
  readonly pieces: number; readonly after: number; readonly cls: "draft" | "saved"; readonly chip: ChipStatus; readonly said?: string | null; readonly hl?: RowKey | null;
}) {
  const { L } = useL();
  return <article className={`rc ${cls}`} aria-label={L("माल आया", "Stock in")}>
    <div className="rc-h"><span className="rc-t">{L("माल आया", "Stock in")}</span><span><StatusChip st={chip} /></span></div>
    {said ? <p className="rc-q" lang="hi"><span>{L("आपने कहा", "You said")}</span>“{said}”</p> : null}
    <div className="rows"><div className={`rr${hl === "pieces" ? " hl" : ""}`}><span className="op">+</span>
      <span className="k">{L("आए पीस", "Pieces received")}<small>{L("इससे कमाई नहीं जुड़ती", "Adds no earnings")}</small></span><span className="v num">{pieces}</span></div></div>
    <div className={`due${hl === "rem" ? " hl" : ""}`}><span className="l">{L("आपके पास अब", "You will have")}</span><b className="num">{after}</b><span className="s">{L("पीस माल", "pieces of stock")}</span></div>
    <div className="rfoot">{L("आपका हिसाब, आपके बताए हुए", "Your own account, as you told it")}</div>
  </article>;
}
