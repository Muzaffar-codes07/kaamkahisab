// Lane A #38 follow-up (#25), end to end with the real parser, workflow and store: a new batch
// spoken during a read-back starts fresh, while an edit keeps her other figures.
import { describe, expect, it } from "vitest";
import type { WorkflowModel } from "../../src/contract";
import { parse } from "../../src/parser";
import { apply } from "../../src/store";
import { createWorkflow, transition } from "../../src/workflow";
import { withMemoryStorage } from "../money-store/memory-storage";

function speak(lines: readonly string[]): WorkflowModel {
  let model = createWorkflow();
  const feed = (event: Parameters<typeof transition>[1]) => {
    const next = transition(model, event);
    model = next.model;
    for (const e of next.effects) {
      if (e.type === "parse") feed({ type: "parsed", result: parse(e.text, e.context) });
      if (e.type === "apply") feed({ type: "apply_result", opId: e.change.opId, result: apply(e.change) });
    }
  };
  lines.forEach((text, segmentId) => {
    feed({ type: "listen", purpose: "create" });
    feed({ type: "final_transcript", transcript: { sessionId: "mic", segmentId, text } });
    if (model.state === "READBACK") feed({ type: "readback_completed", draftRevision: model.draftRevision, reducedFunction: false });
  });
  return model;
}

const P01 = "Bees piece diye, chhe rupaye har piece, chaalis rupaye mile";

describe("during the read-back of 20 / ₹6 / ₹40", () => {
  it.each([
    ["Tees piece diye, saat ya aath rupaye har piece", 30],
    ["Chaubees piece diye, tees rupaye darjan", 24],
  ] as const)("a new batch (%s) never inherits the old ₹40", (utterance, pieces) => {
    withMemoryStorage(() => {
      const m = speak([P01, utterance]);
      expect(m.draft?.values).toMatchObject({ pieces });
      expect(m.draft?.values.receivedPaise).toBeUndefined();
    });
  });
  it("an edit still keeps her other figures and drops only the one asked", () => {
    withMemoryStorage(() => {
      const m = speak([P01, "saat ya aath rupaye har piece"]);
      expect(m.draft?.values).toMatchObject({ pieces: 20, receivedPaise: 4000 });
      expect(m.draft?.values.ratePaise).toBeUndefined();
    });
  });
});
