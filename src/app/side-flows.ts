// Lane A flows beside the money workflow: the screen language, spoken notices (summaries the
// screens read aloud) and stock (माल) entries. Stock follows the same consent rule as money:
// read back, then an explicit "हाँ" (button or voice), then a verified write. It never touches a
// batch or a total. Plain TypeScript; the runtime wires it in.
import type { ParseResult } from "../contract";
import type { AddStockResult } from "../store/stock";
import type { AppView, Lang, StockFlow } from "./runtime-types";

export interface SideFlowContext {
  readonly view: () => AppView;
  readonly update: (patch: Partial<AppView>) => void;
  /** Speaks after anything already queued; false when it couldn't be spoken. */
  readonly speak: (text: string) => Promise<boolean>;
  /** True while the workflow is reading back or saving: no side flow may start then. */
  readonly busy: () => boolean;
  /** Discards an open workflow draft without its spoken "nothing saved" (the entry became stock). */
  readonly dropDraftQuietly: () => void;
  readonly addStock?: (pieces: number, source: "voice" | "typed", opId: string) => AddStockResult;
  readonly refresh: () => void;
  readonly newId: () => string;
}

const T = (lang: Lang, hi: string, en: string) => (lang === "en" ? en : hi);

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

  function startStock(pieces: number, source: "voice" | "typed"): void {
    if (ctx.busy() || !Number.isSafeInteger(pieces) || pieces <= 0) return;
    if (ctx.view().model.draft) ctx.dropDraftQuietly();
    const mine = ++turn, opId = ctx.newId();
    set({ status: "readback", pieces, source, opId, reduced: false });
    void ctx.speak(stockReadbackText(lang(), pieces)).then((spoken) => {
      const s = ctx.view().stock;
      if (mine === turn && s.status === "readback") set({ ...s, status: "confirm", reduced: !spoken });
    });
  }

  function confirmStock(): void {
    const s = ctx.view().stock;
    if (s.status !== "confirm" && s.status !== "failed") return; // consent only after the read-back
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

  /** Voice while a stock entry is open. True when the stock flow used the result. */
  function intercept(parsed: ParseResult): boolean {
    const s = ctx.view().stock, m = ctx.view().model;
    if (s.status === "confirm" || s.status === "failed") {
      if (parsed.kind === "confirm") { confirmStock(); return true; }
      if (parsed.kind === "cancel") { cancelStock(); return true; }
      turn += 1; set({ status: "idle" }); // anything else: the stock entry is dropped, the workflow answers
      return false;
    }
    // "ये पीस आपने दिए, या आपको मिले?" answered "मिले/आए": that is stock now, not "not supported".
    const pieces = m.draft?.values.pieces;
    if (parsed.kind === "incoming_not_supported" && m.requestedField === "pieces" && typeof pieces === "number") {
      startStock(pieces, "voice");
      return true;
    }
    return false;
  }

  return {
    setLang: (next: Lang) => { if (next === "hi" || next === "en") ctx.update({ lang: next }); },
    announce, clearNotice: () => ctx.update({ notice: null }),
    startStock, confirmStock, cancelStock, intercept,
    closeStock: () => { if (ctx.view().stock.status === "saved") set({ status: "idle" }); },
  };
}
