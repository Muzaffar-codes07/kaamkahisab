import { describe, expect, it } from "vitest";
import { addStock, exportBackup, importBackup, listStock } from "../../src/store";
import { withMemoryStorage } from "./memory-storage";

describe("stock (माल): pieces that came in, apart from money", () => {
  it("saves, reads back, and lists oldest first", () => {
    withMemoryStorage(({ storage }) => {
      expect(addStock(60, "typed", "op-a", new Date("2026-11-20T09:00:00Z"))).toMatchObject({ status: "SAVED", record: { id: "1", pieces: 60 } });
      expect(addStock(50, "voice", "op-b", new Date("2026-11-27T09:00:00Z"))).toMatchObject({ status: "SAVED", record: { id: "2" } });
      expect(listStock().map((r) => r.pieces)).toEqual([60, 50]);
      expect([...storage.records.keys()].every((k) => k.startsWith("kkh.stock."))).toBe(true); // never a batch key
    });
  });
  it("the same operation saves once; other pieces under it are refused", () => {
    withMemoryStorage(() => {
      addStock(60, "typed", "op-a");
      expect(addStock(60, "typed", "op-a")).toMatchObject({ status: "SAVED", record: { id: "1" } });
      expect(addStock(70, "typed", "op-a")).toMatchObject({ status: "INVALID" });
      expect(listStock()).toHaveLength(1);
    });
  });
  it.each([0, -5, 2.5, Number.MAX_SAFE_INTEGER])("%s pieces are refused, nothing written", (pieces) => {
    withMemoryStorage(({ storage }) => {
      expect(addStock(pieces, "typed", "op-x")).toMatchObject({ status: "INVALID" });
      expect(storage.setItem).not.toHaveBeenCalled();
    });
  });
  it("an unreadable record is left out, never repaired; no storage says so", () => {
    withMemoryStorage(({ storage }) => {
      storage.records.set("kkh.stock.1", "{broken"); addStock(5, "typed", "op-y");
      expect(listStock().map((r) => r.pieces)).toEqual([5]);
    });
    expect(listStock()).toEqual([]);
    expect(addStock(5, "typed", "op-z")).toMatchObject({ status: "UNAVAILABLE" });
  });
});

describe("stock in the backup file", () => {
  it("goes into the backup and comes back on a new phone with its own dates, never twice", () => {
    let json = "";
    withMemoryStorage(() => {
      addStock(60, "typed", "op-a", new Date("2026-11-20T09:00:00Z")); addStock(50, "voice", "op-b", new Date("2026-11-27T09:00:00Z"));
      const r = exportBackup(); if (r.status !== "OK") throw new Error("export"); json = r.json;
      expect(JSON.parse(json).stock.map((x: { pieces: number }) => x.pieces)).toEqual([60, 50]);
    });
    withMemoryStorage(() => {
      expect(importBackup(json)).toMatchObject({ status: "RESTORED", stock: 2 });
      expect(listStock().map((r) => [r.pieces, r.createdAt])).toEqual([[60, "2026-11-20T09:00:00.000Z"], [50, "2026-11-27T09:00:00.000Z"]]);
      expect(importBackup(json).stock ?? 0).toBe(0); // the same file again adds nothing
      expect(listStock()).toHaveLength(2);
    });
  });
  it("a tampered stock record in the file is skipped", () => {
    withMemoryStorage(() => {
      const file = JSON.stringify({ format: "kaamkahisab-backup", version: 1, batches: [], stock: [{ opId: "x", pieces: -5, source: "typed", createdAt: "2026-11-20T09:00:00Z" }, { opId: "y", pieces: 7, source: "typed", createdAt: "2026-11-21T09:00:00Z" }] });
      expect(importBackup(file)).toMatchObject({ stock: 1 });
      expect(listStock().map((r) => r.pieces)).toEqual([7]);
    });
  });
});
