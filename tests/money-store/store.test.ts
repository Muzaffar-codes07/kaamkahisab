import { expect, it } from "vitest";
import { WORKED_EXAMPLE } from "../../src/contract";
import type { FrozenChange } from "../../src/contract";
import { apply, readBatch } from "../../src/store";
import { withMemoryStorage } from "./memory-storage";

const key = "kkh.batch.3";
const create = {
  kind: "create", batchId: "3", opId: "create-3", expectedRevision: null,
  payload: { ...WORKED_EXAMPLE.draft, createdAt: "2026-11-29T06:30:00Z" },
} as const satisfies FrozenChange;

it("saves a whole batch with one write and verifies the same record by reading it back", () => {
  withMemoryStorage(({ storage }) => {
    expect(readBatch("3")).toEqual({ status: "ABSENT" });
    const result = apply(create);
    if (result.status !== "VERIFIED") throw new Error("Expected a verified batch");

    expect(storage.setItem).toHaveBeenCalledExactlyOnceWith(key, JSON.stringify(result.batch));
    expect(storage.getItem.mock.invocationCallOrder.at(-1)).toBeGreaterThan(
      storage.setItem.mock.invocationCallOrder[0]!,
    );
    expect(result.batch).toEqual({
      ...WORKED_EXAMPLE.draft,
      id: "3", schemaVersion: 1, revision: 1, createdAt: create.payload.createdAt,
      appliedOpIds: [create.opId],
      history: [{
        opId: create.opId, kind: "create", time: create.payload.createdAt,
        before: null, after: WORKED_EXAMPLE.draft, change: create,
      }],
    });
    expect(readBatch("3")).toEqual({ status: "FOUND", batch: result.batch });
  });
});
