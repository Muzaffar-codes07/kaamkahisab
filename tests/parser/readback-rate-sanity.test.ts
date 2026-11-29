import { expect, it } from "vitest";
import { apply, readBatch } from "../../src/store";
import { parse } from "../../src/parser";
import { formatReply } from "../../src/speech-text";
import { createWorkflow, transition } from "../../src/workflow";
import { withMemoryStorage } from "../money-store/memory-storage";

it.each(["660", "660 रुपए"])("warns on %s as a ₹660 rate, then saves it after explicit read-back consent", (utterance) => {
  withMemoryStorage(() => {
    const incomplete = transition(createWorkflow(), {
      type: "parsed",
      result: { kind: "draft", intent: "create", target: null, fields: { pieces: 2, receivedPaise: 0 } },
    });
    expect(incomplete.model).toMatchObject({ state: "DRAFT", requestedField: "ratePaise" });

    const result = parse(utterance, {
      state: "DRAFT", draft: { pieces: 2, receivedPaise: 0 }, requestedField: "ratePaise", selectedBatchId: null,
    });
    expect(result).toEqual({ kind: "draft", intent: "create", target: null, fields: { ratePaise: 66_000 } });

    const readback = transition(incomplete.model, { type: "parsed", result });
    const effect = readback.effects.find((item) => item.type === "reply");
    if (effect?.type !== "reply") throw new Error("Expected a read-back reply");
    expect(effect.reply.replyId).toBe("readback");
    const spoken = formatReply(effect.reply.replyId, effect.reply.values);
    expect(spoken).toContain("हर पीस का रेट सौ रुपये से ज़्यादा है");
    expect(spoken).toContain("क्या आपने यही कहा?");

    const completed = transition(readback.model, {
      type: "readback_completed", draftRevision: readback.model.draftRevision, reducedFunction: false,
    });
    const saving = transition(completed.model, { type: "parsed", result: { kind: "confirm" } });
    const write = saving.effects.find((item) => item.type === "apply");
    if (write?.type !== "apply") throw new Error("Expected explicit consent to request a save");
    const savedResult = apply(write.change);
    expect(savedResult.status).toBe("VERIFIED");
    const settled = transition(saving.model, { type: "apply_result", opId: write.change.opId, result: savedResult });
    expect(settled.model.state).toBe("SAVED");
    expect(readBatch("1")).toMatchObject({ status: "FOUND", batch: { pieces: 2, ratePaise: 66_000, receivedPaise: 0 } });
  });
});
