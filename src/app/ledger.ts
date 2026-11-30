// Lane A: the figures the Money, Work and Stock screens show, computed only from saved records.
// Every amount comes from the money lane's calculate(); a batch that doesn't calculate is never
// added (it shows "—"). Payment dates come from each batch's verified history.
import type { Batch } from "../contract";
import { calculate } from "../money";
import type { StockRecord } from "../store/stock";
import { addDays, dayKey } from "./ui-kit";

export interface Totals { readonly grossPaise: number; readonly remainingPaise: number }
export function totalsOf(b: Batch): Totals | null {
  const r = calculate(b);
  return r.status === "VALID" ? r.totals : null;
}

/** Money received on a batch, with the day it was recorded. */
export interface Payment { readonly day: string; readonly paise: number; readonly batchId: string }
export function paymentsOf(b: Batch): Payment[] {
  const out: Payment[] = [];
  for (const h of b.history) {
    const before = h.before?.receivedPaise ?? 0, delta = h.after.receivedPaise - before;
    if (delta > 0 && Number.isSafeInteger(delta)) out.push({ day: dayKey(h.time), paise: delta, batchId: b.id });
  }
  return out;
}

/** Exact sums: once a sum leaves the exact integer range it is null ("—"), never a wrong figure. */
export type Sum = number | null;
const safeAdd = (a: Sum, b: number): Sum => (a !== null && Number.isSafeInteger(a + b) ? a + b : null);

export function dueBatches(batches: readonly Batch[]): { readonly batch: Batch; readonly due: number }[] {
  return batches.map((batch) => ({ batch, due: totalsOf(batch)?.remainingPaise ?? 0 })).filter((x) => x.due > 0)
    .sort((a, b) => a.batch.createdAt.localeCompare(b.batch.createdAt));
}

export function lastDays(batches: readonly Batch[], today: string, days = 7) {
  const from = addDays(today, -(days - 1)), inRange = (d: string) => d >= from && d <= today;
  let earn: Sum = 0, recv: Sum = 0, np = 0, pcs = 0, n = 0;
  for (const b of batches) {
    const t = totalsOf(b);
    if (inRange(dayKey(b.createdAt))) { n += 1; pcs += b.pieces; if (t) earn = safeAdd(earn, t.grossPaise); }
    for (const p of paymentsOf(b)) if (inRange(p.day)) { np += 1; recv = safeAdd(recv, p.paise); }
  }
  return { earn, recv, np, pcs, n };
}

/** Six weeks, Monday to Sunday, ending with this week. */
export function weekStats(batches: readonly Batch[], today: string) {
  const d = new Date(`${today}T00:00:00Z`), monday = addDays(today, -((d.getUTCDay() + 6) % 7));
  return [5, 4, 3, 2, 1, 0].map((k) => {
    const ws = addDays(monday, -7 * k), we = addDays(ws, 6), inRange = (x: string) => x >= ws && x <= we;
    let earn: Sum = 0, recv: Sum = 0, pcs = 0;
    for (const b of batches) {
      if (inRange(dayKey(b.createdAt))) { pcs += b.pieces; earn = safeAdd(earn, totalsOf(b)?.grossPaise ?? 0); }
      for (const p of paymentsOf(b)) if (inRange(p.day)) recv = safeAdd(recv, p.paise);
    }
    return { ws, we, earn, recv, pcs };
  });
}

export function monthStats(batches: readonly Batch[], today: string) {
  const month = today.slice(0, 7);
  let earn: Sum = 0, recv: Sum = 0, all: Sum = 0, allRecv: Sum = 0, pcs = 0, validPcs = 0, rej = 0;
  for (const b of batches) {
    const t = totalsOf(b);
    pcs += b.pieces; rej += b.rejectedCount;
    if (t) { all = safeAdd(all, t.grossPaise); allRecv = safeAdd(allRecv, b.receivedPaise); validPcs += b.pieces; }
    if (dayKey(b.createdAt).slice(0, 7) === month && t) earn = safeAdd(earn, t.grossPaise);
    for (const p of paymentsOf(b)) if (p.day.slice(0, 7) === month) recv = safeAdd(recv, p.paise);
  }
  return { earn, recv, pct: all && allRecv !== null ? Math.min(100, Math.round((allRecv / all) * 100)) : 0, avgRate: all !== null && validPcs ? Math.round(all / validPcs) : null, pcs, rej };
}

export function stockStats(batches: readonly Batch[], stock: readonly StockRecord[]) {
  const track = stock.length ? dayKey(stock[0]!.createdAt) : null;
  const inPcs = stock.reduce((a, s) => a + s.pieces, 0);
  const given = track ? batches.filter((b) => dayKey(b.createdAt) >= track) : [];
  const outPcs = given.reduce((a, b) => a + b.pieces, 0);
  return { track, inPcs, outPcs, left: inPcs - outPcs, given };
}

export type EventKind = "out" | "pay" | "rj" | "in";
export interface LedgerEvent { readonly day: string; readonly kind: EventKind; readonly batchId?: string; readonly pieces?: number; readonly paise?: number; readonly rate?: number }
/** Everything that happened, newest first: work handed over, money received, rejects, stock in. */
export function events(batches: readonly Batch[], stock: readonly StockRecord[]): LedgerEvent[] {
  const out: LedgerEvent[] = [];
  for (const b of batches) {
    out.push({ day: dayKey(b.createdAt), kind: "out", batchId: b.id, pieces: b.pieces, rate: b.ratePaise, paise: totalsOf(b)?.grossPaise });
    for (const p of paymentsOf(b)) out.push({ day: p.day, kind: "pay", batchId: b.id, paise: p.paise });
    if (b.rejectedCount) out.push({ day: dayKey(b.createdAt), kind: "rj", batchId: b.id, pieces: b.rejectedCount });
  }
  for (const s of stock) out.push({ day: dayKey(s.createdAt), kind: "in", pieces: s.pieces });
  return out.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
}

/** A batch's verified history, newest first, as the design's "Changes" rows. */
export function changesOf(b: Batch): { readonly day: string; readonly kind: "made" | "paid" | "rej" | "chg"; readonly value?: number }[] {
  return b.history.map((h) => {
    const day = dayKey(h.time), before = h.before;
    if (h.kind === "create") return { day, kind: "made" as const };
    if (h.kind === "add_payment") return { day, kind: "paid" as const, value: h.after.receivedPaise - (before?.receivedPaise ?? 0) };
    if (h.kind === "set_rejected") return { day, kind: "rej" as const, value: h.after.rejectedCount };
    return { day, kind: "chg" as const };
  }).reverse();
}
