// P01–P10 were asserted independently by Codex (task 16); P11–P24 were added by lane B's task C.
// tests/parser/intents-integration.test.ts runs P11–P24 through the real workflow, money and store.
import { describe, expect, it } from "vitest";
import { casesFor, todoTitle } from "../fixtures/acceptance";
import type { ParseContext, ParseResult } from "../../src/contract";
import { parse } from "../../src/parser";

const initial: ParseContext = { state: "IDLE", draft: {}, requestedField: null, selectedBatchId: null };
const partial = { pieces: 20, ratePaise: 600 };
const complete = { ...partial, receivedPaise: 4000 };
const contexts: Record<string, ParseContext> = {
  P01: initial, P02: initial, P03: initial,
  P04: { ...initial, state: "AWAITING_CONFIRM", draft: complete }, P05: initial,
  P06: { ...initial, state: "DRAFT", draft: partial, requestedField: "receivedPaise" },
  P07: { ...initial, state: "DRAFT", draft: partial, requestedField: "receivedPaise" },
  P08: { ...initial, state: "DRAFT", draft: { pieces: 20 }, requestedField: "ratePaise" },
  P09: { ...initial, state: "DRAFT", draft: { pieces: 20 }, requestedField: "ratePaise" },
  P10: { ...initial, state: "DRAFT", draft: { pieces: 20 }, requestedField: "ratePaise" },
  P11: initial, P12: initial, P13: initial, P14: initial, P15: initial,
  P16: { ...initial, state: "DRAFT", draft: { pieces: 20 }, requestedField: "ratePaise" },
  P17: { ...initial, state: "DRAFT", draft: { pieces: 20 }, requestedField: "ratePaise" },
  P18: { ...initial, state: "DRAFT", draft: { pieces: 20 }, requestedField: "ratePaise" },
  P19: { ...initial, state: "DRAFT", draft: { ratePaise: 600 }, requestedField: "pieces" },
  P20: { ...initial, state: "DRAFT", draft: { pieces: 20 }, requestedField: "ratePaise" },
  P21: initial,
  P22: { ...initial, selectedBatchId: "3" },
  P23: initial,
  P24: { ...initial, state: "AWAITING_CONFIRM", draft: { ...complete, ratePaise: 700 }, selectedBatchId: "3" },
};
const answers: Record<string, Partial<ParseResult>> = {
  P01: { kind: "draft", intent: "create", fields: complete, target: null },
  P02: { kind: "draft", intent: "create", fields: complete, target: null },
  P03: { kind: "draft", intent: "create", fields: complete, target: null },
  P04: { kind: "draft", intent: "correct", fields: { ratePaise: 700 }, target: null },
  P05: { kind: "clarify", field: "receivedPaise", reason: "missing", fields: partial },
  P06: { kind: "draft", intent: "create", fields: { receivedPaise: 0 }, target: null },
  P07: { kind: "clarify", field: "receivedPaise", reason: "missing" },
  P08: { kind: "draft", intent: "create", fields: { ratePaise: 150 }, target: null },
  P09: { kind: "draft", intent: "create", fields: { ratePaise: 125 }, target: null },
  P10: { kind: "clarify", field: "ratePaise", reason: "ambiguous" },
  // Incoming pieces are asked about, never turned into a payable batch.
  P11: { kind: "incoming_or_handed_over", fields: { pieces: 20 } },
  P12: { kind: "incoming_or_handed_over", fields: { pieces: 20 } },
  // Plain "sau" is the number 100, not a per-hundred rate.
  P13: { kind: "draft", intent: "create", fields: { pieces: 100, ratePaise: 600, receivedPaise: 10000 }, target: null },
  P14: { kind: "draft", intent: "create", fields: { pieces: 20, ratePaise: 600, receivedPaise: 10000 }, target: null },
  P15: { kind: "unsupported_rate_basis", basis: "dozen", fields: { pieces: 24, receivedPaise: 0 } },
  P16: { kind: "unsupported_rate_basis", basis: "per_100" },
  P17: { kind: "unsupported_rate_basis", basis: "dozen" },
  P18: { kind: "unsupported_rate_basis", basis: "per_100" },
  P19: { kind: "clarify", field: "pieces", reason: "invalid" },
  P20: { kind: "clarify", field: "ratePaise", reason: "invalid" },
  // A named batch comes back as ASCII digits; the workflow resolves it.
  P21: { kind: "add_payment", deltaPaise: 5000, target: { kind: "spoken", reference: "3" } },
  // No batch named: target null, so the workflow uses the selection or asks.
  P22: { kind: "set_rejected", rejectedCount: 2, target: null },
  P23: { kind: "query", target: null },
  P24: { kind: "explain", target: null },
};

describe("acceptance: parser", () => {
  for (const c of casesFor("parser")) {
    if (!(c.id in answers)) { it.todo(todoTitle(c)); continue; }
    it(todoTitle(c), () => {
      const result = parse(c.utterance ?? "", contexts[c.id]!);
      expect(result).toMatchObject(answers[c.id]!);
      // Parser semantics do not include totals, persistence or a consent verdict.
      expect(result).not.toHaveProperty("remainingPaise");
      expect(result).not.toHaveProperty("save");
      expect(result).not.toHaveProperty("invalidateConfirmation");
      // P15–P18: a per-dozen or per-hundred amount is never kept as a per-piece rate.
      if (result.kind === "unsupported_rate_basis") expect(result.fields.ratePaise).toBeUndefined();
    });
  }
});
