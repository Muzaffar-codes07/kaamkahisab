// P01–P10 are independently asserted here; later-case todos remain owned by lane B.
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
    });
  }
});
