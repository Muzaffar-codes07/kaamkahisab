import { describe, expect, it, vi } from "vitest";
import { errorText, owedByContractor, totalOwed } from "../../src/app/panels";
import { formatPaise, initialKeypad, parseKeypad, rupeesToPaise, wholeCount } from "../../src/app/keypad";
import { makeRuntime } from "./fakes";
import { P01, fakeDeps, savedBatch } from "../workflow/fakes";
import { releaseOnFocusLoss } from "../../src/app/focus";

const batch = savedBatch("3", { ...P01, rejectedCount: 0, source: "voice" });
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
});

describe("app runtime: explanations follow the saved records", () => {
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
  it("the same messages exist in English for the English screen", () => {
    expect(errorText("Recognition: network", "en")).toContain("needs the internet");
    expect(errorText("Recognition: not-allowed", "en")).toContain("Microphone permission");
    expect(errorText("boom", "en")).toBe("Something went wrong. Please try again.");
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
  it("the total never counts a batch whose figures don't calculate", () => {
    const broken = savedBatch("9", { pieces: 1, rejectedCount: 0, ratePaise: 100, receivedPaise: 500, source: "voice" });
    expect(totalOwed([a, b, broken])).toEqual({ paise: 3000 + 8000, counted: 2 });
    expect(totalOwed([])).toBeNull();
  });
});
