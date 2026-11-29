import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WORKED_EXAMPLE } from "../../src/contract";
import type { FrozenChange } from "../../src/contract";
import { explain } from "../../src/money";
import { apply, lookup, readBatch } from "../../src/store";
import { stubMemoryStorage } from "./memory-storage";

const key = "kkh.batch.3";
const create = {
  kind: "create", batchId: "3", opId: "create-3", expectedRevision: null,
  payload: { ...WORKED_EXAMPLE.draft, createdAt: "2026-11-29T06:30:00Z" },
} as const satisfies FrozenChange;
const payment = {
  kind: "add_payment", batchId: "3", opId: "pay-3", expectedRevision: 1,
  payload: { deltaPaise: 5000, source: "voice" },
} as const satisfies FrozenChange;
const reject = {
  kind: "set_rejected", batchId: "3", opId: "reject-3", expectedRevision: 1,
  payload: { rejectedCount: 2, source: "typed" },
} as const satisfies FrozenChange;
const rate = {
  kind: "correct_rate", batchId: "3", opId: "rate-3", expectedRevision: 2,
  payload: { ratePaise: 700, source: "typed" },
} as const satisfies FrozenChange;

describe("batch storage", () => {
  let storage: ReturnType<typeof stubMemoryStorage>["storage"];

  beforeEach(() => {
    ({ storage } = stubMemoryStorage());
  });

  afterEach(() => vi.unstubAllGlobals());

  it("saves a whole batch with one write and verifies the same record by reading it back", () => {
    expect(readBatch("3")).toEqual({ status: "ABSENT" });
    expect(lookup(create)).toEqual({ status: "ABSENT" });
    const result = apply(create);
    expect(result.status).toBe("VERIFIED");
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

  it("explains the saved calculation and records rejects without reducing the pay", () => {
    expect(apply(create)).toMatchObject({ status: "VERIFIED" });
    expect(apply(reject)).toMatchObject({ status: "VERIFIED" });
    const saved = readBatch("3");
    expect(saved.status).toBe("FOUND");
    if (saved.status !== "FOUND") throw new Error("Expected a saved batch");
    expect(explain(saved.batch)).toEqual([
      { kind: "gross", pieces: 20, ratePaise: 600, grossPaise: 12000 },
      { kind: "received", receivedPaise: 4000 },
      { kind: "remaining", remainingPaise: 8000 },
      { kind: "rejected", rejectedCount: 2 },
    ]);
    expect(apply(rate)).toMatchObject({
      status: "VERIFIED", batch: { revision: 3, ratePaise: 700, rejectedCount: 2 },
    });
  });

  it("retries the same payment after a later amendment without a second write", () => {
    expect(apply(create)).toMatchObject({ status: "VERIFIED" });
    expect(apply(payment)).toMatchObject({ status: "VERIFIED" });
    expect(lookup(payment)).toMatchObject({
      status: "FOUND",
      batch: { revision: 2, receivedPaise: 9000, appliedOpIds: [create.opId, payment.opId] },
      entry: { change: payment, before: { receivedPaise: 4000 }, after: { receivedPaise: 9000 } },
    });
    expect(apply(rate)).toMatchObject({ status: "VERIFIED" });
    expect(apply(payment)).toMatchObject({
      status: "VERIFIED",
      batch: { revision: 3, receivedPaise: 9000, appliedOpIds: [create.opId, payment.opId, rate.opId] },
    });
    expect(storage.setItem).toHaveBeenCalledTimes(3);
  });

  it("rejects a stale base and operation IDs reused with any differing frozen field", () => {
    expect(apply(create)).toMatchObject({ status: "VERIFIED" });
    expect(apply(payment)).toMatchObject({ status: "VERIFIED" });
    const variations: FrozenChange[] = [
      reject,
      { ...reject, opId: payment.opId },
      { ...payment, expectedRevision: 2 },
      { ...payment, expectedRevision: 0 },
      { ...payment, payload: { ...payment.payload, deltaPaise: 5001 } },
      { ...payment, payload: { ...payment.payload, source: "typed" } },
      { ...create, payload: { ...create.payload, createdAt: "2026-11-29T06:31:00Z" } },
    ];
    for (const change of variations) {
      expect(lookup(change)).toMatchObject({ status: "CONFLICT" });
      expect(apply(change)).toMatchObject({ status: "CONFLICT" });
    }
    expect(storage.setItem).toHaveBeenCalledTimes(2);
  });

  it("rejects impossible amendments before writing", () => {
    expect(apply(create)).toMatchObject({ status: "VERIFIED" });
    const cases = [
      [{ ...payment, payload: { ...payment.payload, deltaPaise: -1 } }, "negative_receipt"],
      [{ ...payment, payload: { ...payment.payload, deltaPaise: 8001 } }, "receipt_above_gross"],
      [{ ...rate, expectedRevision: 1, payload: { ...rate.payload, ratePaise: 199 } }, "receipt_above_gross"],
      [{ ...reject, payload: { ...reject.payload, rejectedCount: 1.5 } }, "fractional_count"],
    ] as const;
    for (const [change, code] of cases) {
      expect(apply(change)).toMatchObject({ status: "INVALID", issues: [{ code }] });
    }
    expect(storage.setItem).toHaveBeenCalledTimes(1);
  });

  it("detects a new revision observed during preparation before it can overwrite it", () => {
    expect(apply(create)).toMatchObject({ status: "VERIFIED" });
    const first = storage.records.get(key)!;
    expect(apply(reject)).toMatchObject({ status: "VERIFIED" });
    storage.getItem.mockReturnValueOnce(first);
    expect(apply(payment)).toMatchObject({ status: "CONFLICT" });
    expect(storage.setItem).toHaveBeenCalledTimes(2);
    expect(readBatch("3")).toMatchObject({ status: "FOUND", batch: { rejectedCount: 2, receivedPaise: 4000 } });
  });

  it("returns unverified when the read-back throws until lookup can prove the effect", () => {
    const raw = storage.records.get(key) ?? null;
    storage.getItem.mockReturnValueOnce(raw).mockReturnValueOnce(raw).mockImplementationOnce(() => {
      throw new Error("read-back unavailable");
    });
    expect(apply(create)).toMatchObject({ status: "UNVERIFIED" });
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(lookup(create)).toMatchObject({ status: "FOUND", entry: { change: create } });
  });

  it("distinguishes a quota rejection and a write that throws after committing", () => {
    storage.setItem.mockImplementationOnce(() => { throw new DOMException("quota", "QuotaExceededError"); });
    expect(apply(create)).toMatchObject({ status: "KNOWN_FAILED" });
    expect(lookup(create)).toEqual({ status: "ABSENT" });
    storage.setItem.mockImplementationOnce((key, value) => {
      storage.records.set(key, value);
      throw new Error("acknowledgement interrupted");
    });
    expect(apply(create)).toMatchObject({ status: "UNVERIFIED" });
    expect(lookup(create)).toMatchObject({ status: "FOUND" });
  });

  it("never treats matching op IDs with invalid history or a mismatched current balance as proof", () => {
    expect(apply(create)).toMatchObject({ status: "VERIFIED" });
    const saved = storage.records.get(key)!;
    const batch = JSON.parse(saved);
    const corruptions = [
      { ...batch, receivedPaise: 3000 },
      { ...batch, appliedOpIds: ["unrelated-op"] },
      { ...batch, history: [{ ...batch.history[0], after: { ...WORKED_EXAMPLE.draft, receivedPaise: 3000 } }] },
      { ...batch, history: [{ ...batch.history[0], change: { ...create, expectedRevision: 1 } }] },
    ];
    for (const corrupted of corruptions) {
      const raw = JSON.stringify(corrupted);
      storage.records.set(key, raw);
      expect(lookup(create)).toMatchObject({ status: "UNREADABLE" });
      expect(apply(create)).toMatchObject({ status: "KNOWN_FAILED" });
      expect(storage.records.get(key)).toBe(raw);
    }
    expect(storage.setItem).toHaveBeenCalledTimes(1);
  });

  it("reports a corrupt read-back without replacing or retrying the record", () => {
    storage.setItem.mockImplementationOnce((key) => storage.records.set(key, "{"));
    expect(apply(create)).toMatchObject({ status: "UNVERIFIED" });
    expect(lookup(create)).toMatchObject({ status: "UNREADABLE" });
    expect(readBatch("3")).toMatchObject({ status: "UNREADABLE", record: { key, batchId: "3" } });
    expect(apply(create)).toMatchObject({ status: "KNOWN_FAILED" });
    expect(storage.records.get(key)).toBe("{");
    expect(storage.setItem).toHaveBeenCalledTimes(1);
  });

  it("reports an inaccessible storage read as unreadable, including before an attempted save", () => {
    storage.getItem.mockImplementation(() => { throw new Error("read denied"); });
    expect(readBatch("3")).toMatchObject({ status: "UNREADABLE" });
    expect(lookup(create)).toMatchObject({ status: "UNREADABLE" });
    expect(apply(create)).toMatchObject({ status: "KNOWN_FAILED" });
    expect(storage.setItem).not.toHaveBeenCalled();
  });
});
