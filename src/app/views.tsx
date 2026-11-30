// The design's workspace screens and sidebar, drawn from saved records only. Each figure comes
// from ledger.ts (calculate per batch); nothing on these screens changes a record by itself.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Batch } from "../contract";
import { changesOf, dueBatches, events, lastDays, monthStats, stockStats, totalsOf, weekStats } from "./ledger";
import { owedByContractor, totalOwed } from "./panels";
import { Receipt } from "./receipt";
import { Backup, SampleHisaab, ShareBatch } from "./records-tools";
import type { AppActions, AppView } from "./runtime-types";
import { Ic, R, dateLine, dayKey, daysBetween, dl, greet, monthName, pttProps, useL } from "./ui-kit";
import { phSub, phText } from "./voice-panel";

export type Screen = "today" | "money" | "work" | "detail" | "stock" | "help";
export interface ScreenProps {
  readonly view: AppView;
  readonly actions: AppActions;
  readonly go: (s: Screen) => void;
  readonly pick: (id: string) => void;
  readonly selected: string | null;
  readonly desk: boolean;
  readonly demo: boolean;
  readonly langToggle: ReactNode;
  readonly openStockKeypad: () => void;
}
const today = () => dayKey(new Date());
export const batchesOf = (view: AppView): readonly Batch[] => (view.batches?.status === "READABLE" ? view.batches.batches : []);
/** Total due as shown: "—" whenever it can't be stated (unreadable store, no batch calculates, overflow). */
export function dueText(view: AppView): string {
  if (view.batches?.status !== "READABLE") return "—";
  const total = totalOwed(view.batches.batches);
  return total ? R(total.paise) : view.batches.batches.length === 0 && view.batches.unreadable.length === 0 ? R(0) : "—";
}
/** A figure from the saved records, or "—" when the records couldn't be read at all. */
const fig = (view: AppView, paise: number | null) => (view.batches?.status === "READABLE" ? R(paise) : "—");
/** What the figures leave out, in plain words; nothing when every record was read and calculates. */
function LeftOut({ view }: { readonly view: AppView }) {
  const { L } = useL();
  if (view.batches === null) return null;
  if (view.batches.status !== "READABLE") return <div className="note"><span><Ic n="rej" s={20} /></span><p>{L("हिसाब पढ़ा नहीं जा सका। इसलिए कोई बाकी रकम नहीं दिखा सकते।", "The records couldn't be read, so no amount due can be shown.")}</p></div>;
  const n = view.batches.unreadable.length + view.batches.batches.filter((b) => !totalsOf(b)).length;
  return n ? <div className="note"><span><Ic n="rej" s={20} /></span><p>{L(`${n} रिकॉर्ड पढ़े या जोड़े नहीं जा सके — वे किसी जोड़ में शामिल नहीं हैं।`, `${n} records couldn't be read or added — they are not in any total.`)}</p></div> : null;
}

/* ---------- small pieces ---------- */
export function RecRow({ b, view, kicker, onPick, pressed }: { readonly b: Batch; readonly view: AppView; readonly kicker?: string; readonly onPick: (id: string) => void; readonly pressed?: boolean }) {
  const { lang, L } = useL();
  const due = totalsOf(b)?.remainingPaise, name = view.contractors[b.id], sample = view.sampleIds.includes(b.id);
  return <button type="button" className="li" aria-pressed={kicker ? undefined : pressed} onClick={() => onPick(b.id)}>
    <span className="ic num">{b.id}</span>
    <span className="m">{kicker ? <span>{kicker} · {dl(dayKey(b.createdAt), lang)}</span> : null}
      <b>{L("बैच", "Batch")} {b.id} · <span className="num">{L(`${b.pieces} पीस`, `${b.pieces} pcs`)}</span>{sample ? <span className="sample-badge">{L("नमूना", "Sample")}</span> : null}</b>
      {kicker ? null : <span>{dl(dayKey(b.createdAt), lang)} · {R(b.ratePaise)}/{L("पीस", "pc")}{b.rejectedCount ? ` · ${b.rejectedCount} ${L("रिजेक्ट", "rejected")}` : ""}{name ? ` · ${name}` : ""}</span>}</span>
    <span className={`a${due === 0 ? " done" : ""}`}><span className="num">{due === undefined ? "—" : due ? R(due) : "✓"}</span><small>{due === 0 ? L("पूरा मिला", "paid") : L("बाकी", "due")}</small></span>
    <span className="ch"><Ic n="chev" s={18} /></span>
  </button>;
}

function WeeksChart({ view, full, week, onWeek }: { readonly view: AppView; readonly full: boolean; readonly week?: number; readonly onWeek?: (i: number) => void }) {
  const { lang, L } = useL();
  const ref = useRef<HTMLDivElement | null>(null);
  const [W, setW] = useState(0);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const measure = () => setW(Math.round(el.getBoundingClientRect().width));
    measure();
    if (typeof ResizeObserver !== "function") return;
    const ro = new ResizeObserver(measure); ro.observe(el); return () => ro.disconnect();
  }, []);
  const ws = weekStats(batchesOf(view), today()), H = full ? 190 : 130;
  const top = full ? 24 : 14, base = H - (full ? 40 : 30), gw = (Math.max(W, 60) - 8) / ws.length;
  const max = Math.max(...ws.flatMap((w) => [w.earn ?? 0, w.recv ?? 0]), 1), nice = Math.ceil(max / 10000) * 10000, y = (v: number) => base - (v / nice) * (base - top);
  const bw = Math.min(full ? 18 : 12, gw * 0.26), sel = full ? week ?? ws.length - 1 : ws.length - 1;
  const label = (i: number) => { const w = ws[i]!; return gw >= 64 && (i === 0 || w.ws.slice(5, 7) !== ws[i - 1]!.ws.slice(5, 7)) ? dl(w.ws, lang) : String(+w.ws.slice(8)); };
  return <div className="chart" ref={ref} style={full ? undefined : { minHeight: 140 }}>{W >= 60 ? <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={L("पिछले 6 हफ़्तों की कमाई और मिले पैसे", "Earned and received over the last 6 weeks")}>
    {full ? <><line x1={4} x2={W - 4} y1={y(nice)} y2={y(nice)} stroke="#E3E7E3" strokeDasharray="3 4" /><text x={6} y={y(nice) - 5} fontSize={13} fill="#4B5D57">{R(nice)}</text></> : null}
    <line x1={4} x2={W - 4} y1={base} y2={base} stroke="#8FA39B" />
    {ws.map((w, i) => { const cx = 4 + gw * i + gw / 2, on = i === sel;
      return <g key={w.ws} className={full ? "bg" : undefined} role={full ? "button" : undefined} tabIndex={full ? 0 : undefined}
        aria-label={full ? L(`${dl(w.ws, lang)} वाला हफ़्ता: कमाई ${R(w.earn)}, मिले ${R(w.recv)}`, `Week of ${dl(w.ws, lang)}: earned ${R(w.earn)}, received ${R(w.recv)}`) : undefined}
        onClick={full ? () => onWeek?.(i) : undefined} onKeyDown={full ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onWeek?.(i); } } : undefined}>
        {full ? <rect x={cx - gw / 2 + 3} y={top - 8} width={gw - 6} height={base - top + 40} rx={12} fill={on ? "#F0F2EF" : "transparent"} /> : null}
        <rect x={cx - bw - 2} y={y(w.earn ?? 0)} width={bw} height={Math.max(2, base - y(w.earn ?? 0))} rx={full ? 5 : 4} fill="#0F3D36" />
        <rect x={cx + 2} y={y(w.recv ?? 0)} width={bw} height={Math.max(2, base - y(w.recv ?? 0))} rx={full ? 5 : 4} fill="#1CA88A" />
        <text x={cx} y={base + 20} textAnchor="middle" fontSize={13} fontWeight={on ? 700 : 400} fill={on ? "#0B1D17" : "#4B5D57"}>{label(i)}</text></g>; })}
  </svg> : null}</div>;
}
function Legend() {
  const { L } = useL();
  return <div className="legend"><span><i style={{ background: "#0F3D36" }} />{L("कमाई", "Earned")}</span><span><i style={{ background: "#1CA88A" }} />{L("मिले", "Received")}</span></div>;
}

/** The phone home's figures under the sphere (the design's homeExtras). */
export function HomeExtras(p: ScreenProps & { readonly openKeypad: () => void }) {
  const { L } = useL();
  const bs = batchesOf(p.view), w = lastDays(bs, today()), total = totalOwed(bs), dn = dueBatches(bs).length, st = stockStats(bs, p.view.stockRecords);
  const last = [...bs].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
  return <>
    <p className="orbhint">{L("गोला या नीचे माइक दबाए रखकर बोलिए, फिर छोड़िए", "Hold the sphere or the mic below, speak, then let go")}</p>
    <div style={{ textAlign: "center" }}><button type="button" className="kbtn" onClick={p.openKeypad}><Ic n="key" s={20} />{L("कीपैड से लिखें", "Type with keypad")}</button></div>
    {p.demo ? <div style={{ marginTop: 16 }}><SampleHisaab view={p.view} actions={p.actions} /></div> : null}
    <div className="card stats" style={{ "--n": 3, marginTop: 18, textAlign: "left" } as CSSProperties}>
      <button type="button" onClick={() => p.go("money")}><span className="l">{L("कुल बाकी", "Total due")}</span><span className="v num acc">{dueText(p.view)}</span><span className="s">{L(`${dn} बैच`, dn === 1 ? "1 batch" : `${dn} batches`)}</span></button>
      <button type="button" onClick={() => p.go("money")}><span className="l">{L("पिछले 7 दिन", "Last 7 days")}</span><span className="v num">{fig(p.view, w.earn)}</span><span className="s">{L(`मिले ${fig(p.view, w.recv)}`, `got ${fig(p.view, w.recv)}`)}</span></button>
      <button type="button" onClick={() => p.go("stock")}><span className="l">{L("माल पास में", "In stock")}</span><span className="v num">{Math.max(st.left, 0)}</span><span className="s">{L("पीस", "pieces")}</span></button>
    </div>
    {last ? <div className="lc lastrow"><RecRow b={last} view={p.view} kicker={L("पिछला काम", "Last work")} onPick={p.pick} /></div>
      : <div className="card pad lastrow" style={{ color: "var(--ink2)" }}>{L("अभी कोई काम नहीं लिखा। ऊपर गोला दबाकर पहला काम बोलिए।", "No work recorded yet. Tap the sphere and say your first batch.")}</div>}
  </>;
}

/* ---------- screens ---------- */
function Today(p: ScreenProps) {
  const { lang, L } = useL();
  const bs = batchesOf(p.view), w = lastDays(bs, today()), dues = dueBatches(bs), total = totalOwed(bs), st = stockStats(bs, p.view.stockRecords), old = dues[0];
  return <>
    <div className="whead"><div style={{ flex: 1 }}><div className="sub">{dateLine(new Date(), lang)}</div><h1>{greet(new Date(), lang)}</h1></div>
      {p.view.sampleIds.length ? <span className="tag">{L("नमूना हिसाब", "Sample account")}</span> : null}</div>
    {p.demo ? <SampleHisaab view={p.view} actions={p.actions} /> : null}
    <div className="card stats s4" style={{ "--n": 4 } as CSSProperties}>
      <button type="button" onClick={() => p.go("money")}><span className="l">{L("कुल बाकी", "Total due")}</span><span className="v num acc">{dueText(p.view)}</span><span className="s">{L(`${dues.length} बैच में`, dues.length === 1 ? "on 1 batch" : `on ${dues.length} batches`)}</span></button>
      <button type="button" onClick={() => p.go("money")}><span className="l">{L("पिछले 7 दिन कमाई", "Earned, last 7 days")}</span><span className="v num">{fig(p.view, w.earn)}</span><span className="s">{L(`${w.pcs} पीस`, `${w.pcs} pcs`)}</span></button>
      <button type="button" onClick={() => p.go("money")}><span className="l">{L("पिछले 7 दिन मिले", "Received, last 7 days")}</span><span className="v num">{fig(p.view, w.recv)}</span><span className="s">{L(`${w.np} बार`, `${w.np} payments`)}</span></button>
      <button type="button" onClick={() => p.go("stock")}><span className="l">{L("माल पास में", "In stock")}</span><span className="v num">{Math.max(st.left, 0)}</span><span className="s">{L("पीस", "pieces")}</span></button>
    </div>
    <LeftOut view={p.view} />
    {old ? <div className="note"><span><Ic n="clock" s={20} /></span><p>{L(`बैच ${old.batch.id} का `, `Batch ${old.batch.id}: `)}<b className="num">{R(old.due)}</b>{L(` सबसे पुराना बाकी है — ${daysBetween(dayKey(old.batch.createdAt), today())} दिन से।`, ` is your oldest due — ${daysBetween(dayKey(old.batch.createdAt), today())} days.`)}</p>
      <button type="button" className="link" onClick={() => p.pick(old.batch.id)}>{L("देखें", "View")}</button></div> : null}
    <div className="grid2" style={{ marginTop: 16 }}>
      <div className="card cc"><div className="ch"><h3>{L("हर हफ़्ते की कमाई", "Earnings by week")}</h3><Legend /></div><WeeksChart view={p.view} full={false} />
        <div style={{ textAlign: "right" }}><button type="button" className="link" onClick={() => p.go("money")}>{L("पूरा हिसाब देखें", "Open Money")}</button></div></div>
      <div><div className="sec-h" style={{ marginTop: 0 }}><h2>{L("हाल का काम", "Recent work")}</h2><button type="button" className="link" onClick={() => p.go("work")}>{L("सब देखें", "See all")}</button></div>
        <div className="lc">{[...bs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 4).map((b) => <RecRow key={b.id} b={b} view={p.view} onPick={p.pick} pressed={p.selected === b.id} />)}
          {bs.length ? null : <div className="li" style={{ color: "var(--ink2)" }}>{L("अभी कोई काम नहीं लिखा।", "No work recorded yet.")}</div>}</div></div>
    </div>
  </>;
}

function Money(p: ScreenProps) {
  const { lang, L } = useL();
  const bs = batchesOf(p.view), ws = weekStats(bs, today()), [week, setWeek] = useState(ws.length - 2), w = ws[week] ?? ws.at(-1)!;
  const ms = monthStats(bs, today()), total = totalOwed(bs), dues = dueBatches(bs), split = owedByContractor(bs, p.view.contractors), l7 = lastDays(bs, today());
  const wkd = <>{dl(w.ws, lang)}–{dl(w.we, lang)}: {L("कमाई", "earned")} <b className="num">{R(w.earn)}</b> · {L("मिले", "received")} <b className="num">{R(w.recv)}</b></>;
  return <>
    <div className="whead"><h1>{L("हिसाब", "Money")}</h1><button type="button" className="ibtn b" aria-label={L("हिसाब सुनें", "Hear summary")}
      onClick={() => p.actions.announce(L("पिछले 7 दिन", "Last 7 days"), L(`पिछले 7 दिन में आपके हिसाब से ${R(l7.earn)} की कमाई, ${R(l7.recv)} मिले।`, `In the last 7 days, by your account, you earned ${R(l7.earn)} and received ${R(l7.recv)}.`))}><Ic n="spk" /></button></div>
    <div className="grid2"><div>
      <div className="card pad"><div className="k-lbl">{L(`${monthName(today(), lang)} की कमाई`, `${monthName(today(), lang)} earnings`)}</div><div className="k-big num">{fig(p.view, ms.earn)}</div><div className="k-sub">{L("आपके बताए रेट से", "At the rates you told")}</div>
        <div className="pbar" role="img" aria-label={`${ms.pct}%`}><i style={{ width: `${ms.pct}%` }} /></div>
        <div className="k-sub" style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginTop: 8 }}>
          <span>{L("मिले", "Received")} <b className="num" style={{ color: "var(--ink)" }}>{fig(p.view, ms.recv)}</b></span>
          <span>{L("कुल बाकी", "Total due")} <b className="num" style={{ color: "var(--e800)" }}>{dueText(p.view)}</b></span></div></div>
      <div className="card cc" style={{ marginTop: 16 }}><div className="ch"><h3>{L("हर हफ़्ते: कमाई और मिले", "Each week: earned and received")}</h3><Legend /></div>
        <div className="wkd" aria-live="polite">{wkd}</div><WeeksChart view={p.view} full week={week} onWeek={setWeek} /><p className="hint">{L("किसी हफ़्ते को छूकर देखें।", "Tap a week to see its numbers.")}</p></div>
    </div><div>
      <div className="card stats" style={{ "--n": 2 } as CSSProperties}><div><span className="l">{L("औसत रेट", "Average rate")}</span><span className="v num">{ms.avgRate === null ? "—" : R(ms.avgRate)}</span><span className="s">{L(`हर पीस · ${ms.pcs} पीस`, `per piece · ${ms.pcs} pcs`)}</span></div>
        <div><span className="l">{L("रिजेक्ट पीस", "Rejected pieces")}</span><span className="v num" style={{ color: "var(--rj)" }}>{ms.rej}</span><span className="s">{L("पैसे नहीं काटे गए", "No money deducted")}</span></div></div>
      <div className="sec-h"><h2>{L("किसका कितना बाकी", "Still due")}</h2><span className="legend">{L("पुराना पहले", "Oldest first")}</span></div>
      <LeftOut view={p.view} />
      <div className="lc">{dues.length || dueText(p.view) === "—" ? null : <div className="li" style={{ color: "var(--ok)" }}><Ic n="chev" s={18} /> {L("सब पैसा मिल गया — कुछ बाकी नहीं।", "Everything is paid — nothing due.")}</div>}
        {dues.map(({ batch: b, due }) => { const d = daysBetween(dayKey(b.createdAt), today()), name = p.view.contractors[b.id];
          return <button type="button" key={b.id} className="li" onClick={() => p.pick(b.id)}><span className="ic num">{b.id}</span>
            <span className="m"><b>{L(`बैच ${b.id}`, `Batch ${b.id}`)} · <span className="num">{R(due)}</span></b><span>{L(`${dl(dayKey(b.createdAt), lang)} को दिया`, `Handed over ${dl(dayKey(b.createdAt), lang)}`)}{name ? ` · ${name}` : ""}</span></span>
            <span className={`age${d > 14 ? " old" : ""}`}>{d === 0 ? L("आज", "today") : L(`${d} दिन`, d === 1 ? "1 day" : `${d} days`)}</span><span className="ch"><Ic n="chev" s={18} /></span></button>; })}</div>
      <div style={{ textAlign: "right" }}><button type="button" className="link" onClick={() => p.actions.queryTotal()}>{L("सब मिलाकर कितना बाकी? सुनें", "Hear the total due")}</button></div>
      {split.length ? <div className="card pad" style={{ marginTop: 12 }}><div className="k-lbl">{L("ठेकेदार के हिसाब से बाकी", "Due by contractor")}</div>
        <ul className="owed-by">{split.map((g) => <li key={g.name ?? ""}><span>{g.name ?? L("बिना नाम", "No name")}</span><b className="num">{R(g.paise)}</b></li>)}</ul></div> : null}
    </div></div>
  </>;
}

function Detail({ b, ...p }: ScreenProps & { readonly b: Batch }) {
  const { lang, L } = useL();
  const t = totalsOf(b), hist: Record<string, (v?: number) => string> = {
    made: () => L("बनाया", "Created"), paid: (v) => L(`${R(v)} मिले`, `${R(v)} received`), rej: (v) => L(`${v} पीस रिजेक्ट`, `${v} pcs rejected`), chg: () => L("बदला", "Changed"),
  };
  const hear = () => p.actions.announce(L(`बैच ${b.id}`, `Batch ${b.id}`), L(`बैच ${b.id}: ${b.pieces} पीस, ${R(b.ratePaise)} हर पीस, कुल ${R(t?.grossPaise)}। ${R(b.receivedPaise)} मिले। ${R(t?.remainingPaise)} बाकी।`, `Batch ${b.id}: ${b.pieces} pieces at ${R(b.ratePaise)}, total ${R(t?.grossPaise)}. ${R(b.receivedPaise)} received. ${R(t?.remainingPaise)} due.`));
  return <>
    <Receipt v={b} title={L(`बैच ${b.id}`, `Batch ${b.id}`)} chip="saved" date={dl(dayKey(b.createdAt), lang)} typed={b.source === "typed"} sample={p.view.sampleIds.includes(b.id)} />
    <div className="qa"><button type="button" className="btn sec" onClick={hear}><Ic n="spk" s={20} />{L("सुनें", "Hear")}</button>
      <button type="button" className="btn sec" onClick={() => { p.actions.selectBatch(b.id); p.actions.explain(); }}><Ic n="calc" s={20} />{L("समझाओ", "Explain")}</button>
      <button type="button" className="btn pri ptt" {...pttProps(p.actions, () => p.actions.selectBatch(b.id))} aria-label={L("इसमें बोलें — दबाए रखकर बोलिए", "Update by voice — hold and speak")}><Ic n="mic" s={20} />{p.view.listening ? L("बोलिए…", "Speak…") : L("इसमें बोलें", "Update by voice")}</button></div>
    <div className="sec-h"><h2>{L("बदलाव", "Changes")}</h2></div>
    <div className="lc">{changesOf(b).map((c, i) => <div className="hist" key={i}><span>{hist[c.kind]!(c.value)}</span><span>{dl(c.day, lang)}</span></div>)}</div>
    <ShareBatch view={p.view} actions={p.actions} batch={b} />
  </>;
}

function Work(p: ScreenProps & { readonly detail: boolean }) {
  const { lang, L } = useL();
  const [tab, setTab] = useState<"batches" | "activity">("batches"), [filter, setFilter] = useState<"all" | "due" | "done">("all");
  const [wide, setWide] = useState(() => typeof innerWidth === "number" && innerWidth >= 1280);
  useEffect(() => { const f = () => setWide(innerWidth >= 1280); addEventListener("resize", f); return () => removeEventListener("resize", f); }, []);
  const bs = batchesOf(p.view), sel = bs.find((b) => b.id === p.selected);
  if (p.detail && sel && !wide) return <><div className="whead"><button type="button" className="ibtn b" aria-label={L("वापस", "Back")} onClick={() => p.go("work")}><Ic n="back" /></button><h1>{L("बैच", "Batch")} {sel.id}</h1></div><Detail {...p} b={sel} /></>;
  const list = [...bs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).filter((b) => { const d = totalsOf(b)?.remainingPaise; return filter === "all" || (filter === "due" ? (d ?? 0) > 0 : d === 0); });
  const kinds = { out: "up", pay: "got", rj: "rej", in: "down" } as const;
  let lastDay = "";
  const feed = events(bs, p.view.stockRecords).flatMap((e, i) => {
    const rows: ReactNode[] = [];
    if (e.day !== lastDay) { lastDay = e.day; const d = daysBetween(e.day, today()); rows.push(<div className="day" key={`d${i}`}>{d === 0 ? L("आज", "Today") : d === 1 ? L("कल", "Yesterday") : dl(e.day, lang)}</div>); }
    const [title, sub, amt, cls] = e.kind === "out" ? [L(`बैच ${e.batchId} दिया`, `Handed over batch ${e.batchId}`), `${L(`${e.pieces} पीस`, `${e.pieces} pcs`)} · ${R(e.rate)}/${L("पीस", "pc")}`, R(e.paise), ""]
      : e.kind === "pay" ? [L("पैसे मिले", "Money received"), L(`बैच ${e.batchId}`, `Batch ${e.batchId}`), `+${R(e.paise)}`, "plus"]
      : e.kind === "rj" ? [L("रिजेक्ट", "Rejected"), L(`बैच ${e.batchId} · पैसे नहीं काटे`, `Batch ${e.batchId} · nothing deducted`), L(`${e.pieces} पीस`, `${e.pieces} pcs`), ""]
      : [L("माल आया", "Stock came in"), L("सेठ से", "From the agent"), L(`${e.pieces} पीस`, `${e.pieces} pcs`), ""];
    rows.push(<div className="li" key={`e${i}`}><span className={`ic ei ${e.kind}`}><Ic n={kinds[e.kind]} s={20} /></span><span className="m"><b>{title}</b><span>{sub}</span></span><span className={`a ${cls}`}>{amt}</span></div>);
    return rows;
  });
  return <><div className="whead"><h1>{L("पुराना काम", "Work history")}</h1></div><div className="split"><div>
    <div className="seg" role="group"><button type="button" aria-pressed={tab === "batches"} onClick={() => setTab("batches")}>{L("बैच", "Batches")}</button><button type="button" aria-pressed={tab === "activity"} onClick={() => setTab("activity")}>{L("सारी गतिविधि", "All activity")}</button></div>
    {tab === "activity" ? <div className="lc">{feed.length ? feed : <div className="li">{L("अभी कुछ नहीं।", "Nothing yet.")}</div>}</div> : <>
      <div className="filters">{([["all", L("सब", "All")], ["due", L("बाकी है", "Due")], ["done", L("पूरा मिला", "Paid")]] as const).map(([k, l]) => <button type="button" key={k} className="fl" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}</div>
      <div className="lc">{list.length ? list.map((b) => <RecRow key={b.id} b={b} view={p.view} onPick={p.pick} pressed={p.selected === b.id} />) : <div className="li">{L("कोई बैच नहीं।", "No batches.")}</div>}</div></>}
  </div>{wide ? <div>{sel ? <Detail {...p} b={sel} /> : <div className="card pad" style={{ color: "var(--ink2)" }}>{L("कोई बैच चुनें, या बोलें “बैच तीन का कितना बाकी है?”", "Pick a batch, or say “Batch teen ka kitna baaki hai?”")}</div>}</div> : null}</div></>;
}

function Stock(p: ScreenProps) {
  const { lang, L } = useL();
  const bs = batchesOf(p.view), st = stockStats(bs, p.view.stockRecords);
  const ev = [...p.view.stockRecords.map((s) => ({ day: dayKey(s.createdAt), kind: "in" as const, title: L("माल आया", "Stock in"), pcs: s.pieces })),
    ...st.given.map((b) => ({ day: dayKey(b.createdAt), kind: "out" as const, title: L(`बैच ${b.id} में दिया`, `Given in batch ${b.id}`), pcs: b.pieces }))].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  return <>
    <div className="whead"><h1>{L("माल", "Stock")}</h1><button type="button" className="ibtn b" aria-label={L("सुनें", "Hear")}
      onClick={() => p.actions.announce(L("माल", "Stock"), L(`आपके हिसाब से अभी ${Math.max(st.left, 0)} पीस माल आपके पास है।`, `By your account you have ${Math.max(st.left, 0)} pieces of stock now.`))}><Ic n="spk" /></button></div>
    <div className="grid2"><div>
      <div className="card pad"><div className="k-lbl">{L("अभी आपके पास", "With you now")}</div><div className="k-big num">{Math.max(st.left, 0)} <span style={{ fontSize: 18, fontWeight: 500, color: "var(--ink2)" }}>{L("पीस", "pieces")}</span></div>
        <div className="k-sub">{st.track ? L(`${dl(st.track, lang)} से गिनती · आपके बताए हिसाब से`, `Counting since ${dl(st.track, lang)} · by your account`) : L("अभी कोई माल नहीं लिखा", "No stock recorded yet")}</div></div>
      <div className="card stats" style={{ "--n": 2, marginTop: 12 } as CSSProperties}><div><span className="l">{L("आए", "Came in")}</span><span className="v num">{st.inPcs}</span><span className="s">{L("पीस", "pieces")}</span></div>
        <div><span className="l">{L("दिए", "Handed over")}</span><span className="v num">{st.outPcs}</span><span className="s">{L("पीस", "pieces")}</span></div></div>
      <div className="qa"><button type="button" className="btn pri" onClick={p.openStockKeypad}><Ic n="down" s={20} />{L("माल आया", "Stock came in")}</button>
        <button type="button" className="btn sec ptt" {...pttProps(p.actions)} aria-label={L("काम दिया — दबाए रखकर बोलिए", "Work given — hold and speak")}><Ic n="up" s={20} />{L("काम दिया", "Work given")}</button></div>
      {st.left < 0 ? <div className="note"><span><Ic n="rej" s={20} /></span><p>{L(`दिए गए पीस आए हुए से ${-st.left} ज़्यादा हैं। क्या कोई माल लिखना रह गया?`, `You handed over ${-st.left} more pieces than came in. Did you miss recording some stock?`)}</p></div> : null}
      <p className="hint">{L("माल का हिसाब पैसों से अलग है। आए हुए पीस से कमाई नहीं जुड़ती।", "Stock is kept separate from money. Incoming pieces add no earnings.")}</p></div>
    <div><div className="sec-h" style={{ marginTop: 0 }}><h2>{L("आना-जाना", "In and out")}</h2></div><div className="lc">
      {ev.length ? ev.map((e, i) => <div className="li" key={i}><span className={`ic ei ${e.kind}`}><Ic n={e.kind === "in" ? "down" : "up"} s={20} /></span><span className="m"><b>{e.title}</b><span>{dl(e.day, lang)}</span></span><span className="a">{e.kind === "in" ? "+" : "−"}{L(`${e.pcs} पीस`, `${e.pcs} pcs`)}</span></div>)
        : <div className="li" style={{ color: "var(--ink2)" }}>{L("“माल आया” दबाकर पहली बार आया माल लिखिए।", "Press “Stock came in” to record the first stock.")}</div>}</div></div></div>
  </>;
}

function Help(p: ScreenProps) {
  const { lang, L } = useL();
  const ex = ["create", "corr7", "haan", "pay3", "aaye", "weekq"]; // the design's list; every one of them works
  return <>
    <div className="whead">{p.desk ? null : <button type="button" className="ibtn b" aria-label={L("वापस", "Back")} onClick={() => p.go("today")}><Ic n="back" /></button>}<h1>{L("मदद और सेटिंग", "Help & settings")}</h1></div>
    <div className="grid2"><div>
      <div className="card panel"><div className="langrow"><span><b style={{ color: "var(--ink)" }}>{L("भाषा", "Language")}</b><br />{L("ऐप और पढ़कर सुनाने की आवाज़", "App text and read-back voice")}</span>{p.langToggle}</div></div>
      <div className="card panel" style={{ marginTop: 12 }}><h2>{L("आप ये बोल सकती हैं", "Things you can say")}</h2><ul className="say">{ex.map((id) => <li key={id}>“{phText(id, lang)}”{phSub(id, lang) ? <span style={{ color: "var(--ink2)" }}> — {phSub(id, lang)}</span> : null}</li>)}</ul></div>
      <p className="hint">{L("यह आपका अपना हिसाब है, आपके बताए हुए। यह सिर्फ़ इसी डिवाइस पर है — भुगतान या कानूनी सबूत नहीं। फ़ोन बदलने के लिए बैकअप फ़ाइल बनाइए।", "This is your own account, as you told it. It stays on this device only — not proof of payment or a legal record. Make a backup file to move phones.")}</p>
      <p className="privacy">{L("आपकी आवाज़ ब्राउज़र की स्पीच सर्विस को जा सकती है, और जवाब नेटवर्क वॉइस से बोले जा सकते हैं, इसलिए बोले गए हिसाब की संख्याएँ फ़ोन से बाहर जा सकती हैं। सेव किया हिसाब सिर्फ़ इस फ़ोन के ब्राउज़र में रहता है — कोई अकाउंट या एन्क्रिप्शन नहीं।", "Your voice may go to the browser's speech service and replies may use a network voice, so spoken figures can leave the phone. Saved records stay only in this phone's browser — no account, no encryption.")}</p>
    </div><div className="extras" style={{ marginTop: 0 }}>
      <Backup actions={p.actions} />
      {p.demo ? <><SampleHisaab view={p.view} actions={p.actions} />
        <div className="card panel"><h2>{L("डेमो स्विच", "Demo switches")}</h2>
          {([["fail_before_write", L("सेव फ़ेल — लिखने से पहले", "Save fails — before write")], ["ack_lost_after_write", L("सेव के बाद पुष्टि खो गई", "Acknowledgement lost after write")]] as const).map(([k, l]) =>
            <label className="tg" key={k}><span>{l}</span><input className="sw" type="checkbox" checked={p.view.simulation === k} disabled={p.view.model.pendingOperation !== null}
              onChange={(e) => p.actions.setSimulation(e.currentTarget.checked ? k : "none")} /></label>)}
          <p className="hint" style={{ marginTop: 4 }}>{L("सिर्फ़ डेमो के लिए। ये कोई आंकड़ा या असली भुगतान नहीं बदलते।", "For the demo only. They never change a figure or record a real payment.")}</p></div></> : null}
    </div></div>
  </>;
}

export function Workspace(p: ScreenProps & { readonly screen: Screen }) {
  const [entered, setEntered] = useState(p.screen);
  useEffect(() => setEntered(p.screen), [p.screen]);
  const body = p.screen === "today" ? <Today {...p} /> : p.screen === "money" ? <Money {...p} /> : p.screen === "stock" ? <Stock {...p} />
    : p.screen === "help" ? <Help {...p} /> : <Work {...p} detail={p.screen === "detail"} />;
  return <div className={`page${entered === p.screen ? " enter" : ""}`} data-v={p.screen}>{body}</div>;
}

export function Sidebar({ screen, go, langToggle }: { readonly screen: Screen; readonly go: (s: Screen) => void; readonly langToggle: ReactNode }) {
  const { lang, L } = useL();
  const nav: readonly [Screen, string, string][] = [["today", "home", L("आज", "Today")], ["money", "chart", L("हिसाब", "Money")], ["work", "list", L("पुराना काम", "Work history")], ["stock", "box", L("माल", "Stock")], ["help", "help", L("मदद", "Help")]];
  return <aside className="side" aria-label={L("मुख्य", "Main")}>
    <div className="brand"><span className="mark" aria-hidden="true" /><span>{L("काम का हिसाब", "KaamKaHisab")}</span></div>
    <div>{nav.map(([v, i, l]) => <button type="button" key={v} className="snav" aria-current={screen === v || (v === "work" && screen === "detail") ? "page" : undefined} onClick={() => go(v)}><Ic n={i} />{l}</button>)}</div>
    <div className="sfoot"><div className="sdate">{dateLine(new Date(), lang)}</div>{langToggle}
      <p className="snote">{L("हिसाब सिर्फ़ इसी डिवाइस पर रहता है। फ़ोन बदलने के लिए मदद में बैकअप बनाइए।", "Records stay on this device only. Make a backup in Help to move phones.")}</p></div>
  </aside>;
}
