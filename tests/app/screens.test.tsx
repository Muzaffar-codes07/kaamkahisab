// The final design's screens, drawn from runtime views. Each test names the rule it protects.
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppScreen } from "../../src/app/App";
import { keypadValue, pressKey, type KeypadState } from "../../src/app/keypad-sheet";
import { lastDays, monthStats, paymentsOf, stockStats, weekStats } from "../../src/app/ledger";
import { Receipt } from "../../src/app/receipt";
import type { AppView, Caption } from "../../src/app/runtime";
import { LangContext, R, pttProps } from "../../src/app/ui-kit";
import { createWorkflow } from "../../src/workflow";
import type { WorkflowState } from "../../src/contract";
import { makeRuntime } from "./fakes";
import { P01, savedBatch } from "../workflow/fakes";

const { runtime } = makeRuntime();
const actions = runtime.actions;
const DRAFT = { kind: "create", target: null, baseRevision: null, paymentDeltaPaise: null, values: { pieces: 20, ratePaise: 600, receivedPaise: 4000, source: "voice" } } as const;
function viewFor(state: WorkflowState, patch: Partial<AppView> = {}, model: object = {}): AppView {
  return { ...runtime.view(), model: { ...createWorkflow(), state, ...model }, batches: { status: "READABLE", batches: [], unreadable: [] }, ...patch };
}
const html = (view: AppView, opts: { demo?: boolean; desk?: boolean } = {}) =>
  renderToString(<AppScreen view={view} actions={actions} demo={opts.demo ?? false} desk={opts.desk ?? false} />).replace(/<!--.*?-->/g, "");
const button = (out: string, label: string) => out.match(new RegExp(`<button[^>]*>(?:(?!</button>).)*${label}`))?.[0] ?? "";
const caption = (replyId: Caption["replyId"], values: Caption["values"], text: string = replyId): Caption => ({ replyId, values, text, developerFallback: false });

describe("final design: phone home and dock", () => {
  it("home: greeting, the sphere, the keypad, the figures and the five-part dock with the mic in the middle", () => {
    const out = html(viewFor("IDLE"));
    expect(out).toContain("आज कौनसा काम दिया?"); expect(out).toContain('class="orb');
    expect(out).toContain("कीपैड से लिखें"); expect(out).toContain("कुल बाकी"); expect(out).toContain("माल पास में");
    expect(out).toContain('class="mbar"'); for (const tab of ["आज", "हिसाब", "बोलें", "काम", "माल"]) expect(out).toContain(tab);
    expect(out).toContain('aria-pressed="true" lang="hi">हिं'); // the language toggle
  });
  it("desktop: sidebar, workspace and the voice panel with its own speak and keypad buttons; no dock", () => {
    const out = html(viewFor("IDLE"), { desk: true });
    expect(out).toContain('class="side"'); expect(out).toContain("पुराना काम"); expect(out).toContain("आवाज़ से लिखें");
    expect(out).toContain("ऐसे बोलें"); expect(out).not.toContain('class="mbar"');
  });
  it("the demo aids appear only with ?demo", () => {
    expect(html(viewFor("IDLE"))).not.toContain("नमूना हिसाब भरें");
    expect(html(viewFor("IDLE"), { demo: true })).toContain("नमूना हिसाब भरें");
  });
});

describe("final design: consent and the mic", () => {
  it("'हाँ, सही है' is enabled only for a completed current read-back", () => {
    const ready = viewFor("AWAITING_CONFIRM", {}, { draft: DRAFT, draftRevision: 2, confirmationRevision: 2 });
    const stale = viewFor("AWAITING_CONFIRM", {}, { draft: DRAFT, draftRevision: 3, confirmationRevision: 2 });
    expect(button(html(ready), "हाँ, सही है")).not.toContain("disabled");
    expect(button(html(stale), "हाँ, सही है")).toContain("disabled");
    expect(html(viewFor("READBACK", {}, { draft: DRAFT }))).not.toContain("हाँ, सही है");
  });
  it.each(["READBACK", "SAVING", "UNVERIFIED"] as const)("the mic is disabled in %s", (state) => {
    const out = html(viewFor(state, {}, { draft: DRAFT }));
    expect(out).toMatch(/<button[^>]*class="orb[^"]*"[^>]*disabled/); expect(out).toMatch(/<button[^>]*class="fab[^"]*"[^>]*disabled/);
  });
  it("the mic is disabled while the app speaks", () => {
    expect(html(viewFor("IDLE", { speaking: true }))).toMatch(/<button[^>]*class="fab[^"]*"[^>]*disabled/);
  });
  it("each save state reads differently; an uncertain save shows its reference", () => {
    expect(html(viewFor("SAVING", {}, { draft: DRAFT }))).toContain("सेव हो रहा है…");
    const failed = html(viewFor("SAVE_FAILED", {}, { draft: DRAFT }));
    expect(failed).toContain("सेव नहीं हुआ"); expect(failed).toContain("पेज रिफ़्रेश न करें");
    const op = { opId: "op-77", batchId: "3", expectedRevision: null, kind: "create", payload: { ...P01, createdAt: "2026-11-30T00:00:00Z" } };
    const unv = html(viewFor("UNVERIFIED", {}, { draft: DRAFT, pendingOperation: op }));
    expect(unv).toContain("पक्का नहीं"); expect(unv).toContain("op-77");
  });
  it("a voice error turns the title red and shakes it; the caption gives only the cause; no error box", () => {
    const err = viewFor("IDLE", { lastError: "Recognition: network", captions: [caption("voice_unavailable", {}, "आवाज़ नहीं पकड़ी गई, नंबर बटन से लिखिए।")] });
    const out = html(err);
    expect(out).toMatch(/<h1 id="vh"[^>]*class="err[^"]*"[^>]*>आवाज़ नहीं पकड़ी गई, नंबर बटन से लिखिए।<\/h1>/);
    expect(out).toContain("इंटरनेट चाहिए — नेटवर्क देखकर फिर बोलिए");
    expect(out).not.toContain('class="banner'); expect(out).not.toContain("<details>"); expect(out).not.toContain("Recognition: network");
  });
  it("a warning (nothing heard, not sure) is amber, not red; a normal title is neither", () => {
    expect(html(viewFor("IDLE", { heardNothing: true }))).toMatch(/<h1 id="vh"[^>]*class="warn/);
    expect(html(viewFor("IDLE"))).not.toMatch(/<h1 id="vh"[^>]*class="(err|warn)/);
  });
  it("mic permission denied offers the keypad", () => {
    const out = html(viewFor("IDLE", { lastError: "Recognition: not-allowed" }));
    expect(out).toContain("माइक बंद है"); expect(out).toContain("कीपैड खोलें");
  });
});

describe("final design: the receipt card", () => {
  it("shows pieces × rate = total − received = due from the draft; a missing figure is asked, never guessed", () => {
    const full = renderToString(<Receipt v={{ pieces: 20, ratePaise: 600, receivedPaise: 4000 }} title="नया काम" />).replace(/<!--.*?-->/g, "");
    expect(full).toContain("₹120"); expect(full).toContain("₹40"); expect(full).toContain("₹80"); expect(full).toContain('aria-label="33%"');
    const missing = renderToString(<Receipt v={{ pieces: 20, ratePaise: 600 }} title="नया काम" />);
    expect(missing).toContain("पूछ रहे हैं…"); expect(missing).not.toContain("₹80");
  });
  it("in English the same card reads in English", () => {
    const out = renderToString(<LangContext.Provider value="en"><Receipt v={{ pieces: 20, ratePaise: 600, receivedPaise: 4000 }} title="New work" /></LangContext.Provider>);
    expect(out).toContain("Pieces handed over"); expect(out).toContain("Due (by your account)");
  });
  it("during confirmation each line of a new batch can be tapped to fix it", () => {
    const out = html(viewFor("AWAITING_CONFIRM", {}, { draft: DRAFT, draftRevision: 2, confirmationRevision: 2 }));
    expect(out).toContain('class="rr ed"'); expect(out).toContain("छूकर बदलें");
  });
});

describe("final design: questions, stock and the demo picker", () => {
  it("'दिए या आए?' offers handed-over work or stock", () => {
    const v = viewFor("DRAFT", { captions: [caption("incoming_or_handed_over", {}, "ये पीस आपने वापस दिए, या आपको मिले?")] },
      { draft: { ...DRAFT, values: { pieces: 20, source: "voice" } }, requestedField: "pieces" });
    const out = html(v);
    expect(out).toContain("मैंने काम दिया"); expect(out).toContain("मेरे पास माल आया");
  });
  it("'कौन सा बैच?' offers the latest batches as choices", () => {
    const b = savedBatch("3", { ...P01, rejectedCount: 0, source: "voice" });
    const out = html(viewFor("IDLE", { batches: { status: "READABLE", batches: [b], unreadable: [] } }, { requestedField: "batch" }));
    expect(out).toContain('class="chip-b"'); expect(out).toContain("बैच 3 · 20 पीस");
  });
  it("a stock entry is read back before 'हाँ' and adds no earnings", () => {
    const reading = html(viewFor("IDLE", { stock: { status: "readback", pieces: 60, source: "typed", opId: "s1", reduced: false } }));
    expect(reading).toContain("माल आया"); expect(reading).toContain("इससे कमाई नहीं जुड़ती"); expect(reading).not.toContain("हाँ, सही है");
    const confirm = html(viewFor("IDLE", { stock: { status: "confirm", pieces: 60, source: "typed", opId: "s1", reduced: false } }));
    expect(button(confirm, "हाँ, सही है")).not.toContain("disabled");
  });
  it("on ?demo, sentences can stand in for speaking whenever the mic is free; never without ?demo", () => {
    const idle = viewFor("IDLE");
    expect(html(idle, { demo: true })).toContain("सिम्युलेशन"); expect(html(idle)).not.toContain("सिम्युलेशन");
    const confirm = viewFor("AWAITING_CONFIRM", {}, { draft: DRAFT, draftRevision: 2, confirmationRevision: 2 });
    expect(html(confirm, { demo: true })).toContain("छह नहीं, सात रुपये"); // the confirm-time sentences
    expect(html(viewFor("LISTENING", { listening: true }), { demo: true })).not.toContain("सिम्युलेशन"); // she is holding the mic
  });
});

describe("final design: keypad and figures", () => {
  const k = (field: KeypadState["field"], val: string): KeypadState => ({ field, label: "", val });
  it("rupees are exact paise, received may be zero, pieces and rate may not", () => {
    expect(keypadValue(k("rate", "6.50"))).toBe(650); expect(keypadValue(k("recv", "0"))).toBe(0);
    expect(keypadValue(k("rate", "0"))).toBeNull(); expect(keypadValue(k("pieces", "0"))).toBeNull(); expect(keypadValue(k("pieces", "20"))).toBe(20);
  });
  it("the keypad never takes more than 2 decimals, 7 characters, or a decimal for pieces", () => {
    let s = k("rate", "6.5"); s = pressKey(pressKey(s, "0"), "1"); expect(s.val).toBe("6.50");
    expect(pressKey(k("pieces", "12"), ".").val).toBe("12"); expect(pressKey(k("pieces", "1234567"), "8").val).toBe("1234567");
  });
  it("payments come from verified history with their own day; weeks, last 7 days and stock add up", () => {
    const base = savedBatch("1", { ...P01, rejectedCount: 0, source: "voice" }), values = { ...P01, rejectedCount: 0, source: "voice" } as const;
    const create = { kind: "create", batchId: "1", opId: "c1", expectedRevision: null, payload: { ...values, createdAt: "2026-11-29T09:00:00.000Z" } } as const;
    const pay = { kind: "add_payment", batchId: "1", opId: "p1", expectedRevision: 1, payload: { deltaPaise: 2000, source: "voice" } } as const;
    const b = { ...base, receivedPaise: 6000, createdAt: "2026-11-29T09:00:00.000Z", history: [
      { opId: "c1", kind: "create", time: "2026-11-29T09:00:00.000Z", before: null, after: values, change: create },
      { opId: "p1", kind: "add_payment", time: "2026-11-30T09:00:00.000Z", before: values, after: { ...values, receivedPaise: 6000 }, change: pay },
    ] } as const;
    expect(paymentsOf(b)).toEqual([{ day: "2026-11-29", paise: 4000, batchId: "1" }, { day: "2026-11-30", paise: 2000, batchId: "1" }]);
    expect(lastDays([b], "2026-11-30")).toMatchObject({ earn: 12000, recv: 6000, np: 2, pcs: 20, n: 1 });
    expect(weekStats([b], "2026-11-30")).toHaveLength(6);
    expect(stockStats([b], [{ id: "1", opId: "o", pieces: 60, source: "typed", createdAt: "2026-11-20T09:00:00.000Z" }])).toMatchObject({ inPcs: 60, outPcs: 20, left: 40 });
    expect(R(650)).toBe("₹6.50"); expect(R(120000)).toBe("₹1,200"); expect(R(undefined)).toBe("—");
  });
});

describe("final design: review fixes", () => {
  it("a draft that doesn't calculate shows '—', never a figure (₹200 received on ₹120 earned)", () => {
    const out = renderToString(<Receipt v={{ pieces: 20, ratePaise: 600, receivedPaise: 20000 }} title="नया काम" />).replace(/<!--.*?-->/g, "");
    expect(out).not.toContain("−₹80"); expect(out).not.toContain("₹120"); expect(out).toContain("—");
    const rejectedTooMany = renderToString(<Receipt v={{ pieces: 2, ratePaise: 600, receivedPaise: 0, rejectedCount: 5 }} title="x" />);
    expect(rejectedTooMany).not.toContain("₹12");
  });
  it("an unreadable store shows '—' and says so, never ₹0 or 'all paid'", () => {
    const out = html(viewFor("IDLE", { batches: { status: "UNREADABLE", reason: "test" } }), { desk: true });
    expect(out).not.toContain("₹0"); expect(out).toContain("हिसाब पढ़ा नहीं जा सका");
  });
  it("a sum past exact paise is '—' (null), never a dropped amount", () => {
    const huge = (id: string) => ({ ...savedBatch(id, { pieces: 1, rejectedCount: 0, ratePaise: 5_000_000_000_000_000, receivedPaise: 0, source: "voice" }), createdAt: "2026-11-29T09:00:00.000Z" });
    expect(monthStats([huge("1"), huge("2")], "2026-11-30").earn).toBeNull();
    expect(lastDays([huge("1"), huge("2")], "2026-11-30").earn).toBeNull();
  });
  it("no 'listening' while the mic is off, even if the workflow still says LISTENING", () => {
    const out = html(viewFor("LISTENING", { listening: false }));
    expect(out).not.toContain("बोलिए, फिर रोकें दबाइए"); expect(out).toContain("आज कौनसा काम दिया?");
  });
  it("with a draft open and no question the keypad can answer, the desktop keypad button is disabled", () => {
    const amend = { kind: "add_payment", target: { kind: "selected", batchId: "3" }, baseRevision: 1, paymentDeltaPaise: 5000, values: { ...P01, rejectedCount: 0, source: "voice" } } as const;
    const out = html(viewFor("AWAITING_CONFIRM", {}, { draft: amend, draftRevision: 2, confirmationRevision: 2 }), { desk: true });
    expect(out).toMatch(/<button[^>]*class="ibtn b"[^>]*disabled[^>]*aria-label="कीपैड से लिखें"/);
  });
  it("a rejected-pieces question can be answered with the keypad", () => {
    const amend = { kind: "set_rejected", target: { kind: "selected", batchId: "3" }, baseRevision: 1, paymentDeltaPaise: null, values: { ...P01, rejectedCount: 0, source: "voice" } } as const;
    const out = html(viewFor("DRAFT", { captions: [caption("clarify_field", { field: "rejectedCount", reason: "missing" }, "कितने पीस रिजेक्ट हुए?")] }, { draft: amend, requestedField: "rejectedCount" }));
    expect(out).toContain("कीपैड से बताएँ");
    expect(keypadValue({ field: "rej", label: "", val: "0" })).toBe(0);
  });
});

describe("final design: push-to-talk", () => {
  function handlers() {
    const calls: string[] = [];
    const props = pttProps({ pressTalk: () => calls.push("press"), releaseTalk: () => calls.push("release") }, () => calls.push("start"));
    return { calls, props };
  }
  const pointer = (button = 0) => ({ button, pointerId: 1, preventDefault: () => {}, currentTarget: { setPointerCapture: () => {} } }) as never;
  it("holding starts listening and letting go stops it; losing the pointer or focus always stops", () => {
    const { calls, props } = handlers();
    props.onPointerDown(pointer()); props.onPointerUp();
    props.onPointerDown(pointer()); props.onPointerCancel();
    props.onPointerDown(pointer()); props.onLostPointerCapture();
    props.onBlur();
    expect(calls).toEqual(["start", "press", "release", "start", "press", "release", "start", "press", "release", "release"]);
  });
  it("only the primary button or a touch starts it; a long press opens no menu", () => {
    const { calls, props } = handlers();
    props.onPointerDown(pointer(2));
    let prevented = false; props.onContextMenu({ preventDefault: () => { prevented = true; } });
    expect(calls).toEqual([]); expect(prevented).toBe(true);
  });
  it("holding Space or Enter talks once (no repeats) and letting go stops", () => {
    const { calls, props } = handlers();
    const key = (k: string, repeat = false) => ({ key: k, repeat, preventDefault: () => {} }) as never;
    props.onKeyDown(key(" ")); props.onKeyDown(key(" ", true)); props.onKeyUp(key(" "));
    props.onKeyDown(key("a"));
    expect(calls).toEqual(["start", "press", "release"]);
  });
  it("every mic button on the screen is push-to-talk", () => {
    const out = html(viewFor("IDLE"));
    expect(out).toMatch(/class="orb ptt/); expect(out).toMatch(/class="fab ptt/);
    expect(out).toContain("दबाकर बोलें"); expect(out).toContain("दबाए रखकर बोलिए");
  });
});
