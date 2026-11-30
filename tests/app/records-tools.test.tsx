import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { batchStatement, ContractorForm, contractorNote, contractorStatement, restoreMessage, SampleHisaab, sampleNote, shareStatement, ShareBatch } from "../../src/app/records-tools";
import type { AppView } from "../../src/app/runtime";
import { makeRuntime } from "./fakes";
import { P01, fakeDeps, savedBatch } from "../workflow/fakes";

const batch = { ...savedBatch("3", { ...P01, rejectedCount: 0, source: "voice" }), createdAt: "2026-11-29T09:00:00.000Z" };
const named = { setContractor: vi.fn(() => "SAVED" as const) };
function view(patch: Partial<AppView> = {}, selected: string | null = null): AppView {
  const base = makeRuntime().runtime.view();
  return { ...base, ...patch, model: { ...base.model, selectedBatchId: selected } };
}

describe("share a batch statement", () => {
  it("the statement has only the saved figures, in Hindi, ready to send", () => {
    const text = batchStatement(batch);
    expect(text).toContain("KaamKaHisab · बैच 3");
    expect(text).toContain("20 पीस × ₹6 = ₹120");
    expect(text).toContain("मिले: ₹40");
    expect(text).toContain("बाकी: ₹80");
    expect(text).not.toContain("रिजेक्ट"); // only when there are rejected pieces
    expect(batchStatement({ ...batch, rejectedCount: 2 })).toContain("रिजेक्ट: 2 पीस (पैसे नहीं कटे)");
  });
  it("uses the phone's share sheet when there is one", async () => {
    const share = vi.fn(async () => {}), open = vi.fn();
    expect(await shareStatement("hisaab", { navigator: { share }, open })).toBe("shared");
    expect(share).toHaveBeenCalledWith({ title: "KaamKaHisab", text: "hisaab" }); expect(open).not.toHaveBeenCalled();
  });
  it("closing the share sheet is not an error", async () => {
    expect(await shareStatement("hisaab", { navigator: { share: async () => { throw new Error("AbortError"); } } })).toBe("cancelled");
  });
  it("without a share sheet, WhatsApp opens with the statement filled in", async () => {
    const open = vi.fn();
    expect(await shareStatement("बाकी: ₹80\nok", { navigator: {}, open })).toBe("opened");
    expect(open).toHaveBeenCalledWith(`https://wa.me/?text=${encodeURIComponent("बाकी: ₹80\nok")}`, "_blank", "noopener,noreferrer");
  });
  it("the share panel appears only for a selected, readable batch", () => {
    const batches = { status: "READABLE" as const, batches: [batch], unreadable: [] };
    expect(renderToString(<ShareBatch view={view({ batches })} actions={named} />)).toBe("");
    expect(renderToString(<ShareBatch view={view({ batches }, "9")} actions={named} />)).toBe("");
    const out = renderToString(<ShareBatch view={view({ batches }, "3")} actions={named} />);
    expect(out).toContain("WhatsApp पर भेजें"); expect(out).toContain("बाकी: ₹80");
  });
});

describe("restore messages say exactly what happened", () => {
  it.each([
    [{ status: "INVALID", added: 0, alreadyHere: 0, conflicts: 0, invalid: 0 }, "बैकअप फ़ाइल नहीं है"],
    [{ status: "UNAVAILABLE", added: 0, alreadyHere: 0, conflicts: 0, invalid: 0 }, "कुछ नहीं बदला"],
    [{ status: "RESTORED", added: 2, alreadyHere: 0, conflicts: 0, invalid: 0 }, "2 बैच वापस आए"],
    [{ status: "RESTORED", added: 1, alreadyHere: 1, conflicts: 1, invalid: 1 }, "यहाँ वाले नहीं बदले"],
  ] as const)("%o", (summary, expected) => {
    expect(restoreMessage(summary)).toContain(expected);
  });
});

describe("runtime backup actions", () => {
  it("a restore that adds batches re-reads the batch list", async () => {
    const deps = fakeDeps();
    const { runtime } = makeRuntime({ workflowDeps: deps, store: {
      apply: (change, options) => deps.store.apply(change, options?.simulate ?? "none"),
      lookup: deps.store.lookup, listBatches: deps.store.listBatches, subscribeToExternalChanges: () => () => {},
      exportBackup: () => ({ status: "OK", json: "{}", count: 0, skipped: 0 }),
      importBackup: () => { deps.store.seed(batch); return { status: "RESTORED", added: 1, alreadyHere: 0, conflicts: 0, invalid: 0 }; },
    } });
    expect(runtime.actions.importBackup("file")).toMatchObject({ added: 1 }); await runtime.idle();
    const list = runtime.view().batches;
    expect(list?.status === "READABLE" && list.batches.map((b) => b.id)).toEqual(["3"]);
    expect(runtime.view().model.selectedBatchId).toBeNull(); // restoring never selects a batch
  });
  it("without backup support in the store, both actions say so instead of throwing", () => {
    const { runtime } = makeRuntime();
    expect(runtime.actions.exportBackup()).toMatchObject({ status: "UNAVAILABLE" });
    expect(runtime.actions.importBackup("x")).toMatchObject({ status: "UNAVAILABLE", added: 0 });
  });
});

describe("who gave the work", () => {
  const batches = { status: "READABLE" as const, batches: [batch], unreadable: [] };
  it("the statement names the contractor when she gave one, and only then", () => {
    expect(batchStatement(batch, "रमेश सेठ").split("\n")[1]).toBe("ठेकेदार: रमेश सेठ");
    expect(batchStatement(batch)).not.toContain("ठेकेदार");
  });
  it("the selected batch offers a name field with her earlier names as suggestions", () => {
    const out = renderToString(<ShareBatch view={{ ...view({ batches }, "3"), contractors: { 3: "रमेश सेठ", 1: "सलमा बी" } }} actions={named} />);
    expect(out).toContain("ठेकेदार का नाम"); expect(out).toContain('value="रमेश सेठ"');
    expect(out).toContain('<option value="रमेश सेठ">'); expect(out).toContain('<option value="सलमा बी">');
    expect(out).toContain("ठेकेदार: रमेश सेठ");
  });
  it("submitting the name form never navigates, and each outcome reads plainly", () => {
    const submit = vi.fn(), prevent = vi.fn();
    const form = ContractorForm({ text: "रमेश", note: null, known: [], onText: () => {}, onSubmit: submit });
    (form.props.onSubmit as (e: object) => void)({ preventDefault: prevent });
    expect(prevent).toHaveBeenCalledOnce(); expect(submit).toHaveBeenCalledOnce();
    expect([contractorNote("SAVED"), contractorNote("CLEARED"), contractorNote("NO_BATCH"), contractorNote("UNAVAILABLE")])
      .toEqual(["नाम सेव हो गया।", "नाम हटा दिया।", "नाम सेव नहीं हो सका।", "नाम सेव नहीं हो सका।"]);
  });
  it("a restore says how many names came back", () => {
    expect(restoreMessage({ status: "RESTORED", added: 2, alreadyHere: 0, conflicts: 0, invalid: 0, names: 2 })).toContain("2 ठेकेदार के नाम भी वापस आए");
  });
  it("the runtime saves a name through the store and shows it at once", async () => {
    const deps = fakeDeps(); deps.store.seed(batch);
    let saved: Record<string, string> = {};
    const { runtime } = makeRuntime({ workflowDeps: deps, store: {
      apply: (change, options) => deps.store.apply(change, options?.simulate ?? "none"),
      lookup: deps.store.lookup, listBatches: deps.store.listBatches, subscribeToExternalChanges: () => () => {},
      readContractors: () => saved,
      setContractor: (id, name) => { saved = { ...saved, [id]: name }; return "SAVED"; },
    } });
    expect(runtime.view().contractors).toEqual({});
    expect(runtime.actions.setContractor("3", "रमेश सेठ")).toBe("SAVED");
    expect(runtime.view().contractors).toEqual({ 3: "रमेश सेठ" });
  });
  it("without name support in the store, saving a name says so instead of throwing", () => {
    expect(makeRuntime().runtime.actions.setContractor("3", "x")).toBe("UNAVAILABLE");
  });
});

describe("a contractor's full account", () => {
  const at = (id: string, day: string, values: { pieces?: number; ratePaise?: number; receivedPaise?: number; rejectedCount?: number } = {}) =>
    ({ ...savedBatch(id, { ...P01, rejectedCount: 0, source: "voice", ...values }), createdAt: `2026-11-${day}T09:00:00.000Z` });
  const b1 = at("1", "27"), b2 = at("2", "28", { pieces: 50, ratePaise: 450, receivedPaise: 10000, rejectedCount: 2 }), b3 = at("3", "29", { pieces: 30, ratePaise: 700, receivedPaise: 0 });
  const broken = at("4", "30", { pieces: 1, ratePaise: 100, receivedPaise: 500 }); // received more than earned: doesn't calculate
  const names = { 1: "रमेश सेठ", 2: "सलमा बी", 3: "रमेश सेठ", 4: "रमेश सेठ" };
  it("lists only his batches, oldest first, and adds what he still owes", () => {
    const { text, count, owedPaise } = contractorStatement("रमेश सेठ", [b3, b2, broken, b1], names);
    expect(count).toBe(3); expect(owedPaise).toBe(8000 + 21000);
    const lines = text.split("\n");
    expect(lines[0]).toBe("KaamKaHisab · रमेश सेठ का हिसाब");
    expect(lines[1]).toMatch(/^बैच 1 · .*: 20 पीस × ₹6 = ₹120, मिले ₹40, बाकी ₹80$/);
    expect(lines[2]).toMatch(/^बैच 3 · .*: 30 पीस × ₹7 = ₹210, मिले ₹0, बाकी ₹210$/);
    expect(lines[3]).toMatch(/^बैच 4 · .*: हिसाब जाँच में सही नहीं निकला, जोड़ में शामिल नहीं$/);
    expect(lines[4]).toBe("कुल बाकी: ₹290 (2 बैच)");
    expect(text).not.toContain("सलमा");
  });
  it("a total too large to be exact is never stated (review of #67)", () => {
    const huge = (id: string) => at(id, "29", { pieces: 1, ratePaise: 5_000_000_000_000_000, receivedPaise: 0 }); // ₹50 trillion each, valid alone
    const { text, owedPaise } = contractorStatement("रमेश सेठ", [huge("1"), huge("3")], names);
    expect(owedPaise).toBeNull();
    expect(text.split("\n").at(-1)).toBe("कुल बाकी: रकम इतनी बड़ी है कि पक्का जोड़ नहीं बता सकते (2 बैच)");
    const batchesHuge = { status: "READABLE" as const, batches: [huge("1"), huge("3")], unreadable: [] };
    const out = renderToString(<ShareBatch view={{ ...view({ batches: batchesHuge }, "3"), contractors: names }} actions={named} />).replace(/<!--.*?-->/g, "");
    expect(out).toContain("कुल बाकी —");
  });
  it("rejected pieces are noted without any deduction", () => {
    expect(contractorStatement("सलमा बी", [b2], names).text).toContain("50 पीस × ₹4.50 = ₹225, मिले ₹100, बाकी ₹125, रिजेक्ट 2 पीस (पैसे नहीं कटे)");
  });
  it("a named batch shows the contractor's whole account with its own share button; an unnamed one doesn't", () => {
    const batches = { status: "READABLE" as const, batches: [b1, b2, b3], unreadable: [] };
    const out = renderToString(<ShareBatch view={{ ...view({ batches }, "3"), contractors: names }} actions={named} />).replace(/<!--.*?-->/g, "");
    expect(out).toContain("रमेश सेठ का पूरा हिसाब"); expect(out).toContain("कुल बाकी ₹290");
    expect(out.split("WhatsApp पर भेजें").length - 1).toBe(2); expect(out).toContain("KaamKaHisab · रमेश सेठ का हिसाब");
    const plain = renderToString(<ShareBatch view={{ ...view({ batches }, "3"), contractors: {} }} actions={named} />);
    expect(plain).not.toContain("पूरा हिसाब");
  });
});

describe("the demo's sample hisaab on screen", () => {
  const batches = { status: "READABLE" as const, batches: [batch], unreadable: [] };
  const empty = { status: "READABLE" as const, batches: [], unreadable: [] };
  const sampleActions = { loadSample: vi.fn(() => ({ status: "LOADED", count: 3 }) as const), removeSample: vi.fn(() => ({ status: "REMOVED", count: 3 }) as const) };
  it("an empty hisaab offers the sample; her own hisaab doesn't", () => {
    expect(renderToString(<SampleHisaab view={view({ batches: empty })} actions={sampleActions} />)).toContain("नमूना हिसाब भरें");
    expect(renderToString(<SampleHisaab view={view({ batches })} actions={sampleActions} />)).toBe("");
  });
  it("a loaded sample says so and offers one-tap removal", () => {
    const out = renderToString(<SampleHisaab view={{ ...view({ batches }), sampleIds: ["3"] }} actions={sampleActions} />);
    expect(out).toContain("नमूना हिसाब भरा है"); expect(out).toContain("नमूना हटाएँ");
  });
  it("every outcome reads plainly", () => {
    expect(sampleNote({ status: "LOADED", count: 3 })).toContain("3 बैच");
    expect(sampleNote({ status: "REMOVED", count: 3 })).toContain("कोई असली बैच नहीं बदला");
    expect(sampleNote({ status: "NOT_EMPTY" })).toContain("असली बैच के साथ न मिले");
  });
  it("a sample batch's statements say नमूना, so they can't pass for a real record", () => {
    expect(batchStatement(batch, "रमेश सेठ", true).split("\n")[0]).toMatch(/^KaamKaHisab · नमूना · बैच 3/);
    expect(contractorStatement("रमेश सेठ", [batch], { 3: "रमेश सेठ" }, ["3"]).text).toMatch(/^KaamKaHisab · नमूना · रमेश सेठ का हिसाब/);
    expect(contractorStatement("रमेश सेठ", [batch], { 3: "रमेश सेठ" }).text).not.toContain("नमूना");
  });
  it("the runtime loads the sample through the store and re-reads the batches", async () => {
    const deps = fakeDeps(); let ids: string[] = [];
    const { runtime } = makeRuntime({ workflowDeps: deps, store: {
      apply: (change, options) => deps.store.apply(change, options?.simulate ?? "none"),
      lookup: deps.store.lookup, listBatches: deps.store.listBatches, subscribeToExternalChanges: () => () => {},
      readSampleIds: () => ids,
      loadSample: () => { deps.store.seed(batch); ids = ["3"]; return { status: "LOADED", count: 1 }; },
    } });
    expect(runtime.actions.loadSample()).toEqual({ status: "LOADED", count: 1 }); await runtime.idle();
    const list = runtime.view().batches;
    expect(list?.status === "READABLE" && list.batches.map((b) => b.id)).toEqual(["3"]);
    expect(runtime.view().sampleIds).toEqual(["3"]);
    expect(runtime.actions.removeSample()).toEqual({ status: "UNAVAILABLE" }); // this store has no removal
  });
});
