// Lane B: one regression per task 18 review finding (Bridge thread 8 msg 970) plus Codex's N1
// note (msg 972). Parser-level checks, and end-to-end checks where the review saw a bad save.
import { describe, expect, it } from "vitest";
import type { BatchValues, ClarificationField, DraftFields, FrozenChange, ParseContext, WorkflowModel } from "../../src/contract";
import { parse } from "../../src/parser";
import { apply, readBatch } from "../../src/store";
import { createWorkflow, transition } from "../../src/workflow";
import { withMemoryStorage } from "../money-store/memory-storage";

const D = { pieces: 20, ratePaise: 600, receivedPaise: 4000 };
const asked = (requestedField: ClarificationField, draft: DraftFields = { pieces: 20 }): ParseContext =>
  ({ state: "DRAFT", draft, requestedField, selectedBatchId: null });
const confirming = (draft: DraftFields = D, selectedBatchId: string | null = null): ParseContext =>
  ({ state: "AWAITING_CONFIRM", draft, requestedField: null, selectedBatchId });
const idle = (selectedBatchId: string | null = null): ParseContext =>
  ({ state: "IDLE", draft: {}, requestedField: null, selectedBatchId });

/** Speaks lines through the real workflow, money and store; returns the final model. */
function speak(lines: readonly string[], selected?: string): WorkflowModel {
  let model = createWorkflow();
  const feed = (event: Parameters<typeof transition>[1]) => {
    const next = transition(model, event);
    model = next.model;
    for (const e of next.effects) {
      if (e.type === "parse") feed({ type: "parsed", result: parse(e.text, e.context) });
      if (e.type === "apply") feed({ type: "apply_result", opId: e.change.opId, result: apply(e.change) });
    }
  };
  if (selected) feed({ type: "select_batch", batchId: selected });
  lines.forEach((text, segmentId) => {
    feed({ type: "listen", purpose: "create" });
    feed({ type: "final_transcript", transcript: { sessionId: "mic", segmentId, text } });
    if (model.state === "READBACK") feed({ type: "readback_completed", draftRevision: model.draftRevision, reducedFunction: false });
  });
  return model;
}

function seed3(values: Partial<BatchValues> = {}): void {
  const change: FrozenChange = {
    kind: "create", batchId: "3", opId: "seed-3", expectedRevision: null,
    payload: { pieces: 20, rejectedCount: 0, ratePaise: 600, receivedPaise: 4000, source: "voice", ...values, createdAt: "2026-11-29T00:00:00Z" },
  };
  expect(apply(change)).toMatchObject({ status: "VERIFIED" });
}

describe("B1: a per-dozen or per-hundred rate fails closed in any word order", () => {
  it.each([
    ["darjan ke tees rupaye", "dozen"], ["per dozen 30 rupees", "dozen"], ["har darjan tees rupaye", "dozen"],
    ["दर्जन के 30 रुपये", "dozen"], ["sainkde ke chhe rupaye", "per_100"], ["सैकड़े के 6 रुपये", "per_100"],
    ["sau piece pe chhe rupaye", "per_100"], ["100 पीस पर ₹6", "per_100"], ["per 100 pieces 60 rupees", "per_100"],
  ])("asked the rate: %s → %s, no rate and no piece count", (utterance, basis) => {
    const r = parse(utterance, asked("ratePaise"));
    expect(r).toMatchObject({ kind: "unsupported_rate_basis", basis });
    if (r.kind === "unsupported_rate_basis") {
      expect(r.fields.ratePaise).toBeUndefined();
      expect(r.fields.pieces).toBeUndefined();
    }
  });
  it.each(["chaubees piece, har darjan tees rupaye, chaalis mile", "24 पीस हर दर्जन ₹30 ₹40 मिले"])("new batch: %s keeps no rate", (u) => {
    const r = parse(u, idle());
    expect(r.kind).toBe("unsupported_rate_basis");
    if (r.kind === "unsupported_rate_basis") expect(r.fields.ratePaise).toBeUndefined();
  });
  it("plain sau and composed hundreds are still numbers (P13/P14)", () => {
    expect(parse("Sau piece diye, chhe rupaye har piece, sau rupaye mile", idle()))
      .toMatchObject({ kind: "draft", fields: { pieces: 100, ratePaise: 600, receivedPaise: 10000 } });
    expect(parse("do sau piece diye, saadhe teen rupaye har piece, ek hazaar rupaye mile", idle()))
      .toMatchObject({ kind: "draft", fields: { pieces: 200, ratePaise: 350, receivedPaise: 100000 } });
  });
  it("end to end: \"darjan ke tees rupaye\" never saves ₹30 a piece", () => {
    withMemoryStorage(() => {
      const m = speak(["Bees piece diye, chaalis rupaye mile", "darjan ke tees rupaye", "haan"]);
      expect(m.draft?.values.ratePaise).toBeUndefined();
      expect(readBatch("1")).toEqual({ status: "ABSENT" });
    });
  });
});

describe("B2: a confusable old value never picks a field", () => {
  it("\"saath nahi, chhe rupaye\" with received 0 asks which value", () => {
    const draft = { pieces: 20, ratePaise: 6000, receivedPaise: 0 };
    expect(parse("saath nahi, chhe rupaye", confirming(draft)))
      .toEqual({ kind: "clarify", field: "correction_field", reason: "ambiguous", fields: draft });
  });
});

describe("B3: no number is dropped, cut short or chosen between", () => {
  it("two corrections at once ask which value", () => {
    expect(parse("chhe nahi saat rupaye, chaalis nahi pachaas mile", confirming()))
      .toMatchObject({ kind: "clarify", field: "correction_field", reason: "ambiguous", fields: D });
    expect(parse("chhe nahi saat ya aath rupaye", confirming()))
      .toMatchObject({ kind: "clarify", field: "correction_field", fields: D });
  });
  it("rejected pieces with another number are not half-applied", () => {
    expect(parse("do piece reject hue, pachaas rupaye aur mile", idle("3"))).toEqual({ kind: "not_understood" });
  });
  it.each([["एक सौ निन्यानबे रुपये", 19900], ["ek sau chhiyaasi rupaye", 18600]])("%s is read whole (%i paise)", (u, paise) => {
    expect(parse(u, asked("receivedPaise"))).toMatchObject({ kind: "draft", fields: { receivedPaise: paise } });
  });
  it("a number cut short by an unknown word is not trusted", () => {
    expect(parse("ek sau xyzabc rupaye", asked("receivedPaise"))).toMatchObject({ kind: "clarify", field: "receivedPaise", reason: "ambiguous" });
  });
  it("\"ya\" never picks one alternative", () => {
    // The draft is carried, but never the value being asked about (see "asked value" below).
    expect(parse("saat ya aath rupaye har piece", confirming()))
      .toEqual({ kind: "clarify", field: "ratePaise", reason: "ambiguous", fields: { pieces: 20, receivedPaise: 4000 } });
    const r = parse("Tees piece diye, saat ya aath rupaye har piece", idle());
    expect(r).toMatchObject({ kind: "clarify", field: "ratePaise", reason: "ambiguous" });
    if (r.kind === "clarify") expect(r.fields.ratePaise).toBeUndefined();
  });
  it("end to end: \"एक सौ निन्यानबे\" saves ₹199, not ₹100", () => {
    withMemoryStorage(() => {
      const m = speak(["Bees piece diye, das rupaye har piece", "एक सौ निन्यानबे रुपये", "haan"]);
      expect(m.state).toBe("SAVED");
      expect(readBatch("1")).toMatchObject({ status: "FOUND", batch: { receivedPaise: 19900 } });
    });
  });
});

describe("N1: a leading decimal point keeps its value", () => {
  it.each([[".5 rupaye", 50], [".05 rupaye", 5], ["₹.5", 50], ["0.5 rupaye", 50]])("%s → %i paise", (u, paise) => {
    expect(parse(u, asked("ratePaise"))).toMatchObject({ kind: "draft", fields: { ratePaise: paise } });
  });
  it("a signed leading decimal is invalid", () => {
    expect(parse("-.5 rupaye", asked("ratePaise"))).toMatchObject({ kind: "clarify", field: "ratePaise", reason: "invalid" });
  });
});

describe("S1–S4", () => {
  it("S1: a rate change with a batch selected and no draft is a correction, not a new batch", () => {
    expect(parse("rate saat rupaye", idle("3"))).toEqual({ kind: "draft", intent: "correct", fields: { ratePaise: 700 }, target: null });
    withMemoryStorage(() => {
      seed3();
      const m = speak(["rate saat rupaye", "haan"], "3");
      expect(m.state).toBe("SAVED");
      expect(readBatch("3")).toMatchObject({ status: "FOUND", batch: { ratePaise: 700, revision: 2 } });
      expect(readBatch("4")).toEqual({ status: "ABSENT" });
    });
  });
  it("S2: \"aur\" before the amount is still an extra payment", () => {
    expect(parse("batch teen mein aur pachaas rupaye mile", idle()))
      .toEqual({ kind: "add_payment", deltaPaise: 5000, target: { kind: "spoken", reference: "3" } });
  });
  it("S3: an unmarked number answering \"which value?\" asks again", () => {
    expect(parse("pachaas rupaye", { ...asked("correction_field", D) }))
      .toEqual({ kind: "clarify", field: "correction_field", reason: "ambiguous", fields: D });
  });
  it("S4: incoming pieces during a read-back keep the open draft", () => {
    expect(parse("bees piece aaye", confirming())).toEqual({ kind: "incoming_or_handed_over", fields: D });
  });
});

describe("re-verification of 331b650: regressions from the fixes", () => {
  it("REG-1: a new batch that mentions rejected pieces is still a new batch", () => {
    expect(parse("Bees piece diye, do reject hue, chhe rupaye har piece, chaalis rupaye mile", idle()))
      .toEqual({ kind: "draft", intent: "create", target: null, fields: { pieces: 20, rejectedCount: 2, ratePaise: 600, receivedPaise: 4000 } });
  });
  it("REG-2: \"aur chaalis rupaye mile\" during a new batch's read-back asks, never pays a saved batch", () => {
    expect(parse("aur chaalis rupaye mile", confirming())).toEqual({ kind: "clarify", field: "correction_field", reason: "ambiguous", fields: D });
    withMemoryStorage(() => {
      seed3();
      const m = speak(["Bees piece diye, chhe rupaye har piece, chaalis rupaye mile", "aur chaalis rupaye mile", "haan"], "3");
      expect(readBatch("3")).toMatchObject({ status: "FOUND", batch: { receivedPaise: 4000, revision: 1 } });
      expect(m.state).not.toBe("SAVED");
    });
  });
  it("REG-3: \"har piece par\" is a per-piece rate, and \"par\" meaning \"but\" changes nothing", () => {
    for (const u of ["bees piece diye, har piece par chhe rupaye, chaalis rupaye mile", "20 पीस दिए हर पीस पर ₹6 ₹40 मिले"]) {
      expect(parse(u, idle())).toEqual({ kind: "draft", intent: "create", target: null, fields: { pieces: 20, ratePaise: 600, receivedPaise: 4000 } });
    }
    expect(parse("bees piece diye par chaalis rupaye mile", idle()))
      .toEqual({ kind: "clarify", field: "ratePaise", reason: "missing", fields: { pieces: 20, receivedPaise: 4000 } });
  });
  it("REG-4: \"har ek piece ke chhe rupaye\" is a per-piece rate", () => {
    expect(parse("bees piece diye, har ek piece ke chhe rupaye, chaalis rupaye mile", idle()))
      .toMatchObject({ kind: "draft", intent: "create", fields: { pieces: 20, ratePaise: 600, receivedPaise: 4000 } });
  });
  it("REG-5: \"Rs.6\" is ₹6 and \"batch no.3\" keeps its batch", () => {
    expect(parse("Rs.6 har piece", asked("ratePaise"))).toMatchObject({ kind: "draft", fields: { ratePaise: 600 } });
    expect(parse("batch no.3 mein pachaas rupaye aur mile", idle()))
      .toEqual({ kind: "add_payment", deltaPaise: 5000, target: { kind: "spoken", reference: "3" } });
  });
  it("\"do darjan piece\" asks the count; it is neither 2 pieces nor a per-dozen rate", () => {
    const r = parse("do darjan piece diye, chhe rupaye har piece, chaalis rupaye mile", idle());
    expect(r).toEqual({ kind: "clarify", field: "pieces", reason: "ambiguous", fields: { ratePaise: 600, receivedPaise: 4000 } });
  });
  it("S4: incoming pieces in a full sentence keep the rate and amount for after the question", () => {
    expect(parse("bees piece aaye, chhe rupaye har piece, chaalis rupaye mile", idle()))
      .toEqual({ kind: "incoming_or_handed_over", fields: { pieces: 20, ratePaise: 600, receivedPaise: 4000 } });
  });
});

describe("PR #16 review (Muzaffar, at 6e035ac): requested changes", () => {
  const seedAs = (batchId: string) => {
    const change: FrozenChange = {
      kind: "create", batchId, opId: `seed-${batchId}`, expectedRevision: null,
      payload: { pieces: 20, rejectedCount: 0, ratePaise: 600, receivedPaise: 4000, source: "voice", createdAt: "2026-11-29T00:00:00Z" },
    };
    expect(apply(change)).toMatchObject({ status: "VERIFIED" });
  };
  const unchanged = (batchId: string) => expect(readBatch(batchId)).toMatchObject({ status: "FOUND", batch: { receivedPaise: 4000, revision: 1 } });

  it.each(["batch teen ya chaar mein pachaas rupaye aur mile", "batch minus chaar mein pachaas rupaye aur mile", "batch teen aur batch chaar mein pachaas rupaye aur mile"])(
    "1 [P1] an unclear named batch asks which, never the selection or the first: %s", (utterance) => {
      expect(parse(utterance, idle("5"))).toEqual({ kind: "clarify", field: "batch", reason: "ambiguous", fields: {} });
      withMemoryStorage(() => {
        seedAs("3"); seedAs("4"); seedAs("5");
        speak([utterance, "haan"], "5");
        unchanged("3"); unchanged("4"); unchanged("5");
      });
    });
  it("1 [P1] a clear named batch still wins over the selection", () => {
    expect(parse("batch teen mein pachaas rupaye aur mile", idle("5")))
      .toEqual({ kind: "add_payment", deltaPaise: 5000, target: { kind: "spoken", reference: "3" } });
  });

  it.each(["batch teen mein pachaas rupaye aur mile, chaalis rupaye mile", "batch teen mein pachaas rupaye aur mile, bees"])(
    "2 [P2] an extra payment with other numbers prepares nothing: %s", (utterance) => {
      expect(parse(utterance, idle())).toEqual({ kind: "not_understood" });
      withMemoryStorage(() => {
        seedAs("3");
        speak([utterance, "haan"]);
        unchanged("3");
      });
    });

  it.each(["6 rupaye -50 paise", "6 rupaye minus pachaas paise"])("3 [P2] a negative paise part is invalid, not ₹6.50: %s", (utterance) => {
    expect(parse(utterance, asked("ratePaise"))).toMatchObject({ kind: "clarify", field: "ratePaise", reason: "invalid" });
    const r = parse(`bees piece diye, ${utterance} har piece, chaalis rupaye mile`, idle());
    expect(r.kind).toBe("clarify");
    if (r.kind === "clarify") expect(r.fields.ratePaise).toBeUndefined();
  });
  it("3 [P2] positive control: 6 rupaye 50 paise is ₹6.50", () => {
    expect(parse("6 rupaye 50 paise", asked("ratePaise"))).toMatchObject({ kind: "draft", fields: { ratePaise: 650 } });
  });

  it.each(["cancel nahi", "rehne do nahi"])("4 [P2] a negated cancel keeps the draft: %s", (utterance) => {
    expect(parse(utterance, confirming())).toEqual({ kind: "not_understood" });
    withMemoryStorage(() => {
      const m = speak(["Bees piece diye, chhe rupaye har piece, chaalis rupaye mile", utterance]);
      expect(m.draft?.values).toMatchObject({ pieces: 20, ratePaise: 600, receivedPaise: 4000 });
    });
  });
  it("4 [P2] affirmative cancel still cancels", () => {
    for (const u of ["rehne do", "रहने दो", "cancel"]) expect(parse(u, confirming())).toEqual({ kind: "cancel" });
  });
});

describe("PR #16 re-review (Muzaffar, at cb180b0): mixed amendments", () => {
  const seed3plain = () => {
    const change: FrozenChange = {
      kind: "create", batchId: "3", opId: "seed-3", expectedRevision: null,
      payload: { pieces: 20, rejectedCount: 0, ratePaise: 600, receivedPaise: 4000, source: "voice", createdAt: "2026-11-29T00:00:00Z" },
    };
    expect(apply(change)).toMatchObject({ status: "VERIFIED" });
  };
  it.each([
    "batch teen mein pachaas rupaye aur mile, saat rupaye har piece",
    "batch teen ka rate saat rupaye, pachaas rupaye aur mile",
    "batch teen ka rate saat rupaye, do piece reject hue",
  ])("a payment or rejected count together with a rate change prepares neither half: %s", (utterance) => {
    expect(parse(utterance, idle("3"))).toEqual({ kind: "not_understood" });
    withMemoryStorage(() => {
      seed3plain();
      const m = speak([utterance, "haan"], "3");
      expect(m.state).not.toBe("SAVED");
      expect(readBatch("3")).toMatchObject({ status: "FOUND", batch: { ratePaise: 600, receivedPaise: 4000, rejectedCount: 0, revision: 1 } });
    });
  });
  it("controls: single amendments and full new batches still work", () => {
    expect(parse("batch teen ka rate saat rupaye", idle()))
      .toEqual({ kind: "draft", intent: "correct", fields: { ratePaise: 700 }, target: { kind: "spoken", reference: "3" } });
    expect(parse("batch teen mein pachaas rupaye aur mile", idle()))
      .toEqual({ kind: "add_payment", deltaPaise: 5000, target: { kind: "spoken", reference: "3" } });
    expect(parse("Bees piece diye, chhe rupaye har piece, chaalis rupaye aur mile", idle()))
      .toEqual({ kind: "draft", intent: "create", target: null, fields: { pieces: 20, ratePaise: 600, receivedPaise: 4000 } });
    expect(parse("Bees piece diye, chhe rupaye har piece, chaalis rupaye mile", idle()))
      .toEqual({ kind: "draft", intent: "create", target: null, fields: { pieces: 20, ratePaise: 600, receivedPaise: 4000 } });
  });
});

describe("Codex task 20: \"mat\" negates a cancel", () => {
  it.each(["cancel mat karo", "rehne mat do", "कैंसल मत करो"])("%s keeps the draft", (utterance) => {
    // Never a cancel; "not understood" or a question both keep the open draft.
    expect(parse(utterance, confirming()).kind).not.toBe("cancel");
    withMemoryStorage(() => {
      const m = speak(["Bees piece diye, chhe rupaye har piece, chaalis rupaye mile", utterance]);
      expect(m.draft?.values).toMatchObject({ pieces: 20, ratePaise: 600, receivedPaise: 4000 });
    });
  });
});

describe("PR #16 re-review (Muzaffar, at 9e93d1b): follow-ups to an open amendment", () => {
  const seedPlain3 = () => {
    const change: FrozenChange = {
      kind: "create", batchId: "3", opId: "seed-3", expectedRevision: null,
      payload: { pieces: 20, rejectedCount: 0, ratePaise: 600, receivedPaise: 4000, source: "voice", createdAt: "2026-11-29T00:00:00Z" },
    };
    expect(apply(change)).toMatchObject({ status: "VERIFIED" });
  };
  const untouched = () => expect(readBatch("3"))
    .toMatchObject({ status: "FOUND", batch: { ratePaise: 600, receivedPaise: 4000, rejectedCount: 0, revision: 1 } });

  it.each(["batch teen ka rate aath rupaye", "batch teen mein teen piece reject hue"])(
    "after \"%s\", a two-change follow-up asks again and \"haan\" saves nothing", (first) => {
      withMemoryStorage(() => {
        seedPlain3();
        const m = speak([first, "saat rupaye har piece, do piece reject hue", "haan"], "3");
        expect(m.state).not.toBe("SAVED");
        untouched();
      });
    });
  it("a two-change follow-up to an open amendment is a question, carrying the draft", () => {
    const amend = { pieces: 20, ratePaise: 800, receivedPaise: 4000, rejectedCount: 0 };
    expect(parse("saat rupaye har piece, do piece reject hue", confirming(amend, "3")))
      .toEqual({ kind: "clarify", field: "correction_field", reason: "ambiguous", fields: amend });
  });
  it("an answer to \"which value?\" with two values asks again", () => {
    expect(parse("saat rupaye har piece, do piece reject hue", { ...asked("correction_field", D) }))
      .toEqual({ kind: "clarify", field: "correction_field", reason: "ambiguous", fields: D });
  });
  it("an answer to a field question that adds another value asks the field again", () => {
    expect(parse("chhe rupaye har piece, do piece reject hue", asked("ratePaise", { pieces: 20, receivedPaise: 4000 })))
      .toEqual({ kind: "clarify", field: "ratePaise", reason: "ambiguous", fields: { pieces: 20, receivedPaise: 4000 } });
  });
  it("controls: a single-field follow-up to an open amendment still saves", () => {
    withMemoryStorage(() => {
      seedPlain3();
      const m = speak(["batch teen ka rate aath rupaye", "saat rupaye har piece", "haan"], "3");
      expect(m.state).toBe("SAVED");
      expect(readBatch("3")).toMatchObject({ status: "FOUND", batch: { ratePaise: 700, rejectedCount: 0, revision: 2 } });
    });
  });
  it("controls: a complete new batch is not limited", () => {
    expect(parse("Bees piece diye, do reject hue, chhe rupaye har piece, chaalis rupaye mile", idle()))
      .toEqual({ kind: "draft", intent: "create", target: null, fields: { pieces: 20, rejectedCount: 2, ratePaise: 600, receivedPaise: 4000 } });
  });
});

describe("PR #38 review: a question never sends back the value it asks about", () => {
  it.each([
    ["saat ya aath rupaye har piece", "ratePaise"],
    ["saath rupaye har piece", "ratePaise"],
    ["bees ya pachchees piece", "pieces"],
  ] as const)("during the read-back, %s asks %s without the old value", (utterance, field) => {
    const r = parse(utterance, confirming());
    expect(r).toMatchObject({ kind: "clarify", field });
    if (r.kind === "clarify") expect(r.fields).not.toHaveProperty(field);
  });
  it("an invalid corrected value is asked again without the old value", () => {
    const r = parse("chhe nahi, 1.234 rupaye", confirming());
    expect(r).toMatchObject({ kind: "clarify", field: "ratePaise", reason: "invalid" });
    if (r.kind === "clarify") expect(r.fields).toEqual({ pieces: 20, receivedPaise: 4000 });
  });
  it("end to end: the old rate is gone from the draft while the rate is asked, and the answer completes it", () => {
    withMemoryStorage(() => {
      const m = speak(["Bees piece diye, chhe rupaye har piece, chaalis rupaye mile", "saat ya aath rupaye har piece"]);
      expect(m.state).toBe("DRAFT");
      expect(m.draft?.values).toMatchObject({ pieces: 20, receivedPaise: 4000 });
      expect(m.draft?.values.ratePaise).toBeUndefined();
      const done = speak(["Bees piece diye, chhe rupaye har piece, chaalis rupaye mile", "saat ya aath rupaye har piece", "saat rupaye", "haan"]);
      expect(done.state).toBe("SAVED");
      expect(readBatch("1")).toMatchObject({ status: "FOUND", batch: { pieces: 20, ratePaise: 700, receivedPaise: 4000 } });
    });
  });
  it("a new batch spoken during a read-back carries nothing from the old draft", () => {
    const r = parse("Tees piece diye, saat ya aath rupaye har piece", confirming());
    expect(r).toEqual({ kind: "clarify", field: "ratePaise", reason: "ambiguous", fields: { pieces: 30 } });
  });
});

describe("phone transcripts from the 29 Nov runs (PR #41 notes)", () => {
  const rateAsked = (r: ReturnType<typeof parse>) => {
    expect(r).toMatchObject({ kind: "clarify", field: "ratePaise", reason: "ambiguous" });
    if (r.kind === "clarify") expect(r.fields).not.toHaveProperty("ratePaise");
  };
  it.each(["साथ या आठ रुपए हर पीस", "साथ या ₹8 हरपीज", "सत या आठ रुपए हर पीस", "आठ या सत रुपए हर पीस"])(
    "\"%s\" (one alternative misheard or unknown) asks which rate, never picks one", (utterance) => {
      rateAsked(parse(utterance, confirming()));
    });
  it.each(["आठ हर पीस", "आठ रूपीज हर पीस", "8 रूपीज हर पीस"])("\"%s\" is a rate per piece, never a piece count", (utterance) => {
    expect(parse(utterance, confirming())).toEqual({ kind: "draft", intent: "correct", target: null, fields: { ratePaise: 800 } });
  });
  it.each(["20 पीस दिए ₹6 हरपीज ₹40 मिले", "20 पीस दिए ₹6 हर्पीज ₹40 मिले"])("\"%s\": run-together हर पीस still marks the rate", (utterance) => {
    expect(parse(utterance, idle())).toEqual({ kind: "draft", intent: "create", target: null, fields: { pieces: 20, ratePaise: 600, receivedPaise: 4000 } });
  });
  it("end to end: \"साथ या आठ रुपए हर पीस\" during the read-back asks the rate and saves nothing until answered", () => {
    withMemoryStorage(() => {
      const m = speak(["Bees piece diye, chhe rupaye har piece, chaalis rupaye mile", "साथ या आठ रुपए हर पीस", "haan"]);
      expect(m.state).toBe("DRAFT");
      expect(m.draft?.values).toMatchObject({ pieces: 20, receivedPaise: 4000 });
      expect(m.draft?.values.ratePaise).toBeUndefined();
      expect(readBatch("1")).toEqual({ status: "ABSENT" });
    });
  });
  it("controls: ordinary sentences are unchanged", () => {
    expect(parse("Bees piece diye, chhe rupaye har piece, chaalis rupaye mile", idle()))
      .toEqual({ kind: "draft", intent: "create", target: null, fields: { pieces: 20, ratePaise: 600, receivedPaise: 4000 } });
    expect(parse("bees piece diye har piece chhe rupaye chaalis rupaye mile", idle()))
      .toMatchObject({ kind: "draft", intent: "create", fields: { pieces: 20, ratePaise: 600, receivedPaise: 4000 } });
    expect(parse("chhe ya saat", asked("ratePaise"))).toMatchObject({ kind: "clarify", field: "ratePaise", reason: "ambiguous" });
  });
  it("साथ meaning \"with\" also fails closed: a question, never a value", () => {
    expect(parse("unke saath bees piece diye, chhe rupaye har piece, chaalis rupaye mile", idle()).kind).toBe("clarify");
  });
});

describe("Chrome fuses \"<number> या\" into one word (phone log 29 Nov 23:40:19)", () => {
  it.each(["साथिया आठ रूपए हर पीस", "सातिया आठ रुपए हर पीस", "छेया सात रुपए हर पीस"])(
    "during the read-back, \"%s\" asks which rate and drops the old one, never picks one", (utterance) => {
      const r = parse(utterance, confirming());
      expect(r).toMatchObject({ kind: "clarify", field: "ratePaise", reason: "ambiguous" });
      if (r.kind === "clarify") expect(r.fields).not.toHaveProperty("ratePaise");
    });
  it.each(["छेया सात", "सातिया आठ"])("answering the rate question, \"%s\" asks again (P10)", (utterance) => {
    expect(parse(utterance, asked("ratePaise"))).toMatchObject({ kind: "clarify", field: "ratePaise", reason: "ambiguous" });
  });
  it("end to end: \"साथिया आठ रूपए हर पीस\" during the read-back saves nothing on \"haan\"", () => {
    withMemoryStorage(() => {
      const m = speak(["Bees piece diye, chhe rupaye har piece, chaalis rupaye mile", "साथिया आठ रूपए हर पीस", "haan"]);
      expect(m.draft?.values.ratePaise).toBeUndefined();
      expect(readBatch("1")).toEqual({ status: "ABSENT" });
    });
  });
  it("words that only end in या are never split: दिया, रुपया, आया", () => {
    expect(parse("20 पीस दिया 6 रुपया हर पीस 40 रुपया मिला", idle()))
      .toEqual({ kind: "draft", intent: "create", target: null, fields: { pieces: 20, ratePaise: 600, receivedPaise: 4000 } });
    expect(parse("बीस पीस आया", idle())).toMatchObject({ kind: "incoming_or_handed_over", fields: { pieces: 20 } });
    expect(parse("डेढ़ रुपया", asked("ratePaise"))).toMatchObject({ kind: "draft", fields: { ratePaise: 150 } });
  });
});
