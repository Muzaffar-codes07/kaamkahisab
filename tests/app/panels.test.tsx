import { isValidElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AppActions, AppView, Caption } from "../../src/app/runtime";
import { BatchActions, BatchList, errorText, Explanation, FigureSummary, Keypad, KeypadForm, owedByContractor, Readiness, Simulations } from "../../src/app/panels";
import { formatPaise, initialKeypad, parseKeypad, rupeesToPaise, wholeCount } from "../../src/app/keypad";
import { makeRuntime } from "./fakes";
import { P01, fakeDeps, savedBatch } from "../workflow/fakes";
import { releaseOnFocusLoss } from "../../src/app/focus";

const noop = () => {};
const actions: AppActions = { pressTalk: noop, releaseTalk: noop, selectBatch: noop, typedFields: noop, setSimulation: noop,
  confirm: noop, cancel: noop, replay: noop, queryBalance: noop, queryTotal: noop, explain: noop, retry: noop,
  exportBackup: () => ({ status: "UNAVAILABLE", reason: "test" }), importBackup: () => ({ status: "UNAVAILABLE", added: 0, alreadyHere: 0, conflicts: 0, invalid: 0 }),
  setContractor: () => "UNAVAILABLE", loadSample: () => ({ status: "UNAVAILABLE" }), removeSample: () => ({ status: "UNAVAILABLE" }) };
const batch = savedBatch("3", { ...P01, rejectedCount: 0, source: "voice" });
function view(patch: Partial<AppView> = {}): AppView { return { ...makeRuntime().runtime.view(), ...patch }; }
function nodes(node: ReactNode): { type: unknown; props: Record<string, unknown> }[] {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!isValidElement(node)) return [];
  const props = node.props as Record<string, unknown>;
  return [{ type: node.type, props }, ...nodes(props.children as ReactNode)];
}
const caption = (replyId: Caption["replyId"], values: Caption["values"]): Caption => ({ replyId, values, text: replyId, developerFallback: false });
const fields = { pieces: "20", rate: "6", received: "40", rejected: "" };

describe("app keypad: exact amounts and explicit input", () => {
  it.each([["6", 600], ["1.25", 125], ["0", 0], ["90071992547409.91", Number.MAX_SAFE_INTEGER]] as const)("rupees %s converts exactly to %s paise", (input, expected) => {
    expect(rupeesToPaise(input)).toBe(expected);
  });
  it.each(["", "1.234", "-1", "1e3", "90071992547409.92", ".5"])("money %s is rejected, never rounded or inferred", input => {
    expect(rupeesToPaise(input)).toBeNull();
  });
  it("whole counts reject fractions, negatives and unsafe values", () => {
    expect(wholeCount("20")).toBe(20);
    for (const input of ["1.5", "-1", "", "9007199254740992"]) expect(wholeCount(input)).toBeNull();
  });
  it("blank receipt is not an invented zero; an explicit zero is accepted", () => {
    expect(parseKeypad({ ...fields, received: "" }).ok).toBe(false);
    expect(parseKeypad({ ...fields, received: "0" })).toEqual({ ok: true, fields: { pieces: 20, ratePaise: 600, receivedPaise: 0 } });
  });
  it("keypad errors are in Hindi and say what to type, with an example", () => {
    const error = (r: ReturnType<typeof parseKeypad>) => (r.ok ? "" : r.error);
    expect(error(parseKeypad({ ...fields, pieces: "2.5" }))).toContain("जैसे 20");
    expect(error(parseKeypad({ ...fields, rate: "0" }))).toContain("जैसे 6");
    expect(error(parseKeypad({ ...fields, received: "" }))).toContain("कुछ नहीं मिला तो 0");
    expect(error(parseKeypad({ ...fields, received: "0" }, "add_payment"))).toContain("और कितने मिले");
    expect(error(parseKeypad({ ...fields, rejected: "x" }, "set_rejected"))).toContain("जैसे 2");
  });
  it("amendment input contains only the amended field; payment input is its replacement delta", () => {
    expect(parseKeypad(fields, "correct_rate")).toEqual({ ok: true, fields: { ratePaise: 600 } });
    expect(parseKeypad(fields, "add_payment")).toEqual({ ok: true, fields: { receivedPaise: 4000 } });
    expect(parseKeypad({ ...fields, rejected: "2" }, "set_rejected")).toEqual({ ok: true, fields: { rejectedCount: 2 } });
  });
  it("initial payment keypad displays the delta, not cumulative received; missing amounts stay blank", () => {
    expect(initialKeypad({ kind: "add_payment", target: { kind: "selected", batchId: "3" }, baseRevision: 1,
      values: { ...P01, receivedPaise: 9000 }, paymentDeltaPaise: 5000 }).received).toBe("50.00");
    expect(initialKeypad(null).received).toBe("");
  });
  it("display keeps paise exact even at MAX_SAFE_INTEGER and never invents missing figures", () => {
    expect(formatPaise(125)).toBe("₹1.25"); expect(formatPaise(8000)).toBe("₹80"); expect(formatPaise(650)).toBe("₹6.50"); expect(formatPaise(5)).toBe("₹0.05");
    expect(formatPaise(Number.MAX_SAFE_INTEGER)).toBe("₹9,00,71,99,25,47,409.91");
    expect(formatPaise(undefined)).toBe("—");
  });
  it("the pure form has labels, correct input modes and a read-back submit, not a save button", () => {
    const out = renderToString(<KeypadForm values={fields} kind="create" disabled={false} error={null} onChange={noop} onSubmit={noop} />);
    expect(out).toContain('for="keypad-rate"'); expect(out).toContain('inputMode="decimal"');
    expect(out).toContain('inputMode="numeric"'); expect(out).toContain("पढ़कर सुनाइए");
    expect(out).toContain("“हाँ” कहने पर ही सेव होगा");
  });
  it("form submission prevents navigation and is refused while disabled", () => {
    const submit = vi.fn(), prevent = vi.fn();
    for (const disabled of [true, false]) {
      const form = KeypadForm({ values: fields, kind: "create", disabled, error: null, onChange: noop, onSubmit: submit });
      (form.props.onSubmit as (e: object) => void)({ preventDefault: prevent });
    }
    expect(submit).toHaveBeenCalledOnce(); expect(prevent).toHaveBeenCalledTimes(2);
  });
  it("keypad rendering makes the typed source and confirmation requirement visible", () => {
    expect(renderToString(<Keypad view={view()} actions={actions} />)).toContain("टाइप किया हिसाब भी पढ़कर सुनाया जाएगा");
  });
});

describe("app panels: batches and explicit actions", () => {
  it("one readable batch is not auto-selected; clicking it is an explicit selection", () => {
    const selectBatch = vi.fn(), v = view({ batches: { status: "READABLE", batches: [batch], unreadable: [] } });
    const panel = BatchList({ view: v, actions: { selectBatch } }); const out = renderToString(panel);
    expect(out).toContain("कोई बैच नहीं चुना"); expect(out).toContain('aria-pressed="false"');
    expect(selectBatch).not.toHaveBeenCalled();
    const button = nodes(panel).find(n => n.type === "button")!; (button.props.onClick as () => void)();
    expect(selectBatch).toHaveBeenCalledWith("3");
  });
  it("renders batches newest first so the spoken second batch has the same display order", () => {
    const older = { ...savedBatch("2", { ...P01, rejectedCount: 0, source: "voice" }), createdAt: "2026-11-28T09:00:00Z" };
    const newer = { ...savedBatch("3", { ...P01, rejectedCount: 0, source: "voice" }), createdAt: "2026-11-29T09:00:00Z" };
    const out = renderToString(<BatchList view={view({ batches: { status: "READABLE", batches: [older, newer], unreadable: [] } })} actions={actions} />);
    expect(out.indexOf("<!-- -->3")).toBeLessThan(out.indexOf("<!-- -->2"));
  });
  it("unreadable records remain visible without a balance or selection button", () => {
    const out = renderToString(<BatchList view={view({ batches: { status: "READABLE", batches: [], unreadable: [{ key: "kkh.batch.7", batchId: "7", reason: "corrupt" }] } })} actions={actions} />);
    expect(out.replace(/<!--.*?-->/g, "")).toContain("बैच 7 — पढ़ा नहीं जा सका"); expect(out).toContain("रिकॉर्ड मिटाया नहीं गया"); expect(out).not.toContain("<button");
    expect(out).not.toContain("₹0");
  });
  it("unresolved writes disable batch changes and lock simulation settings", () => {
    const v = view({ batches: { status: "READABLE", batches: [batch], unreadable: [] }, model: {
      ...view().model, state: "UNVERIFIED", pendingOperation: { opId: "op1", batchId: "3", expectedRevision: 1, kind: "add_payment", payload: { deltaPaise: 5000, source: "voice" } },
    } });
    expect(renderToString(<BatchList view={v} actions={actions} />)).toContain("disabled");
    expect(renderToString(<Simulations view={v} actions={actions} />)).toContain("<fieldset disabled");
    expect(renderToString(<BatchActions view={v} actions={actions} />)).toContain("सेव हुआ या नहीं, जाँचिए");
  });
  it("simulation labels cannot be mistaken for actual payment or normal save behavior", () => {
    const setSimulation = vi.fn(), panel = Simulations({ view: view(), actions: { setSimulation } });
    const out = renderToString(panel);
    expect(out).toContain("Simulation — synthetic testing only"); expect(out).toContain("acknowledgement lost after writing");
    const input = nodes(panel).find(n => n.type === "input" && n.props.value === "ack_lost_after_write")!;
    (input.props.onChange as () => void)(); expect(setSimulation).toHaveBeenCalledWith("ack_lost_after_write");
  });
  it("query/explain/retry controls call only the selected explicit action", () => {
    const queryBalance = vi.fn(), explain = vi.fn(), retry = vi.fn(), queryTotal = vi.fn();
    const v = view({ model: { ...view().model, state: "SAVE_FAILED" } });
    const panel = BatchActions({ view: v, actions: { queryBalance, explain, retry, queryTotal } });
    const buttons = nodes(panel).filter(n => n.type === "button");
    for (const b of buttons) (b.props.onClick as () => void)();
    expect(queryBalance).toHaveBeenCalledOnce(); expect(explain).toHaveBeenCalledOnce(); expect(retry).toHaveBeenCalledOnce(); expect(queryTotal).toHaveBeenCalledOnce();
  });
});

describe("app panels: canonical explanations and readiness", () => {
  it("explanation rows use saved reply values even when a different draft rate exists", () => {
    const captions: Caption[] = [caption("explain_gross", { batchId: "3", pieces: 20, ratePaise: 600, grossPaise: 12000 }),
      caption("explain_received", { batchId: "3", receivedPaise: 4000 }), caption("explain_remaining", { batchId: "3", remainingPaise: 8000 }),
      caption("rejected_count", { batchId: "3", rejectedCount: 2 })];
    const v = view({ captions, model: { ...view().model, state: "DRAFT", draft: { kind: "correct_rate", target: { kind: "selected", batchId: "3" }, baseRevision: 1, values: { ...P01, ratePaise: 700 }, paymentDeltaPaise: null } } });
    const out = renderToString(<Explanation view={v} />);
    expect(out).toContain("20 × ₹6 = ₹120"); expect(out).toContain("बाकी: ₹80"); expect(out).toContain("रिजेक्ट: 2 पीस (पैसे नहीं कटे)");
    expect(out).not.toContain("₹100");
  });
  it("read-back figures are visibly an unsaved draft, not a verified receipt", () => {
    const out = renderToString(<FigureSummary view={view({ captions: [caption("readback", { ...P01, remainingPaise: 8000 })] })} />);
    expect(out).toContain("अभी सेव नहीं हुआ"); expect(out).toContain("₹80"); expect(out).not.toContain("सेव हो गया");
  });
  it("developer figures remain explicitly a preview", () => {
    const c = { ...caption("readback", P01), developerFallback: true };
    expect(renderToString(<FigureSummary view={view({ captions: [c] })} />)).toContain("डेवलपर झलक");
  });
  it("not-ready display does not assert nothing was saved for an uncertain operation", () => {
    const out = renderToString(<Readiness view={view({ notReady: ["store"] })} />);
    expect(out).toContain("हिसाब सहेजना"); expect(out).toContain("सेव हुआ या नहीं, ऊपर देखिए"); expect(out).not.toContain("सेव नहीं हुआ");
  });
  it("reduced banner appears only while explicit caption confirmation is pending", () => {
    const v = view({ reducedFunction: true, model: { ...view().model, state: "AWAITING_CONFIRM" } });
    expect(renderToString(<Readiness view={v} />)).toContain("पढ़कर पक्का कीजिए");
    expect(renderToString(<Readiness view={{ ...v, model: { ...v.model, state: "IDLE" } }} />)).not.toContain("पढ़कर पक्का कीजिए");
  });
  it("an external clear removes old explanation/receipt figures and cancels stale output", async () => {
    const deps = fakeDeps(); deps.store.seed(batch); let change = () => {};
    const { runtime } = makeRuntime({ workflowDeps: deps, store: {
      apply: (c, o) => deps.store.apply(c, o?.simulate ?? "none"), lookup: deps.store.lookup, listBatches: deps.store.listBatches,
      subscribeToExternalChanges: cb => { change = () => cb({ key: null, batchId: null }); return () => {}; },
    } });
    runtime.actions.selectBatch("3"); runtime.actions.explain(); await runtime.idle();
    expect(runtime.view().captions.some(c => c.replyId === "explain_remaining")).toBe(true);
    deps.store.records.clear(); change(); await runtime.idle();
    expect(runtime.view().captions).toEqual([]);
    expect(renderToString(<Explanation view={runtime.view()} />)).not.toContain("₹80");
  });
});

describe("app page focus: a held mic cannot outlive focus", () => {
  it("window blur and hiding the page release the mic; cleanup removes both handlers", () => {
    const page = new EventTarget(), document = Object.assign(new EventTarget(), { hidden: false }), releaseTalk = vi.fn();
    const cleanup = releaseOnFocusLoss(page, document, { releaseTalk });
    page.dispatchEvent(new Event("blur")); document.dispatchEvent(new Event("visibilitychange"));
    expect(releaseTalk).toHaveBeenCalledOnce();
    document.hidden = true; document.dispatchEvent(new Event("visibilitychange")); expect(releaseTalk).toHaveBeenCalledTimes(2);
    cleanup(); page.dispatchEvent(new Event("blur")); document.dispatchEvent(new Event("visibilitychange"));
    expect(releaseTalk).toHaveBeenCalledTimes(2);
  });
});

describe("app panels: plain-Hindi errors (#23)", () => {
  it.each([
    ["Recognition: not-allowed", "माइक की इजाज़त नहीं मिली"],
    ["Recognition: network", "इंटरनेट चाहिए"],
    ["Recognition: audio-capture", "माइक नहीं मिला"],
    ["Recognition: no-speech", "कुछ सुनाई नहीं दिया"],
    ["Speech recognition unavailable", "Chrome में खोलिए"],
    ["Requested hi-IN voice unavailable", "हिंदी आवाज़ नहीं मिली"],
    ["Synthesis: synthesis-failed", "ऊपर लिखा जवाब पढ़िए"],
    ["boom", "कुछ गड़बड़ हुई"],
  ])("%s → %s", (raw, expected) => {
    expect(errorText(raw)).toContain(expected);
  });
  it("she reads the Hindi message; the technical text is folded away for support", () => {
    const out = renderToString(<Readiness view={view({ lastError: "Recognition: network" })} />);
    expect(out).toContain("इंटरनेट चाहिए"); expect(out).toContain("<details>"); expect(out).toContain("Recognition: network");
    expect(out.indexOf("इंटरनेट चाहिए")).toBeLessThan(out.indexOf("<details>"));
  });
});

describe("app panels: what each contractor owes", () => {
  const a = { ...savedBatch("1", { pieces: 10, rejectedCount: 0, ratePaise: 500, receivedPaise: 2000, source: "voice" }), createdAt: "2026-11-27T09:00:00.000Z" }; // ₹30
  const b = { ...savedBatch("2", { ...P01, rejectedCount: 0, source: "voice" }), createdAt: "2026-11-28T09:00:00.000Z" }; // ₹80
  const c = { ...savedBatch("3", { ...P01, rejectedCount: 0, source: "voice" }), createdAt: "2026-11-29T09:00:00.000Z" }; // ₹80
  it("groups what is owed by name, largest first, with unnamed batches last", () => {
    expect(owedByContractor([a, b, c], { 1: "सलमा बी", 3: "रमेश सेठ" })).toEqual([
      { name: "रमेश सेठ", paise: 8000 }, { name: "सलमा बी", paise: 3000 }, { name: null, paise: 8000 },
    ]);
    expect(owedByContractor([a, b], { 1: "रमेश", 2: "रमेश" })).toEqual([{ name: "रमेश", paise: 11000 }]);
  });
  it("shows nothing extra until she names a batch", () => {
    expect(owedByContractor([a, b], {})).toEqual([]);
    const out = renderToString(<BatchList view={view({ batches: { status: "READABLE", batches: [a, b], unreadable: [] } })} actions={actions} />);
    expect(out).not.toContain("owed-by");
  });
  it("sample batches carry a नमूना badge and the total says it includes the sample", () => {
    const v = view({ batches: { status: "READABLE", batches: [a, b], unreadable: [] }, sampleIds: ["1"] });
    const out = renderToString(<BatchList view={v} actions={actions} />).replace(/<!--.*?-->/g, "");
    expect(out.split("sample-badge").length - 1).toBe(1); expect(out).toContain("· नमूना हिसाब");
  });
  it("the list shows each batch's contractor and the split under the total", () => {
    const v = view({ batches: { status: "READABLE", batches: [a, b, c], unreadable: [] }, contractors: { 1: "सलमा बी", 3: "रमेश सेठ" } });
    const out = renderToString(<BatchList view={v} actions={actions} />).replace(/<!--.*?-->/g, "");
    expect(out).toContain("बैच 3 · रमेश सेठ"); expect(out).toContain("बैच 1 · सलमा बी");
    expect(out).toContain("बिना नाम"); expect(out).toContain("₹190"); // the total is unchanged
  });
});

describe("app panels: the hisaab at a glance", () => {
  const older = { ...savedBatch("1", { pieces: 10, rejectedCount: 0, ratePaise: 500, receivedPaise: 2000, source: "voice" }), createdAt: "2026-11-27T09:00:00.000Z" };
  const newer = { ...savedBatch("2", { ...P01, rejectedCount: 0, source: "voice" }), createdAt: "2026-11-29T09:00:00.000Z" };
  it("each batch shows what is still owed, and the total owed across batches is on top", () => {
    const out = renderToString(<BatchList view={view({ batches: { status: "READABLE", batches: [older, newer], unreadable: [] } })} actions={actions} />).replace(/<!--.*?-->/g, "");
    expect(out).toContain("₹30 बाकी"); // 10 × ₹5 − ₹20
    expect(out).toContain("₹80 बाकी"); // 20 × ₹6 − ₹40
    expect(out).toContain("कुल बाकी"); expect(out).toContain("₹110"); expect(out).toContain("2 बैच");
    expect(out.indexOf("बैच 2")).toBeLessThan(out.indexOf("बैच 1")); // newest first
  });
  it("a batch whose figures don't calculate shows no balance and is left out of the total", () => {
    const broken = { ...savedBatch("9", { pieces: 1, rejectedCount: 0, ratePaise: 100, receivedPaise: 500, source: "voice" }) };
    const out = renderToString(<BatchList view={view({ batches: { status: "READABLE", batches: [newer, broken], unreadable: [{ key: "kkh.batch.7", batchId: "7", reason: "corrupt" }] } })} actions={actions} />).replace(/<!--.*?-->/g, "");
    expect(out).toContain("₹80"); expect(out).toContain("1 बैच"); expect(out).toContain("वे इसमें नहीं हैं");
  });
  it("no total is shown when no readable batch exists", () => {
    expect(renderToString(<BatchList view={view({ batches: { status: "READABLE", batches: [], unreadable: [] } })} actions={actions} />)).not.toContain("कुल बाकी");
  });
  it("hisaab samjhao right after a save explains that batch instead of asking which one", async () => {
    const deps = fakeDeps();
    const { runtime } = makeRuntime({ workflowDeps: deps, store: {
      apply: (change, options) => deps.store.apply(change, options?.simulate ?? "none"),
      lookup: deps.store.lookup, listBatches: deps.store.listBatches, subscribeToExternalChanges: () => () => {},
    } });
    runtime.actions.typedFields(P01); await runtime.idle();
    runtime.actions.confirm(); await runtime.idle();
    expect(runtime.view().model.state).toBe("SAVED");
    runtime.actions.explain(); await runtime.idle();
    expect(runtime.view().captions.map(c => c.replyId)).toContain("explain_gross");
    expect(runtime.view().model.requestedField).not.toBe("batch");
  });
});
