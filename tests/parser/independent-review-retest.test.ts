// Independent black-box regressions derived from Bridge 8 findings 970/972.
import { describe, expect, it } from "vitest";
import type { DraftFields, ParseContext } from "../../src/contract";
import { parse } from "../../src/parser";
import { createWorkflow, transition } from "../../src/workflow";

const fresh: ParseContext = { state: "IDLE", draft: {}, requestedField: null, selectedBatchId: null };
const full = { pieces: 20, ratePaise: 600, receivedPaise: 4000 };
const rate: ParseContext = { ...fresh, state: "DRAFT", draft: { pieces: 20 }, requestedField: "ratePaise" };
const editing: ParseContext = { ...fresh, state: "AWAITING_CONFIRM", draft: full };
const draft = (fields: DraftFields) => ({ kind: "draft", intent: "create", fields, target: null });

describe("independent re-test of source-review fixes", () => {
  it.each([
    ["darjan ke tees rupaye", "dozen"], ["per dozen 30 rupees", "dozen"],
    ["har darjan tees rupaye", "dozen"], ["दर्जन के 30 रुपये", "dozen"],
    ["30 rupees per dozen", "dozen"], ["tees rupaye darjan", "dozen"],
    ["sau piece pe chhe rupaye", "per_100"], ["sau piece par chhe rupaye", "per_100"],
    ["100 पीस पर ₹6", "per_100"], ["१०० पीस पे ६ रुपये", "per_100"],
    ["per hundred 60 rupees", "per_100"], ["per 100 pieces 60 rupees", "per_100"],
    ["sainkde ke saath rupaye", "per_100"], ["saikde ke 60 rupaye", "per_100"],
    ["सैंकड़े के 60 रुपये", "per_100"], ["सैकड़े के 60 रुपये", "per_100"],
  ] as const)("B1 blocks unit-rate order/form %s", (text, basis) => {
    const result = parse(text, rate);
    expect(result).toMatchObject({ kind: "unsupported_rate_basis", basis });
    if (result.kind === "unsupported_rate_basis") {
      expect(result.fields).not.toHaveProperty("ratePaise");
      // The 100 in '100 pieces per rate' is a basis, not a new handover count.
      expect(result.fields.pieces === undefined || result.fields.pieces === 20).toBe(true);
    }
  });

  it.each([
    ["Sau piece diye, chhe rupaye har piece, sau rupaye mile", { pieces: 100, ratePaise: 600, receivedPaise: 10000 }],
    ["Bees piece diye, chhe rupaye har piece, sau rupaye mile", { ...full, receivedPaise: 10000 }],
    ["Ek sau bees piece diye, chhe rupaye har piece, sau rupaye mile", { pieces: 120, ratePaise: 600, receivedPaise: 10000 }],
    ["एक सौ बीस पीस दिए, छह रुपये हर पीस, सौ रुपये मिले", { pieces: 120, ratePaise: 600, receivedPaise: 10000 }],
  ] as const)("B1 control keeps ordinary/composed hundreds numeric: %s", (text, fields) => {
    expect(parse(text, fresh)).toEqual(draft(fields));
  });

  it("B2 never matches a confusable correction operand to the zero receipt", () => {
    const context: ParseContext = { ...editing, draft: { pieces: 20, ratePaise: 6000, receivedPaise: 0 } };
    const result = parse("saath nahi, chhe rupaye", context);
    expect(result).toMatchObject({ kind: "clarify", field: "correction_field" });
    if (result.kind === "clarify") expect(result.fields).toMatchObject(context.draft);
  });
  it.each(["9007199254740992 nahi, chhe rupaye", "1.234 nahi, chhe rupaye"])("B2 does not infer a correction field from unsafe/overprecise old %s", text => {
    const result = parse(text, { ...editing, draft: { ...full, receivedPaise: 0 } });
    expect(result.kind).toBe("clarify");
  });

  it.each([
    "chhe nahi saat rupaye, chaalis nahi pachaas mile",
    "saat ya aath rupaye har piece",
    "सात या आठ रुपये हर पीस",
  ])("B3 does not drop a second operation or select an alternative: %s", text => {
    expect(parse(text, editing).kind).toBe("clarify");
  });
  it.each(["do piece reject hue, pachaas rupaye aur mile", "दो पीस रिजेक्ट हुए, पचास रुपये और मिले"])("B3 rejects an unrepresentable combined operation without picking one: %s", text => {
    // Neither clarify nor not_understood executes either half. The contract
    // has no combined mutation intent; do not impose an unnecessary choice.
    expect(["clarify", "not_understood"]).toContain(parse(text, editing).kind);
  });
  it.each(["ek sau blarg rupaye", "एक सौ अज्ञात रुपये", "ek sau chhiyasile rupaye"])("B3 does not truncate a number at an unknown continuation: %s", text => {
    const result = parse(text, rate);
    expect(result.kind).toBe("clarify");
    if (result.kind === "clarify") expect(result.fields).not.toHaveProperty("ratePaise", 10000);
  });
  it.each([["एक सौ निन्यानबे रुपये", 19900], ["ek sau chhiyaasi rupaye", 18600], ["ek sau bees rupaye", 12000]] as const)("B3 reads the complete known number %s", (text, ratePaise) => {
    expect(parse(text, rate)).toEqual(draft({ ratePaise }));
  });

  it.each([[".5 rupaye", 50], [".05 rupaye", 5], ["₹.5", 50], [".५० रुपये", 50]] as const)("N1 never changes leading-decimal value in %s", (text, expectedPaise) => {
    const result = parse(text, rate);
    // Either exact conversion or explicit clarification is safe; ₹5 is not ₹.5.
    expect(["draft", "clarify"]).toContain(result.kind);
    if (result.kind === "draft") expect(result).toEqual(draft({ ratePaise: expectedPaise }));
  });
  it.each(["-.5 rupaye", "−.5 rupaye", "₹-.5", "-0.05 rupaye"])("N1 fails closed on a signed leading fraction: %s", text => {
    expect(parse(text, rate)).toMatchObject({ kind: "clarify", field: "ratePaise" });
  });

  it("S1 a rate on the explicitly selected batch is an amendment", () => {
    expect(parse("rate saat rupaye", { ...fresh, selectedBatchId: "3" })).toEqual({ kind: "draft", intent: "correct", fields: { ratePaise: 700 }, target: null });
  });
  it.each(["batch teen mein aur pachaas rupaye mile", "Batch teen mein pachaas rupaye aur mile"])("S2 accepts both payment word orders without an unknown-word false positive: %s", text => {
    expect(parse(text, { ...fresh, selectedBatchId: "4" })).toEqual({ kind: "add_payment", deltaPaise: 5000, target: { kind: "spoken", reference: "3" } });
  });
  it("S3 an unmarked correction-field answer keeps that question and the draft", () => {
    const result = parse("saat", { ...editing, state: "DRAFT", requestedField: "correction_field" });
    expect(result).toMatchObject({ kind: "clarify", field: "correction_field" });
    if (result.kind === "clarify") expect(result.fields).toMatchObject(full);
  });
  it("S4 incoming clarification keeps the actual open create draft and voids consent", () => {
    const first = transition(createWorkflow(), { type: "typed_fields", fields: full }).model;
    const ready = transition(first, { type: "readback_completed", draftRevision: first.draftRevision, reducedFunction: false }).model;
    const result = parse("bees piece aaye", editing);
    expect(result).toMatchObject({ kind: "incoming_or_handed_over", fields: full });
    const next = transition(ready, { type: "parsed", result });
    expect(next.model.draft?.values).toMatchObject(full);
    expect(next.model.confirmationRevision).toBeNull();
    expect(next.effects.some(e => e.type === "apply")).toBe(false);
  });

  it("keeps normal marker words after a batch number usable", () => {
    expect(parse("batch teen ka rate saat rupaye", fresh)).toEqual({ kind: "draft", intent: "correct", fields: { ratePaise: 700 }, target: { kind: "spoken", reference: "3" } });
  });
  it("keeps mixed rupee/paise amounts intact", () => {
    expect(parse("do rupaye pachaas paise har piece", rate)).toEqual(draft({ ratePaise: 250 }));
  });
});
