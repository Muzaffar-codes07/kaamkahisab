// Lane A screens, rendered to HTML in Node (react-dom/server). Each test names its rule.
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { WorkflowState } from "../../src/contract";
import { App, AppScreen } from "../../src/app/App";
import type { AppActions, AppView, Caption } from "../../src/app/runtime";
import { HOLD_LONGER_HINT, STATUS_TEXT, TalkButton } from "../../src/app/screens";
import { createWorkflow } from "../../src/workflow";
import { makeRuntime } from "./fakes";

const noop = () => {};
const actions: AppActions = {
  pressTalk: noop, releaseTalk: noop, selectBatch: noop, typedFields: noop, setSimulation: noop,
  confirm: noop, cancel: noop, replay: noop, queryBalance: noop, queryTotal: noop, explain: noop, retry: noop,
  exportBackup: () => ({ status: "UNAVAILABLE", reason: "test" }), importBackup: () => ({ status: "UNAVAILABLE", added: 0, alreadyHere: 0, conflicts: 0, invalid: 0 }),
  setContractor: () => "UNAVAILABLE", loadSample: () => ({ status: "UNAVAILABLE" }), removeSample: () => ({ status: "UNAVAILABLE" }),
};

const DRAFT = { kind: "create", target: null, baseRevision: null, paymentDeltaPaise: null, values: { pieces: 20, ratePaise: 600, receivedPaise: 4000, source: "voice" } } as const;

function viewFor(state: WorkflowState, patch: Partial<AppView> = {}, model: object = {}): AppView {
  return {
    model: { ...createWorkflow(), state, ...model },
    batches: null, captions: [], interim: "", lastFinal: "", notReady: [], simulation: "none",
    listening: false, speaking: false, lastError: null, contractors: {}, sampleIds: [],
    capabilities: { recognition: true, synthesis: true, hindiVoices: [] }, voiceURI: null, reducedFunction: false, heardNothing: false,
    ...patch,
  };
}

const html = (view: AppView) => renderToString(<AppScreen view={view} actions={actions} />);
/** The opening tag of the first button whose label is `label`. */
const button = (markup: string, label: string) => {
  const end = markup.indexOf(`>${label}</button>`);
  return markup.slice(markup.lastIndexOf("<button", end), end + 1);
};

const ALL_STATES = Object.keys(STATUS_TEXT) as WorkflowState[];

describe("screens: status banner", () => {
  it.each(ALL_STATES)("status: %s shows its own status line", (state) => {
    const out = html(viewFor(state));
    expect(out).toContain(`data-state="${state}"`);
    expect(out).toContain(STATUS_TEXT[state].replace(/"/g, "&quot;"));
  });

  it("status: 'सेव हो गया' appears only in SAVED", () => {
    for (const state of ALL_STATES) {
      expect(html(viewFor(state)).includes("सेव हो गया")).toBe(state === "SAVED");
    }
  });

  it("status: a known failure and an uncertain save read differently", () => {
    expect(html(viewFor("SAVE_FAILED"))).toContain("सेव नहीं हुआ");
    expect(html(viewFor("UNVERIFIED"))).toContain("पक्का नहीं");
  });
});

describe("screens: one script for the worker (#23)", () => {
  it.each(ALL_STATES)("status: %s is written in Devanagari, with no Roman Hindi", (state) => {
    expect(STATUS_TEXT[state]).toMatch(/[\u0900-\u097F]/);
    expect(STATUS_TEXT[state]).not.toMatch(/[A-Za-z]/);
  });
  it("the idle screen has no Roman-Hindi labels left", () => {
    const out = html(viewFor("IDLE")).replace(/<[^>]*>/g, " ");
    for (const roman of ["Dabaa", "boliye", "Haan", "Dobara", "Rehne", "Aapki", "Sun rahe"]) expect(out).not.toContain(roman);
  });
});

describe("screens: captions and what was heard", () => {
  it("captions: each reply's text is shown exactly, in order, in a live region", () => {
    const captions: Caption[] = [
      { replyId: "unreadable_record", values: {}, text: "Batch saat ka record padha nahi ja raha.", developerFallback: false },
      { replyId: "clarify_field", values: {}, text: "Kaunsa batch?", developerFallback: false },
    ];
    const out = html(viewFor("IDLE", { captions }));
    expect(out).toContain('aria-live="polite"');
    expect(out.indexOf("Batch saat ka record")).toBeLessThan(out.indexOf("Kaunsa batch?"));
  });

  it("captions: a developer fallback is visibly marked as not spoken", () => {
    const out = html(viewFor("READBACK", { captions: [{ replyId: "readback", values: {}, text: "[dev] readback pieces=20", developerFallback: true }] }));
    expect(out).toContain("DEV · not spoken");
    expect(out).toContain('class="caption dev"');
  });

  it("heard: a press that heard nothing shows the hold-longer hint, but not while listening again", () => {
    const hint = HOLD_LONGER_HINT.replace(/"/g, "&quot;");
    expect(html(viewFor("IDLE", { heardNothing: true }))).toContain(hint);
    expect(html(viewFor("LISTENING", { heardNothing: true, listening: true }))).not.toContain(hint);
    expect(html(viewFor("IDLE"))).not.toContain(hint);
  });

  it("heard: interim text and the final text are shown apart", () => {
    const out = html(viewFor("LISTENING", { interim: "bees pi", lastFinal: "bees piece diye" }));
    expect(out).toMatch(/class="interim"[^>]*>bees pi</);
    expect(out).toMatch(/class="final"[\s\S]*bees piece diye/);
  });
});

describe("screens: talk button and consent controls", () => {
  it.each(["READBACK", "SAVING", "UNVERIFIED"] as const)("mic: the talk button is disabled in %s", (state) => {
    expect(button(html(viewFor(state)), "दबाकर बोलिए")).toContain("disabled");
  });

  it("mic: the talk button is disabled while the app is speaking, and pressed while listening", () => {
    expect(button(html(viewFor("IDLE", { speaking: true })), "दबाकर बोलिए")).toContain("disabled");
    expect(html(viewFor("LISTENING", { listening: true }))).toContain('aria-pressed="true"');
  });

  it("consent: the on-screen 'Haan' is enabled only for a completed current read-back", () => {
    const ready = viewFor("AWAITING_CONFIRM", {}, { draft: DRAFT, draftRevision: 2, confirmationRevision: 2 });
    const stale = viewFor("AWAITING_CONFIRM", {}, { draft: DRAFT, draftRevision: 3, confirmationRevision: 2 });
    expect(button(html(ready), "हाँ, सही है")).not.toContain("disabled");
    expect(button(html(stale), "हाँ, सही है")).toContain("disabled");
    expect(button(html(viewFor("READBACK", {}, { draft: DRAFT })), "हाँ, सही है")).toContain("disabled");
  });

  it("privacy: the notice covers outgoing audio, network-voice replies and local-only storage", () => {
    const out = html(viewFor("IDLE"));
    expect(out).toContain("स्पीच सर्विस");
    expect(out).toContain("नेटवर्क वॉइस");
    expect(out).toContain("सिर्फ़ इस फ़ोन के ब्राउज़र");
  });
});

describe("screens: hold-to-talk handlers", () => {
  type Handlers = Record<string, (e: object) => void>;
  function talk() {
    const calls: string[] = [];
    const element = TalkButton({
      view: viewFor("IDLE"),
      actions: { pressTalk: () => calls.push("press"), releaseTalk: () => calls.push("release") },
    });
    return { calls, on: element.props as Handlers };
  }
  const key = (k: string, repeat = false) => {
    const e = { key: k, repeat, prevented: false, preventDefault() { this.prevented = true; } };
    return e;
  };

  it("hold-to-talk: only the primary button starts listening", () => {
    const { calls, on } = talk();
    on.onPointerDown!({ button: 2, pointerId: 1, currentTarget: {} });
    on.onPointerDown!({ button: 0, pointerId: 1, currentTarget: { setPointerCapture() {} } });
    expect(calls).toEqual(["press"]);
  });

  it.each(["onPointerUp", "onPointerCancel", "onLostPointerCapture", "onBlur"])("hold-to-talk: %s releases the mic", (handler) => {
    const { calls, on } = talk();
    on[handler]!({});
    expect(calls).toEqual(["release"]);
  });

  it("hold-to-talk: Space/Enter always block the browser default; a held key starts listening once", () => {
    const { calls, on } = talk();
    const first = key(" "), repeat = key(" ", true), up = key(" ");
    on.onKeyDown!(first);
    on.onKeyDown!(repeat);
    on.onKeyUp!(up);
    expect([first.prevented, repeat.prevented, up.prevented]).toEqual([true, true, true]);
    expect(calls).toEqual(["press", "release"]);
    const other = key("a");
    on.onKeyDown!(other);
    expect(other.prevented).toBe(false);
  });
});

describe("screens: wired to the runtime", () => {
  it("App renders the runtime's current view", async () => {
    const { runtime } = makeRuntime();
    runtime.dispatch({ type: "final_transcript", transcript: { sessionId: "s1", segmentId: 0, text: "bees piece diye chhe rupaye chaalis mile" } });
    await runtime.idle();
    const out = renderToString(<App runtime={runtime} />);
    expect(out).toContain('data-state="AWAITING_CONFIRM"');
    expect(out).toContain(runtime.view().captions[0]!.text);
  });
});

describe("app screen: testing aids stay out of the worker's way", () => {
  it("save-outcome simulations are hidden unless the demo flag is set", () => {
    expect(html(viewFor("IDLE"))).not.toContain("Demo simulations");
    expect(renderToString(<AppScreen view={viewFor("IDLE")} actions={actions} demo />)).toContain("Demo simulations");
  });
});
