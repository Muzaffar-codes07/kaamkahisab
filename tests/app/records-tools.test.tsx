import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { batchStatement, ContractorForm, contractorNote, restoreMessage, shareStatement, ShareBatch } from "../../src/app/records-tools";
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
