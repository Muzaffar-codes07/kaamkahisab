// Independent black-box cases from Muzaffar's review/Bridge988–992; no source oracle.
import { describe, expect, it } from "vitest";
import type { ParseContext, WorkflowEffect, WorkflowEvent } from "../../src/contract";
import { parse } from "../../src/parser";
import { calculate, explain } from "../../src/money";
import { apply, listBatches, lookup, readBatch } from "../../src/store";
import { createWorkflow, transition, type WorkflowDeps } from "../../src/workflow";
import { withMemoryStorage } from "../money-store/memory-storage";

const fresh: ParseContext = { state: "IDLE", draft: {}, requestedField: null, selectedBatchId: null };
const full = { pieces: 20, ratePaise: 600, receivedPaise: 4000 };
const rate: ParseContext = { ...fresh, state: "DRAFT", requestedField: "ratePaise", draft: { pieces: 20 } };

function realHarness() {
  for (const batchId of ["3", "4", "5"]) {
    expect(apply({ kind: "create", opId: `seed-${batchId}`, batchId, expectedRevision: null,
      payload: { ...full, rejectedCount: 0, source: "voice", createdAt: "2026-11-29T00:00:00Z" },
    }).status).toBe("VERIFIED");
  }
  let model = createWorkflow();
  let serial = 0;
  const effects: WorkflowEffect[] = [];
  const deps: WorkflowDeps = { calculate, explain, readBatch, listBatches, now: () => "2026-11-29T00:01:00Z", newId: () => `operation-${++serial}` };
  function send(event: WorkflowEvent) {
    const queue = [event];
    while (queue.length) {
      const next = transition(model, queue.shift()!, deps);
      model = next.model;
      effects.push(...next.effects);
      for (const effect of next.effects) {
        if (effect.type === "apply") queue.push({ type: "apply_result", opId: effect.change.opId, result: apply(effect.change) });
        if (effect.type === "lookup") queue.push({ type: "lookup_result", opId: effect.change.opId, result: lookup(effect.change) });
      }
    }
  }
  function words(text: string) {
    const { source: _source, ...fields } = model.draft?.values ?? {};
    const result = parse(text, { state: model.state, draft: fields, requestedField: model.requestedField, selectedBatchId: model.selectedBatchId });
    send({ type: "parsed", result });
    return result;
  }
  function finishReadbackAndConfirm() {
    if (model.state === "READBACK") send({ type: "readback_completed", draftRevision: model.draftRevision, reducedFunction: false });
    words("haan");
  }
  send({ type: "select_batch", batchId: "5" });
  return { send, words, finishReadbackAndConfirm, get model() { return model; }, effects };
}

function unchanged() {
  const records = listBatches();
  expect(records.status).toBe("READABLE");
  if (records.status === "READABLE") {
    expect(records.batches).toHaveLength(3);
    for (const batch of records.batches) expect(batch).toMatchObject({ ...full, revision: 1 });
  }
}

describe("independent PR16 reference/payment/paise/cancellation re-test", () => {
  it.each([
    "batch teen ya chaar", "batch minus chaar", "batch teen aur batch chaar",
    "batch teen ya chaar mein pachaas rupaye aur mile",
    "batch minus chaar ka rate saat rupaye",
    "batch teen aur batch chaar ka kitna baaki hai",
    "बैच तीन या चार में पचास रुपये और मिले",
  ])("P1 never chooses a named alternative or the selection: %s", text => {
    withMemoryStorage(() => {
      const app = realHarness();
      const result = app.words(text);
      expect(result).toMatchObject({ kind: "clarify", field: "batch" });
      expect(app.model.requestedField).toBe("batch");
      app.finishReadbackAndConfirm();
      expect(app.effects.some(effect => effect.type === "apply")).toBe(false);
      unchanged();
    });
  });

  it.each(["batch teen", "बैच 3", "batch no 3", "batch no.3"])("P1 control: clear %s beats selected batch5 and applies once", reference => {
    withMemoryStorage(() => {
      const app = realHarness();
      expect(app.words(`${reference} mein pachaas rupaye aur mile`)).toEqual({ kind: "add_payment", deltaPaise: 5000, target: { kind: "spoken", reference: "3" } });
      expect(app.model.draft?.target).toEqual({ kind: "selected", batchId: "3" });
      app.finishReadbackAndConfirm();
      expect(readBatch("3")).toMatchObject({ status: "FOUND", batch: { receivedPaise: 9000, revision: 2 } });
      expect(readBatch("4")).toMatchObject({ status: "FOUND", batch: { receivedPaise: 4000, revision: 1 } });
      expect(readBatch("5")).toMatchObject({ status: "FOUND", batch: { receivedPaise: 4000, revision: 1 } });
      expect(app.effects.filter(effect => effect.type === "apply")).toHaveLength(1);
    });
  });

  it.each([
    "batch teen mein pachaas rupaye aur mile, chaalis rupaye mile",
    "batch teen mein pachaas rupaye aur mile, bees",
    "batch teen mein pachaas rupaye aur mile, das rupaye aur mile",
    "batch teen mein pachaas rupaye aur mile, kuch nahi mila",
    "बैच तीन में पचास रुपये और मिले, चालीस रुपये मिले",
    "batch teen mein pachaas rupaye aur mile, saat rupaye har piece",
    "batch teen mein saat rupaye har piece, pachaas rupaye aur mile",
    "batch teen ka rate saat rupaye, do piece reject hue",
    "batch teen ka rate saat rupaye, chaalis rupaye mile",
  ])("P2 does not prepare a payment while dropping another amount: %s", text => {
    withMemoryStorage(() => {
      const app = realHarness();
      expect(["not_understood", "clarify"]).toContain(app.words(text).kind);
      expect(app.model.pendingOperation).toBeNull();
      app.finishReadbackAndConfirm();
      expect(app.effects.some(effect => effect.type === "apply")).toBe(false);
      unchanged();
    });
  });

  it.each([
    "6 rupaye -50 paise", "6 rupaye minus pachaas paise", "6 रुपये -50 पैसे",
    "6 rupaye 50.001 paise", "6.001 rupaye 50 paise", "6 rupaye 0.5 paise",
    "6 rupaye saath paise", "90071992547409 rupaye 92 paise",
  ])("P2 monetary joins propagate sign/precision/ambiguity/overflow: %s", text => {
    const result = parse(text, rate);
    expect(result).toMatchObject({ kind: "clarify", field: "ratePaise" });
    if (result.kind === "clarify") expect(result.fields).not.toHaveProperty("ratePaise", 650);
  });
  it.each(["6 rupaye -50 paise", "6 rupaye minus pachaas paise"])("P2 joined negative is also rejected in a whole create: %s", amount => {
    withMemoryStorage(() => {
      const app = realHarness();
      expect(app.words(`bees piece diye, ${amount} har piece, chaalis rupaye mile`)).toMatchObject({ kind: "clarify", field: "ratePaise" });
      app.finishReadbackAndConfirm();
      expect(app.effects.some(effect => effect.type === "apply")).toBe(false);
      unchanged();
    });
  });
  it.each([
    ["6 rupaye 50 paise", 650], ["6 रुपये 50 पैसे", 650], ["0 rupaye 50 paise", 50],
    ["6 rupaye 1 paisa", 601], ["6 rupaye 0 paise", 600],
    ["90071992547409 rupaye 91 paise", Number.MAX_SAFE_INTEGER],
  ] as const)("P2 control: exact legitimate joined amount %s", (text, ratePaise) => {
    expect(parse(text, rate)).toEqual({ kind: "draft", intent: "create", fields: { ratePaise }, target: null });
  });
  it("P2 control: a named batch and two monetary components are one valid payment", () => {
    withMemoryStorage(() => {
      const app = realHarness();
      expect(app.words("batch teen mein 6 rupaye 50 paise aur mile")).toEqual({ kind: "add_payment", deltaPaise: 650, target: { kind: "spoken", reference: "3" } });
      app.finishReadbackAndConfirm();
      expect(readBatch("3")).toMatchObject({ status: "FOUND", batch: { receivedPaise: 4650, revision: 2 } });
      expect(app.effects.filter(effect => effect.type === "apply")).toHaveLength(1);
    });
  });
  it("P1 control: rate ambiguity alongside a clear batch reference stays a rate question", () => {
    expect(parse("batch teen ka rate chhe ya saat rupaye", { ...fresh, selectedBatchId: "5" })).toMatchObject({ kind: "clarify", field: "ratePaise" });
  });
  it("P2 control: aur mile in an explicit full create remains the received field", () => {
    expect(parse("bees piece diye, chhe rupaye har piece, chaalis rupaye aur mile", fresh)).toEqual({ kind: "draft", intent: "create", fields: full, target: null });
  });

  it.each(["cancel nahi", "rehne do nahi", "नहीं रहने दो", "रहने दो नहीं", "cancel mat karo"])("P2 negated cancellation keeps the existing draft: %s", text => {
    withMemoryStorage(() => {
      const app = realHarness();
      app.send({ type: "typed_fields", fields: full });
      const before = app.model.draft;
      expect(app.words(text).kind).not.toBe("cancel");
      expect(app.model.draft).toEqual(before);
      expect(app.effects.some(effect => effect.type === "apply")).toBe(false);
      unchanged();
    });
  });
  it.each(["cancel", "rehne do", "रहने दो", "रहने दीजिए"])("P2 affirmative cancellation still discards only the unsaved draft: %s", text => {
    withMemoryStorage(() => {
      const app = realHarness();
      app.send({ type: "typed_fields", fields: full });
      expect(app.words(text)).toEqual({ kind: "cancel" });
      expect(app.model.draft).toBeNull();
      unchanged();
    });
  });
});
