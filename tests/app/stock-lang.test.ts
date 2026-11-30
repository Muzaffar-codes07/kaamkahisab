// Stock entries and the English language, through the real runtime with test stand-ins.
import { describe, expect, it, vi } from "vitest";
import type { ParseContext, ParseResult } from "../../src/contract";
import type { AddStockResult, StockRecord } from "../../src/store/stock";
import { FakeSpeech, fakeParse, heard, makeRuntime } from "./fakes";

function stockPorts() {
  const records: StockRecord[] = [];
  const addStock = vi.fn((pieces: number, source: "voice" | "typed", opId: string): AddStockResult => {
    const rec = { id: String(records.length + 1), opId, pieces, source, createdAt: "2026-11-30T09:00:00.000Z" };
    records.push(rec); return { status: "SAVED", record: rec };
  });
  return { records, addStock, listStock: () => [...records] };
}
describe("stock: read back, explicit 'हाँ', then a verified write", () => {
  it("consent opens only after the read-back is spoken; then the record is written once", async () => {
    const speech = new FakeSpeech(); speech.outcome = "hold";
    const s = stockPorts();
    const base = makeRuntime({ speech });
    const { runtime } = makeRuntime({ speech, store: { ...baseStore(base), listStock: s.listStock, addStock: s.addStock } });
    runtime.actions.startStock(60, "typed");
    expect(runtime.view().stock).toMatchObject({ status: "readback", pieces: 60 });
    runtime.actions.confirmStock();
    expect(s.addStock).not.toHaveBeenCalled(); // no "हाँ" before the read-back finishes
    await Promise.resolve(); speech.outcome = "resolve"; speech.finish(); await runtime.idle();
    expect(speech.spoken.at(-1)).toContain("60 पीस माल आया");
    expect(runtime.view().stock.status).toBe("confirm");
    runtime.actions.confirmStock(); await runtime.idle();
    expect(s.addStock).toHaveBeenCalledOnce();
    expect(runtime.view().stock.status).toBe("saved");
    expect(runtime.view().stockRecords).toHaveLength(1);
    runtime.actions.closeStock();
    expect(runtime.view().stock.status).toBe("idle");
  });
  it("a spoken 'हाँ' confirms the open stock entry; 'रहने दो' discards it", async () => {
    const s = stockPorts();
    const base = makeRuntime();
    const { runtime } = makeRuntime({ store: { ...baseStore(base), listStock: s.listStock, addStock: s.addStock } });
    runtime.actions.startStock(50, "typed"); await runtime.idle();
    runtime.dispatch(heard("haan", 0, "v1")); await runtime.idle();
    expect(s.addStock).toHaveBeenCalledWith(50, "typed", expect.any(String));
    runtime.actions.closeStock();
    runtime.actions.startStock(10, "typed"); await runtime.idle();
    runtime.dispatch(heard("rehne do", 0, "v2")); await runtime.idle();
    expect(runtime.view().stock.status).toBe("idle"); expect(s.addStock).toHaveBeenCalledOnce();
  });
  it("'बीस पीस आए' answered 'मिले' becomes a stock entry, and the money draft is dropped without 'nothing saved'", async () => {
    const parse = (w: string, c: ParseContext): ParseResult => w === "aaye" ? { kind: "incoming_or_handed_over", fields: { pieces: 20 } }
      : w === "mile" ? { kind: "incoming_not_supported" } : fakeParse(w, c);
    const s = stockPorts();
    const base = makeRuntime();
    const { runtime, speech } = makeRuntime({ parse, store: { ...baseStore(base), listStock: s.listStock, addStock: s.addStock } });
    runtime.dispatch(heard("aaye", 0, "a1")); await runtime.idle();
    expect(runtime.view().model.requestedField).toBe("pieces");
    runtime.dispatch(heard("mile", 0, "a2")); await runtime.idle();
    expect(runtime.view().model.draft).toBeNull();
    expect(runtime.view().stock).toMatchObject({ status: "confirm", pieces: 20, source: "voice" });
    expect(speech.spoken.some((t) => t.startsWith("cancelled"))).toBe(false);
  });
});

describe("stock: review fixes", () => {
  it("a read-back cut off by a newer answer can't be confirmed; the entry is dropped", async () => {
    const speech = new FakeSpeech(); speech.outcome = "hold";
    const s = stockPorts(), base = makeRuntime({ speech });
    const { runtime } = makeRuntime({ speech, store: { ...baseStore(base), listStock: s.listStock, addStock: s.addStock } });
    runtime.actions.startStock(60, "typed"); await Promise.resolve();
    speech.outcome = "resolve";
    runtime.actions.queryTotal(); await runtime.idle();
    expect(runtime.view().stock.status).toBe("idle");
    runtime.actions.confirmStock();
    expect(s.addStock).not.toHaveBeenCalled();
  });
  it("after a failed save, the entry is read back again before a new 'हाँ' can write it", async () => {
    let fail = true;
    const s = stockPorts(), base = makeRuntime();
    const addStock = vi.fn((p: number, src: "voice" | "typed", op: string): AddStockResult => (fail ? { status: "UNAVAILABLE", reason: "test" } : s.addStock(p, src, op)));
    const { runtime, speech } = makeRuntime({ store: { ...baseStore(base), listStock: s.listStock, addStock } });
    runtime.actions.startStock(30, "typed"); await runtime.idle();
    runtime.actions.confirmStock(); await runtime.idle();
    expect(runtime.view().stock.status).toBe("failed");
    runtime.actions.confirmStock(); expect(addStock).toHaveBeenCalledOnce(); // no write straight from "failed"
    fail = false; runtime.actions.retryStock(); await runtime.idle();
    expect(speech.spoken.filter((t) => t.includes("30 पीस माल आया"))).toHaveLength(2);
    runtime.actions.confirmStock(); await runtime.idle();
    expect(runtime.view().stock.status).toBe("saved");
    expect(addStock.mock.calls[1]?.[2]).toBe(addStock.mock.calls[0]?.[2]); // the same operation id
  });
  it("more pieces than the store accepts are refused before any read-back", () => {
    const { runtime } = makeRuntime();
    runtime.actions.startStock(2_000_000, "typed");
    expect(runtime.view().stock.status).toBe("idle"); expect(runtime.view().notice?.text).toContain("दस लाख");
  });
});

describe("English: screen language changes the reply text and the voice", () => {
  it("replies use the English text and an English voice; Hindi again when switched back", async () => {
    const formatReplyEn = vi.fn((id: string) => `EN ${id}`);
    const { runtime, speech } = makeRuntime({ formatReplyEn, englishVoices: () => [{ voiceURI: "en-voice", name: "English", lang: "en-IN", localService: true }] });
    runtime.actions.setLang("en");
    runtime.dispatch(heard("bees piece diye chhe rupaye chaalis mile", 0, "e1")); await runtime.idle();
    expect(runtime.view().captions[0]?.text).toBe("EN readback");
    expect(speech.calls).toContain("speak:en-voice");
    runtime.actions.cancel(); await runtime.idle();
    runtime.actions.setLang("hi");
    runtime.dispatch(heard("bees piece diye chhe rupaye chaalis mile", 0, "e2")); await runtime.idle();
    expect(runtime.view().captions[0]?.text).not.toMatch(/^EN /);
  });
  it("announce reads a screen's summary aloud and shows it; a workflow reply clears it", async () => {
    const { runtime, speech } = makeRuntime();
    runtime.actions.announce("पिछले 7 दिन", "पिछले 7 दिन में ₹120 की कमाई।"); await runtime.idle();
    expect(runtime.view().notice).toEqual({ head: "पिछले 7 दिन", text: "पिछले 7 दिन में ₹120 की कमाई।" });
    expect(speech.spoken.at(-1)).toBe("पिछले 7 दिन में ₹120 की कमाई।");
    runtime.dispatch(heard("bees piece diye chhe rupaye chaalis mile", 0, "n1")); await runtime.idle();
    expect(runtime.view().notice).toBeNull();
  });
});

function baseStore(ctx: ReturnType<typeof makeRuntime>) {
  const deps = ctx.deps;
  return {
    apply: (change: Parameters<typeof deps.store.apply>[0], options?: { simulate?: "none" | "fail_before_write" | "ack_lost_after_write" }) => deps.store.apply(change, options?.simulate ?? "none"),
    lookup: deps.store.lookup, listBatches: deps.store.listBatches, subscribeToExternalChanges: () => () => {},
  };
}

describe("summary questions by voice, and the side records staying live", () => {
  const notUnderstood = (w: string, c: ParseContext): ParseResult => (/maal|hafte/.test(w) ? { kind: "not_understood" } : fakeParse(w, c));
  it("'माल कितना बचा है?' and 'इस हफ़्ते कितना कमाया?' are answered from the saved records", async () => {
    const s = stockPorts(), base = makeRuntime();
    s.addStock(60, "typed", "op-1");
    const { runtime, speech } = makeRuntime({ parse: notUnderstood, store: { ...baseStore(base), listStock: s.listStock, addStock: s.addStock } });
    runtime.dispatch(heard("maal kitna bacha hai", 0, "q1")); await runtime.idle();
    expect(runtime.view().notice?.text).toContain("60 पीस माल"); expect(speech.spoken.at(-1)).toContain("60 पीस माल");
    runtime.dispatch(heard("is hafte kitna kamaaya", 0, "q2")); await runtime.idle();
    expect(runtime.view().notice?.head).toBe("पिछले 7 दिन");
  });
  it("a sentence the money parser understood is never taken as a summary question", async () => {
    const { runtime } = makeRuntime({ parse: (w, c) => (w === "maal kitna bacha hai" ? { kind: "cancel" } : fakeParse(w, c)) });
    runtime.dispatch(heard("maal kitna bacha hai", 0, "q3")); await runtime.idle();
    expect(runtime.view().notice).toBeNull();
  });
  it("a change of names or stock in another tab is read again", () => {
    let fire = () => {}; let names: Record<string, string> = {};
    const base = makeRuntime();
    const { runtime } = makeRuntime({ store: { ...baseStore(base), readContractors: () => names, subscribeToSideChanges: (l: () => void) => { fire = l; return () => {}; } } });
    names = { 1: "रमेश सेठ" }; fire();
    expect(runtime.view().contractors).toEqual({ 1: "रमेश सेठ" });
  });
  it("'ठीक है' clears a voice error she has seen", () => {
    const { runtime, speech } = makeRuntime();
    speech.onEvent({ type: "error", message: "Recognition: not-allowed" });
    expect(runtime.view().lastError).toContain("not-allowed");
    runtime.actions.clearError();
    expect(runtime.view().lastError).toBeNull();
  });
});
