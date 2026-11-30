import { describe, expect, it } from "vitest";
import { WORKED_EXAMPLE } from "../../src/contract";
import type { FrozenChange } from "../../src/contract";
import { apply, exportBackup, importBackup, listBatches, readBatch } from "../../src/store";
import { withMemoryStorage } from "./memory-storage";

const create = (batchId: string, createdAt = "2026-11-29T06:30:00Z") => ({
  kind: "create", batchId, opId: `create-${batchId}`, expectedRevision: null,
  payload: { ...WORKED_EXAMPLE.draft, createdAt },
}) as const satisfies FrozenChange;
const payment = (batchId: string) => ({
  kind: "add_payment", batchId, opId: `pay-${batchId}`, expectedRevision: 1,
  payload: { deltaPaise: 5000, source: "voice" },
}) as const satisfies FrozenChange;

/** Two saved batches (one with a later payment) exported from a first phone. */
function backupFromFirstPhone(): string {
  let json = "";
  withMemoryStorage(() => {
    expect(apply(create("1", "2026-11-28T06:30:00Z")).status).toBe("VERIFIED");
    expect(apply(create("2")).status).toBe("VERIFIED");
    expect(apply(payment("2")).status).toBe("VERIFIED");
    const result = exportBackup(new Date("2026-11-30T00:00:00Z"));
    if (result.status !== "OK") throw new Error("export failed");
    expect(result).toMatchObject({ count: 2, skipped: 0 });
    json = result.json;
  });
  return json;
}

describe("backup and restore", () => {
  it("restores every batch, with its history, on a new phone exactly as saved", () => {
    const json = backupFromFirstPhone();
    const parsed = JSON.parse(json);
    expect(parsed).toMatchObject({ format: "kaamkahisab-backup", version: 1, exportedAt: "2026-11-30T00:00:00.000Z" });
    expect(parsed.batches.map((b: { id: string }) => b.id)).toEqual(["1", "2"]);
    withMemoryStorage(() => {
      expect(importBackup(json)).toEqual({ status: "RESTORED", added: 2, alreadyHere: 0, conflicts: 0, invalid: 0 });
      const two = readBatch("2");
      expect(two.status).toBe("FOUND");
      if (two.status === "FOUND") {
        expect(two.batch.receivedPaise).toBe(WORKED_EXAMPLE.draft.receivedPaise + 5000);
        expect(two.batch.history).toHaveLength(2);
      }
      const list = listBatches();
      expect(list.status === "READABLE" && list.batches.map((b) => b.id).sort()).toEqual(["1", "2"]);
      // A second restore of the same file changes nothing.
      expect(importBackup(json)).toMatchObject({ added: 0, alreadyHere: 2, conflicts: 0 });
    });
  });

  it("never overwrites a different batch with the same number", () => {
    const json = backupFromFirstPhone();
    withMemoryStorage(({ storage }) => {
      expect(apply({ ...create("2"), payload: { ...create("2").payload, pieces: 50 } }).status).toBe("VERIFIED");
      const before = storage.records.get("kkh.batch.2");
      expect(importBackup(json)).toMatchObject({ status: "RESTORED", added: 1, conflicts: 1 });
      expect(storage.records.get("kkh.batch.2")).toBe(before);
    });
  });

  it("a tampered record fails verification and is not written; the rest are restored", () => {
    const data = JSON.parse(backupFromFirstPhone());
    data.batches[1].receivedPaise = 1; // no longer matches its history
    withMemoryStorage(({ storage }) => {
      expect(importBackup(JSON.stringify(data))).toMatchObject({ status: "RESTORED", added: 1, invalid: 1 });
      expect(storage.records.has("kkh.batch.2")).toBe(false);
    });
  });

  it.each([
    ["not JSON", "hello"],
    ["another app's file", JSON.stringify({ format: "something-else", version: 1, batches: [] })],
    ["a future format", JSON.stringify({ format: "kaamkahisab-backup", version: 2, batches: [] })],
    ["no batch list", JSON.stringify({ format: "kaamkahisab-backup", version: 1 })],
    ["empty", ""],
  ])("%s is refused without touching storage", (_label, text) => {
    withMemoryStorage(({ storage }) => {
      expect(importBackup(text)).toMatchObject({ status: "INVALID", added: 0 });
      expect(storage.setItem).not.toHaveBeenCalled();
    });
  });

  it("a hostile file cannot pollute object prototypes", () => {
    const data = JSON.parse(backupFromFirstPhone());
    const hostile = JSON.stringify(data).replace('"batches":[', '"__proto__":{"polluted":true},"batches":[');
    withMemoryStorage(() => {
      expect(importBackup(hostile)).toMatchObject({ status: "RESTORED", added: 2 });
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });
  });

  it("export leaves unreadable records out and says how many", () => {
    withMemoryStorage(({ storage }) => {
      expect(apply(create("1")).status).toBe("VERIFIED");
      storage.records.set("kkh.batch.7", "{not json");
      const result = exportBackup();
      expect(result).toMatchObject({ status: "OK", count: 1, skipped: 1 });
    });
  });

  it("without browser storage, export and restore report it instead of throwing", () => {
    expect(exportBackup()).toMatchObject({ status: "UNAVAILABLE" });
    expect(importBackup(JSON.stringify({ format: "kaamkahisab-backup", version: 1, batches: [] }))).toMatchObject({ status: "UNAVAILABLE" });
  });
});
