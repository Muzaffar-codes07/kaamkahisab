// Tests authored from the frozen inventory/contract before reading parser source.
import { describe, expect, it } from "vitest";
import type { ClarificationField, DraftFields, ParseContext, ParseResult } from "../../src/contract";
import { parse } from "../../src/parser";
import { createWorkflow, transition } from "../../src/workflow";
import { casesFor } from "../fixtures/acceptance";

const fresh: ParseContext = { state: "IDLE", draft: {}, requestedField: null, selectedBatchId: null };
const full = { pieces: 20, ratePaise: 600, receivedPaise: 4000 };
const ask = (requestedField: ClarificationField, draft: DraftFields = {}): ParseContext => ({ ...fresh, state: "DRAFT", requestedField, draft });
const draft = (fields: DraftFields, intent: "create" | "correct" = "create"): ParseResult => ({ kind: "draft", intent, fields, target: null });
const missing = (field: ClarificationField, fields: DraftFields): ParseResult => ({ kind: "clarify", field, reason: "missing", fields });

const frozen: Record<string, { context: ParseContext; result: ParseResult }> = {
  P01: { context: fresh, result: draft(full) },
  P02: { context: fresh, result: draft(full) },
  P03: { context: fresh, result: draft(full) },
  P04: { context: { ...fresh, state: "AWAITING_CONFIRM", draft: full }, result: draft({ ratePaise: 700 }, "correct") },
  P05: { context: fresh, result: missing("receivedPaise", { pieces: 20, ratePaise: 600 }) },
  P06: { context: ask("receivedPaise", { pieces: 20, ratePaise: 600 }), result: draft({ receivedPaise: 0 }) },
  P07: { context: ask("receivedPaise", { pieces: 20, ratePaise: 600 }), result: missing("receivedPaise", {}) },
  P08: { context: ask("ratePaise", { pieces: 20 }), result: draft({ ratePaise: 150 }) },
  P09: { context: ask("ratePaise", { pieces: 20 }), result: draft({ ratePaise: 125 }) },
  P10: { context: ask("ratePaise", { pieces: 20 }), result: { kind: "clarify", field: "ratePaise", reason: "ambiguous", fields: {} } },
};

function workflowContext(field: ClarificationField, fields: DraftFields): ParseContext {
  const questioned = transition(createWorkflow(), { type: "parsed", result: missing(field, fields) }).model;
  const listening = transition(questioned, { type: "listen", purpose: "clarify" }).model;
  const final = transition(listening, { type: "final_transcript", transcript: { sessionId: "independent-question", segmentId: 0, text: "answer" } });
  const effect = final.effects.find(e => e.type === "parse");
  if (!effect || effect.type !== "parse") throw new Error("Workflow did not request parsing");
  return effect.context;
}

describe("independent parser core", () => {
  for (const c of casesFor("parser").filter(c => c.id in frozen)) {
    it(`${c.id}: frozen utterance maps to legal ParseResult, without totals/consent`, () => {
      const result = parse(c.utterance ?? "", frozen[c.id]!.context);
      if (c.id === "P07" || c.id === "P10") {
        // On an existing question A merges prior values: either carrying those
        // same values or returning no new fields is legal. Do not over-specify B.
        const { fields: _fields, ...expected } = frozen[c.id]!.result as Extract<ParseResult, { kind: "clarify" }>;
        expect(result).toMatchObject(expected);
        if (result.kind === "clarify") for (const [key, value] of Object.entries(result.fields)) expect(frozen[c.id]!.context.draft[key as keyof DraftFields]).toBe(value);
      } else expect(result).toEqual(frozen[c.id]!.result);
    });
  }

  it("accepts the actual mixed hi-IN recogniser transcript", () => {
    expect(parse("20 पीस दिए ₹6 हर पीस ₹40 मिले", fresh)).toEqual(draft(full));
  });
  it.each([
    "  BEES   piece diye, CHHE rupaye har piece, CHAALIS rupaye mile  ",
    "20 piece diye, 6 rupaye har piece, 40 rupaye mile",
    "२० पीस दिए, ६ रुपये हर पीस, ४० रुपये मिले",
    "२० पीस दिए। ₹६ हर पीस। ₹४० मिले।",
  ])("normalises the supported scripts/digits/whitespace: %s", text => {
    expect(parse(text, fresh)).toEqual(draft(full));
  });
  it.each(["chhe", "chheh", "chhah"])("accepts the documented six variant %s", six => {
    expect(parse(`${six} rupaye`, ask("ratePaise"))).toEqual(draft({ ratePaise: 600 }));
  });

  it.each(["DRAFT", "LISTENING"] as const)("answers a pending receipt question in %s without choosing a batch", state => {
    const context = { ...workflowContext("receivedPaise", { pieces: 20, ratePaise: 600 }), state, selectedBatchId: "9" };
    expect(parse("kuch nahi", context)).toEqual(draft({ receivedPaise: 0 }));
    expect(parse("chaalis rupaye", context)).toEqual(draft({ receivedPaise: 4000 }));
  });
  it("preserves the workflow draft during silence", () => {
    const context = workflowContext("receivedPaise", { pieces: 20, ratePaise: 600 });
    const result = parse("   ", context);
    expect(result).toMatchObject({ kind: "clarify", field: "receivedPaise", reason: "missing" });
    const first = transition(createWorkflow(), { type: "parsed", result: missing("receivedPaise", context.draft) }).model;
    const next = transition(first, { type: "parsed", result });
    expect(next.model.draft?.values).toMatchObject(context.draft);
    expect(next.model.confirmationRevision).toBeNull();
  });
  it("feeds a target-less question answer into the actual workflow", () => {
    const first = transition(createWorkflow(), { type: "parsed", result: parse("Bees piece diye, chhe rupaye har piece", fresh) }).model;
    expect(first.requestedField).toBe("receivedPaise");
    const result = parse("kuch nahi", workflowContext("receivedPaise", { pieces: 20, ratePaise: 600 }));
    const second = transition(first, { type: "parsed", result });
    expect(second.model.state).toBe("READBACK");
    expect(second.model.draft?.values).toMatchObject({ pieces: 20, ratePaise: 600, receivedPaise: 0 });
    expect(second.model.confirmationRevision).toBeNull();
    expect(second.effects.some(e => e.type === "apply")).toBe(false);
  });
  it("corrects the open draft without dropping fields or reusing consent", () => {
    const first = transition(createWorkflow(), { type: "typed_fields", fields: full }).model;
    const confirmedReadback = transition(first, { type: "readback_completed", draftRevision: first.draftRevision, reducedFunction: false }).model;
    const context: ParseContext = { ...fresh, state: confirmedReadback.state, draft: full };
    const changed = transition(confirmedReadback, { type: "parsed", result: parse("Chhe nahi, saat rupaye", context) });
    expect(changed.model.state).toBe("READBACK");
    expect(changed.model.draft?.values).toMatchObject({ ...full, ratePaise: 700 });
    expect(changed.model.confirmationRevision).toBeNull();
    expect(changed.model.draftRevision).toBeGreaterThan(confirmedReadback.draftRevision);
    expect(changed.effects.some(e => e.type === "apply")).toBe(false);
  });

  it.each(["haan", "sahi hai", "हाँ", "सही है"])("recognises explicit confirmation: %s", text => {
    expect(parse(text, { ...fresh, state: "AWAITING_CONFIRM", draft: full })).toEqual({ kind: "confirm" });
  });
  it.each([
    ["batch do", "2"], ["do", "2"], ["2", "2"], ["dusra", "@ordinal:2"], ["दूसरा", "@ordinal:2"], ["second batch", "@ordinal:2"],
  ])("answers a batch question by voice: %s", (text, reference) => {
    expect(parse(text, { ...fresh, state: "DRAFT", requestedField: "batch" })).toEqual({
      kind: "query", target: { kind: "spoken", reference },
    });
  });
  it.each(["nahi", "नहीं", "galat hai", "गलत है", "sahi nahi hai", "सही नहीं है"])("asks what to correct after a negative read-back response: %s", text => {
    expect(parse(text, { ...fresh, state: "AWAITING_CONFIRM", draft: full })).toEqual({
      kind: "clarify", field: "correction_field", reason: "ambiguous", fields: full,
    });
  });
  it.each(["haan nahi", "हाँ नहीं", "sahi nahi hai", "nahi", "not haan", "haan 7 rupaye"])("does not confirm a negated or mixed statement: %s", text => {
    expect(parse(text, { ...fresh, state: "AWAITING_CONFIRM", draft: full }).kind).not.toBe("confirm");
  });
  it.each(["rehne do", "रहने दो", "रहने दीजिए", "cancel"])("recognises cancellation: %s", text => expect(parse(text, fresh)).toEqual({ kind: "cancel" }));
  it.each(["phir se sunao", "दोबारा सुनाओ", "repeat"])("recognises replay: %s", text => expect(parse(text, fresh)).toEqual({ kind: "replay" }));
  it.each(["", "   ", "kuch nahi", "nahi"])("does not invent a new zero receipt from context-free %j", text => {
    expect(parse(text, fresh).kind).not.toBe("draft");
  });

  it.each([
    ["Chaubees piece diye, tees rupaye darjan, kuch nahi mila", "dozen"],
    ["sau piece ke chhe rupaye", "per_100"], ["30 rupees per dozen", "dozen"],
    ["60 rupees per hundred", "per_100"], ["20 piece diye, 30 rupees per dozen, 0 rupaye mile", "dozen"],
  ] as const)("guards unsupported basis before accepting money: %s", (text, basis) => {
    expect(parse(text, ask("ratePaise"))).toMatchObject({ kind: "unsupported_rate_basis", basis });
  });
  it.each([
    ["Sau piece diye, chhe rupaye har piece, sau rupaye mile", { pieces: 100, ratePaise: 600, receivedPaise: 10000 }],
    ["Bees piece diye, chhe rupaye har piece, sau rupaye mile", { pieces: 20, ratePaise: 600, receivedPaise: 10000 }],
  ] as const)("keeps plain sau distinct from per-hundred: %s", (text, fields) => expect(parse(text, fresh)).toEqual(draft(fields)));

  it.each(["dedh piece", "1.5 piece", "१.५ पीस"])("never rounds fractional pieces: %s", text => {
    expect(parse(text, ask("pieces"))).toMatchObject({ kind: "clarify", field: "pieces", reason: "invalid" });
  });
  it.each(["1.234 rupaye", "१.२३४ रुपये", "6.001 rupaye"])("never rounds excess money precision: %s", text => {
    expect(parse(text, ask("ratePaise"))).toMatchObject({ kind: "clarify", field: "ratePaise", reason: "invalid" });
  });
  it.each([["0.29 rupaye", 29], ["6.01 rupaye", 601], ["1.25 rupaye", 125], ["dedh rupaya", 150], ["1,000 rupaye", 100000]] as const)("converts exact paise: %s", (text, ratePaise) => {
    expect(parse(text, ask("ratePaise"))).toEqual(draft({ ratePaise }));
  });
  it.each(["chhe ya saat", "chhe saat", "6 7", "saath rupaye", "sath rupaye", "1,25 rupaye"])("does not select one competing/confusable number: %s", text => {
    expect(parse(text, ask("ratePaise"))).toMatchObject({ kind: "clarify", field: "ratePaise", reason: "ambiguous" });
  });
  it.each([
    ["9007199254740992 piece", "pieces"], ["90071992547409.92 rupaye", "ratePaise"],
    ["-1 piece", "pieces"], ["-6 rupaye", "ratePaise"], ["₹-6", "ratePaise"],
    ["−1 piece", "pieces"], ["−6 rupaye", "ratePaise"],
  ] as const)("does not turn unsafe/negative input into valid fields: %s", (text, field) => {
    expect(parse(text, ask(field))).toMatchObject({ kind: "clarify", field });
  });
  it("does not collapse a range to a single piece count", () => {
    expect(parse("20-25 piece", ask("pieces"))).toMatchObject({ kind: "clarify", field: "pieces", reason: "ambiguous" });
  });
  it.each(["chhe ya saat rupaye har piece", "20 piece diye, 6 rupaye har piece, 40 rupaye mile, 50 rupaye", "20 piece diye, sixish rupaye har piece, 40 rupaye mile"])("does not silently accept unaccounted input as a complete create: %s", text => {
    const result = parse(text, fresh);
    expect(result.kind === "draft" && result.intent === "create" && result.fields.pieces !== undefined && result.fields.ratePaise !== undefined && result.fields.receivedPaise !== undefined).toBe(false);
  });
  it("does not mutate its context", () => {
    const context = Object.freeze({ ...ask("ratePaise", Object.freeze({ pieces: 20 })) });
    expect(() => parse("dedh rupaya", context)).not.toThrow();
    expect(context.draft).toEqual({ pieces: 20 });
  });
});
