import { expect, it } from "vitest";
import { WORKED_EXAMPLE } from "../../src/contract";
import type { FrozenChange } from "../../src/contract";
import { apply, listBatches, lookup } from "../../src/store";
import { withMemoryStorage } from "./memory-storage";

const key = "kkh.batch.3";
const create = {
  kind: "create", batchId: "3", opId: "create-3", expectedRevision: null,
  payload: { ...WORKED_EXAMPLE.draft, createdAt: "2026-11-29T06:30:00Z" },
} as const satisfies FrozenChange;
const payment = {
  kind: "add_payment", batchId: "3", opId: "payment-3", expectedRevision: 1,
  payload: { deltaPaise: 5000, source: "voice" },
} as const satisfies FrozenChange;

it("only reports an operation absent when the batch is missing or its expected revision is readable", () => {
  withMemoryStorage(({ storage }) => {
    expect(lookup(create)).toEqual({ status: "ABSENT" });
    expect(lookup(payment)).toMatchObject({ status: "CONFLICT" });
    expect(apply(create).status).toBe("VERIFIED");
    expect(lookup(payment)).toEqual({ status: "ABSENT" });
    expect(lookup({ ...payment, expectedRevision: 2 })).toMatchObject({ status: "CONFLICT" });
    expect(lookup({ ...create, payload: { ...create.payload, ratePaise: 900 } })).toMatchObject({
      status: "CONFLICT",
    });
    storage.getItem.mockImplementationOnce(() => { throw new Error("read denied"); });
    expect(lookup(create)).toMatchObject({ status: "UNREADABLE" });
    storage.records.set(key, "{");
    expect(lookup(create)).toMatchObject({ status: "UNREADABLE" });
    expect(storage.setItem).toHaveBeenCalledTimes(1);
  });
});

it("lists readable batches alongside corrupt or inaccessible records and ignores unrelated keys", () => {
  withMemoryStorage(({ storage }) => {
    expect(apply(create).status).toBe("VERIFIED");
    storage.records.set("settings", "{");
    storage.records.set("kkh.batch.bad", "{");
    storage.records.set("kkh.batch.other-id", storage.records.get(key)!);
    storage.records.set("kkh.batch.", "{}");
    storage.records.set("kkh.batch.blocked", "{}");
    storage.getItem.mockImplementation((key) => {
      if (key === "kkh.batch.blocked") throw new Error("read denied");
      return storage.records.get(key) ?? null;
    });
    expect(listBatches()).toMatchObject({
      status: "READABLE",
      batches: [{ id: "3" }],
      unreadable: [
        { key: "kkh.batch.bad", batchId: "bad" },
        { key: "kkh.batch.other-id", batchId: "other-id" },
        { key: "kkh.batch.", batchId: null },
        { key: "kkh.batch.blocked", batchId: "blocked" },
      ],
    });
    storage.key.mockImplementationOnce(() => { throw new Error("enumeration denied"); });
    expect(listBatches()).toMatchObject({ status: "UNREADABLE" });
  });
});
