import { expect, it } from "vitest";
import { WORKED_EXAMPLE } from "../../src/contract";
import { apply, lookup, readBatch } from "../../src/store";
import { parse } from "../../src/parser";
import { formatReply } from "../../src/speech-text";
import { createWorkflow, transition } from "../../src/workflow";
import { withMemoryStorage } from "./memory-storage";

it("lets the workflow resolve an uncertain payment through the real store without a second write", () => {
  withMemoryStorage(({ storage }) => {
    expect(apply({
      kind: "create", batchId: "3", opId: "create-3", expectedRevision: null,
      payload: { ...WORKED_EXAMPLE.draft, createdAt: "2026-11-29T06:30:00Z" },
    }).status).toBe("VERIFIED");

    const draft = transition(createWorkflow(), {
      type: "parsed",
      result: { kind: "add_payment", deltaPaise: 5000, target: { kind: "spoken", reference: "3" } },
    });
    const awaiting = transition(draft.model, {
      type: "readback_completed", draftRevision: draft.model.draftRevision, reducedFunction: false,
    });
    const saving = transition(awaiting.model, { type: "parsed", result: { kind: "confirm" } });
    const write = saving.effects.find((effect) => effect.type === "apply");
    if (write?.type !== "apply") throw new Error("Expected the workflow to request a save");
    const { change } = write;

    const result = apply(change, { simulate: "ack_lost_after_write" });
    expect(result.status).toBe("UNVERIFIED");
    const resolving = transition(saving.model, { type: "apply_result", opId: change.opId, result });
    expect(resolving.effects).toContainEqual({ type: "lookup", change });

    storage.getItem.mockImplementationOnce(() => { throw new Error("read unavailable"); });
    const unreadable = lookup(change);
    expect(unreadable.status).toBe("UNREADABLE");
    const pending = transition(resolving.model, {
      type: "lookup_result", opId: change.opId, result: unreadable,
    });
    expect(pending.model.state).toBe("UNVERIFIED");
    expect(pending.effects.some((effect) => effect.type === "apply")).toBe(false);

    const retryLookup = transition(pending.model, { type: "listen", purpose: "query" });
    expect(retryLookup.effects).toContainEqual({ type: "lookup", change });
    const settled = transition(retryLookup.model, {
      type: "lookup_result", opId: change.opId, result: lookup(change),
    });
    expect(settled.model).toMatchObject({
      state: "SAVED",
      lastReply: { replyId: "saved", values: { receivedPaise: 9000, remainingPaise: 3000 } },
    });
    expect(readBatch("3")).toMatchObject({ status: "FOUND", batch: { revision: 2, receivedPaise: 9000 } });
    expect(storage.setItem).toHaveBeenCalledTimes(2);
  });
});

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
