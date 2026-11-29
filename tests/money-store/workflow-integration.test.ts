import { expect, it } from "vitest";
import { WORKED_EXAMPLE } from "../../src/contract";
import { apply, lookup, readBatch } from "../../src/store";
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
