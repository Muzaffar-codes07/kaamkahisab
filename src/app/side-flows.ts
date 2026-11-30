// Lane A flows beside the money workflow: the screen language, spoken notices (summaries the
// screens read aloud) and stock (माल) entries. Stock follows the same consent rule as money:
// read back, then an explicit "हाँ" (button or voice), then a verified write. It never touches a
// batch or a total. Plain TypeScript; the runtime wires it in.
import type { ParseResult } from "../contract";
import type { AddStockResult } from "../store/stock";
import { formatPaise } from "./keypad";
import { lastDays, stockStats } from "./ledger";
import type { AppView, Lang, StockFlow } from "./runtime-types";
import { dayKey } from "./ui-kit";

export interface SideFlowContext {
  readonly view: () => AppView;
  readonly update: (patch: Partial<AppView>) => void;
  /** Speaks after anything already queued: "cut" when a newer turn interrupted it, "novoice" when
   * there is no voice to speak with (she then confirms from the screen). */
  readonly speak: (text: string) => Promise<"spoken" | "novoice" | "cut">;
  /** True while the workflow is reading back or saving: no side flow may start then. */
  readonly busy: () => boolean;
  /** True while a money save or read-back is unresolved: a stock entry may not start then. */
  readonly stockBlocked: () => boolean;
  /** Stops what the app is saying now (a newer action takes over). */
  readonly interrupt: () => void;
  /** Discards an open workflow draft without its spoken "nothing saved" (the entry became stock). */
  readonly dropDraftQuietly: () => void;
  readonly addStock?: (pieces: number, source: "voice" | "typed", opId: string) => AddStockResult;
  readonly refresh: () => void;
  readonly newId: () => string;
}

const T = (lang: Lang, hi: string, en: string) => (lang === "en" ? en : hi);
const MAX_STOCK_PIECES = 1_000_000; // the stock store's own limit

export function stockReadbackText(lang: Lang, pieces: number): string {
  return T(lang, `${pieces} पीस माल आया। इससे कमाई नहीं जुड़ेगी। सही है?`, `${pieces} pieces of stock came in. This adds no earnings. Is that right?`);
}

export function createSideFlows(ctx: SideFlowContext) {
  const lang = () => ctx.view().lang;
  const set = (stock: StockFlow) => ctx.update({ stock });
  let turn = 0;

  function announce(head: string, text: string): void {
    if (ctx.busy()) return;
    ctx.update({ notice: { head, text } });
    void ctx.speak(text);
  }

  /** Reads the entry back; consent opens only if that read-back was not cut off. */
  function readBack(entry: { pieces: number; source: "voice" | "typed"; opId: string }): void {
    const mine = ++turn;
    set({ status: "readback", ...entry, reduced: false });
    void ctx.speak(stockReadbackText(lang(), entry.pieces)).then((result) => {
      const s = ctx.view().stock;
      if (mine !== turn || s.status !== "readback") return;
      if (result === "cut") { set({ status: "idle" }); return; } // a newer action took over
      set({ ...s, status: "confirm", reduced: result === "novoice" });
    });
  }

  function startStock(pieces: number, source: "voice" | "typed"): void {
    if (ctx.stockBlocked() || !Number.isSafeInteger(pieces) || pieces <= 0) return;
    if (pieces > MAX_STOCK_PIECES) {
      announce(T(lang(), "इतने पीस एक बार में नहीं लिखे जा सकते", "Too many pieces at once"), T(lang(), "दस लाख से ज़्यादा पीस एक बार में नहीं लिखे जा सकते।", "More than ten lakh pieces can't be recorded at once."));
      return;
    }
    ctx.interrupt();
    if (ctx.view().model.draft) ctx.dropDraftQuietly();
    readBack({ pieces, source, opId: ctx.newId() });
  }

  /** After a failed save the entry is read back again before any new "हाँ" (same operation id). */
  function retryStock(): void {
    const s = ctx.view().stock;
    if (s.status === "failed") readBack({ pieces: s.pieces, source: s.source, opId: s.opId });
  }

  function confirmStock(): void {
    const s = ctx.view().stock;
    if (s.status !== "confirm") return; // consent only after a completed read-back
    set({ ...s, status: "saving" });
    let result: AddStockResult = { status: "UNAVAILABLE", reason: "Stock is not available here." };
    try { if (ctx.addStock) result = ctx.addStock(s.pieces, s.source, s.opId); } catch { /* reported as not saved */ }
    if (result.status === "SAVED") {
      set({ ...s, status: "saved" });
      ctx.refresh();
      void ctx.speak(T(lang(), "माल में जुड़ गया।", "Added to stock."));
    } else {
      set({ ...s, status: "failed" });
      void ctx.speak(T(lang(), "सेव नहीं हुआ।", "Not saved."));
    }
  }

  function cancelStock(): void {
    const s = ctx.view().stock;
    if (s.status === "idle" || s.status === "saving") return;
    turn += 1;
    set({ status: "idle" });
    if (s.status !== "saved") announce(T(lang(), "कुछ सेव नहीं हुआ", "Nothing was saved"), T(lang(), "कुछ सेव नहीं हुआ।", "Nothing was saved."));
  }

  /** "माल कितना बचा है?" and "इस हफ़्ते कितना कमाया?": answered from saved records, read aloud. */
  function summaryQuestion(text: string): boolean {
    const t = text.normalize("NFC").toLowerCase();
    const v = ctx.view(), L = (hi: string, en: string) => T(lang(), hi, en);
    const readable = v.batches?.status === "READABLE", batches = readable && v.batches?.status === "READABLE" ? v.batches.batches : [];
    if (/(माल|स्टॉक|maal|stock)/.test(t) && /(कितना|कितने|बचा|बचे|पास|बाकी|kitna|kitne|bacha|bache|paas|left)/.test(t)) {
      if (!readable) { announce(L("माल", "Stock"), L("हिसाब पढ़ा नहीं जा सका, इसलिए माल अभी नहीं बता सकते।", "The records couldn't be read, so stock can't be told now.")); return true; }
      const left = Math.max(stockStats(batches, v.stockRecords).left, 0);
      announce(L("माल", "Stock"), L(`आपके हिसाब से अभी ${left} पीस माल आपके पास है।`, `By your account you have ${left} pieces of stock now.`));
      return true;
    }
    if (/(हफ़्ते|हफ्ते|हफ़्ता|हफ्ता|सात दिन|7 दिन|hafte|hafta|week)/.test(t) && /(कमा|मिले|मिला|kama|mile|mila|earn)/.test(t)) {
      if (!readable) { announce(L("पिछले 7 दिन", "Last 7 days"), L("हिसाब पढ़ा नहीं जा सका, इसलिए कमाई अभी नहीं बता सकते।", "The records couldn't be read, so earnings can't be told now.")); return true; }
      const w = lastDays(batches, dayKey(new Date()));
      announce(L("पिछले 7 दिन", "Last 7 days"), L(`पिछले 7 दिन में आपके हिसाब से ${formatPaise(w.earn)} की कमाई, ${formatPaise(w.recv)} मिले।`, `In the last 7 days, by your account, you earned ${formatPaise(w.earn)} and received ${formatPaise(w.recv)}.`));
      return true;
    }
    return false;
  }

  /** Voice while a stock entry is open, and the summary questions. True when used here. */
  function intercept(parsed: ParseResult, text = ""): boolean {
    const s = ctx.view().stock, m = ctx.view().model;
    if (s.status === "confirm" || s.status === "failed") {
      if (parsed.kind === "confirm") { if (s.status === "failed") retryStock(); else confirmStock(); return true; }
      if (parsed.kind === "cancel") { cancelStock(); return true; }
      if (parsed.kind === "replay") { readBack({ pieces: s.pieces, source: s.source, opId: s.opId }); return true; }
      turn += 1; set({ status: "idle" }); // anything else: the stock entry is dropped, the workflow answers
      return false;
    }
    // "ये पीस आपने दिए, या आपको मिले?" answered "मिले/आए": that is stock now, not "not supported".
    const pieces = m.draft?.values.pieces;
    if (parsed.kind === "incoming_not_supported" && m.requestedField === "pieces" && typeof pieces === "number") {
      startStock(pieces, "voice");
      return true;
    }
    // Only what the money parser didn't understand can be a summary question: never a money command.
    return parsed.kind === "not_understood" && !m.draft && summaryQuestion(text);
  }

  return {
    setLang: (next: Lang) => { if (next === "hi" || next === "en") ctx.update({ lang: next }); },
    announce, clearNotice: () => ctx.update({ notice: null }),
    startStock, confirmStock, retryStock, cancelStock, intercept,
    /** A newer workflow turn replaces an open stock entry (it was never confirmed). */
    dropStock: () => { const st = ctx.view().stock.status; if (st === "readback" || st === "confirm" || st === "failed") { turn += 1; set({ status: "idle" }); } },
    closeStock: () => { if (ctx.view().stock.status === "saved") set({ status: "idle" }); },
  };
}
