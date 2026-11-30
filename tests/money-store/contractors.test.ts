import { describe, expect, it } from "vitest";
import { WORKED_EXAMPLE } from "../../src/contract";
import type { FrozenChange } from "../../src/contract";
import { apply, exportBackup, importBackup, readContractors, setContractor } from "../../src/store";
import { cleanContractorName } from "../../src/store/contractors";
import { withMemoryStorage } from "./memory-storage";

const create = (batchId: string, pieces = 20) => ({
  kind: "create", batchId, opId: `create-${batchId}-${pieces}`, expectedRevision: null,
  payload: { ...WORKED_EXAMPLE.draft, pieces, createdAt: "2026-11-29T06:30:00Z" },
}) as const satisfies FrozenChange;

describe("contractor names beside saved batches", () => {
  it("names a saved batch, reads it back, and an empty name removes it", () => {
    withMemoryStorage(({ storage }) => {
      expect(apply(create("1")).status).toBe("VERIFIED");
      const before = storage.records.get("kkh.batch.1");
      expect(setContractor("1", "  रमेश   सेठ ")).toBe("SAVED");
      expect(readContractors()).toEqual({ 1: "रमेश सेठ" });
      expect(storage.records.get("kkh.batch.1")).toBe(before); // the batch record is never touched
      expect(setContractor("1", "   ")).toBe("CLEARED");
      expect(readContractors()).toEqual({});
    });
  });
  it("only a saved batch can be named", () => {
    withMemoryStorage(() => { expect(setContractor("9", "रमेश")).toBe("NO_BATCH"); expect(readContractors()).toEqual({}); });
  });
  it("without browser storage there are no names and saving one says so", () => {
    expect(readContractors()).toEqual({});
    expect(setContractor("1", "रमेश")).toBe("UNAVAILABLE");
  });
  it("names are cleaned: control and text-direction characters go, and at most 40 characters stay", () => {
    expect(cleanContractorName("रमेश‮सेठ\n")).toBe("रमेश सेठ");
    expect([...cleanContractorName("क".repeat(60))]).toHaveLength(40);
    expect(cleanContractorName(42)).toBe("");
  });
  it("an odd batch id never reaches an object prototype", () => {
    withMemoryStorage(({ storage }) => {
      storage.records.set("kkh.batch.__proto__", "{}"); storage.records.set("kkh.contractor.__proto__", "x");
      const names = readContractors();
      expect(names.__proto__).toBe("x"); expect(({} as Record<string, unknown>).x).toBeUndefined();
    });
  });
});

describe("contractor names in a backup", () => {
  function backupWithNames(): string {
    let json = "";
    withMemoryStorage(() => {
      apply(create("1")); apply(create("2"));
      setContractor("1", "रमेश सेठ");
      const result = exportBackup();
      if (result.status !== "OK") throw new Error("export failed");
      json = result.json;
    });
    return json;
  }
  it("are exported for exported batches only, and a file without names still restores", () => {
    const data = JSON.parse(backupWithNames());
    expect(data.contractors).toEqual({ 1: "रमेश सेठ" });
    delete data.contractors;
    withMemoryStorage(() => {
      expect(importBackup(JSON.stringify(data))).toEqual({ status: "RESTORED", added: 2, alreadyHere: 0, conflicts: 0, invalid: 0 });
    });
  });
  it("come back with the batches on a new phone", () => {
    const json = backupWithNames();
    withMemoryStorage(() => {
      expect(importBackup(json)).toMatchObject({ added: 2, names: 1 });
      expect(readContractors()).toEqual({ 1: "रमेश सेठ" });
    });
  });
  it("never name a different batch with the same number, and never replace a name she gave here", () => {
    const json = backupWithNames();
    withMemoryStorage(() => {
      apply(create("1", 50)); // a different batch 1 lives here
      expect(importBackup(json)).toMatchObject({ added: 1, conflicts: 1 });
      expect(readContractors()).toEqual({});
    });
    withMemoryStorage(() => {
      expect(importBackup(json)).toMatchObject({ names: 1 });
      setContractor("1", "सलमा बी");
      const again = importBackup(json);
      expect(again.names ?? 0).toBe(0);
      expect(readContractors()).toEqual({ 1: "सलमा बी" });
    });
  });
});
