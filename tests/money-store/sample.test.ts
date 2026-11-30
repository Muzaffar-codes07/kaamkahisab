import { describe, expect, it } from "vitest";
import { WORKED_EXAMPLE } from "../../src/contract";
import type { FrozenChange } from "../../src/contract";
import { calculate } from "../../src/money";
import { apply, exportBackup, listBatches, loadSample, readContractors, readSampleIds, removeSample, setContractor } from "../../src/store";
import { loadSampleWith } from "../../src/store/sample";
import { withMemoryStorage } from "./memory-storage";

const real = (batchId: string) => ({
  kind: "create", batchId, opId: `real-${batchId}`, expectedRevision: null,
  payload: { ...WORKED_EXAMPLE.draft, createdAt: "2026-11-30T06:30:00Z" },
}) as const satisfies FrozenChange;
const owed = () => {
  const list = listBatches();
  return list.status === "READABLE" ? list.batches.reduce((sum, b) => {
    const r = calculate(b); return r.status === "VALID" ? sum + r.totals.remainingPaise : sum;
  }, 0) : -1;
};

describe("the demo's sample hisaab", () => {
  it("fills an empty hisaab with 3 verified batches and 2 contractors, all marked as sample", () => {
    withMemoryStorage(() => {
      expect(loadSample(new Date("2026-11-30T10:00:00Z"))).toEqual({ status: "LOADED", count: 3 });
      expect(readSampleIds()).toEqual(["1", "2", "3"]);
      expect(readContractors()).toEqual({ 1: "रमेश सेठ", 2: "सलमा बी", 3: "रमेश सेठ" });
      expect(owed()).toBe(8000 + 12500 + 21000);
      expect(loadSample()).toEqual({ status: "ALREADY" });
    });
  });
  it("never mixes with a real hisaab: it loads only when no batch is saved", () => {
    withMemoryStorage(({ storage }) => {
      expect(apply(real("1")).status).toBe("VERIFIED");
      const before = new Map(storage.records);
      expect(loadSample()).toEqual({ status: "NOT_EMPTY" });
      expect(storage.records).toEqual(before);
    });
  });
  it("removal takes away exactly the sample; a real batch saved after it stays, with its name", () => {
    withMemoryStorage(({ storage }) => {
      loadSample();
      expect(apply(real("4")).status).toBe("VERIFIED"); setContractor("4", "असली सेठ");
      expect(removeSample()).toEqual({ status: "REMOVED", count: 3 });
      const list = listBatches();
      expect(list.status === "READABLE" && list.batches.map((b) => b.id)).toEqual(["4"]);
      expect(readContractors()).toEqual({ 4: "असली सेठ" });
      expect(storage.records.has("kkh.sample")).toBe(false);
      expect(removeSample()).toEqual({ status: "NONE" });
    });
  });
  it("is never part of her backup", () => {
    withMemoryStorage(() => {
      loadSample(); apply(real("4")); setContractor("4", "असली सेठ");
      const result = exportBackup();
      if (result.status !== "OK") throw new Error("export failed");
      const data = JSON.parse(result.json);
      expect(data.batches.map((b: { id: string }) => b.id)).toEqual(["4"]);
      expect(data.contractors).toEqual({ 4: "असली सेठ" });
    });
  });
  it("a write that fails part-way leaves nothing behind", () => {
    withMemoryStorage(({ storage }) => {
      let calls = 0;
      const flaky = (change: FrozenChange) => (++calls === 2 ? { status: "KNOWN_FAILED", reason: "test" } as const : apply(change));
      expect(loadSampleWith(flaky)).toEqual({ status: "UNAVAILABLE" });
      expect([...storage.records.keys()].filter((k) => k.startsWith("kkh.batch.") || k === "kkh.sample")).toEqual([]);
    });
  });
  it("if the sample marker can't be saved, nothing is written (review of #68)", () => {
    withMemoryStorage(({ storage }) => {
      const real = storage.setItem.getMockImplementation()!;
      storage.setItem.mockImplementation((key: string, value: string) => { if (key === "kkh.sample") throw new Error("quota"); real(key, value); });
      expect(loadSample()).toEqual({ status: "UNAVAILABLE" });
      expect([...storage.records.keys()]).toEqual([]);
    });
  });
  it("if a name can't be saved, every sample batch, name and the marker are removed (review of #68)", () => {
    withMemoryStorage(({ storage }) => {
      const real = storage.setItem.getMockImplementation()!;
      storage.setItem.mockImplementation((key: string, value: string) => { if (key === "kkh.contractor.2") throw new Error("quota"); real(key, value); });
      expect(loadSample()).toEqual({ status: "UNAVAILABLE" });
      expect([...storage.records.keys()]).toEqual([]);
    });
  });
  it("a real batch another tab saves during loading is never removed (review of #68)", () => {
    for (const racing of ["1", "2"]) {
      withMemoryStorage(({ storage }) => {
        let calls = 0;
        const result = loadSampleWith((change) => {
          if (++calls === Number(racing)) { expect(apply(real(racing)).status).toBe("VERIFIED"); setContractor(racing, "असली सेठ"); }
          return apply(change);
        });
        expect(result).toEqual({ status: "UNAVAILABLE" });
        const list = listBatches();
        expect(list.status === "READABLE" && list.batches.map((b) => [b.id, b.pieces])).toEqual([[racing, WORKED_EXAMPLE.draft.pieces]]);
        expect(readContractors()).toEqual({ [racing]: "असली सेठ" });
        expect(storage.records.has("kkh.sample")).toBe(false);
      });
    }
  });
  it("while loading, every written batch is already marked as sample", () => {
    withMemoryStorage(() => {
      const seen: (readonly string[])[] = [];
      expect(loadSampleWith((change) => { seen.push(readSampleIds()); return apply(change); })).toMatchObject({ status: "LOADED" });
      expect(seen).toEqual([["1", "2", "3"], ["1", "2", "3"], ["1", "2", "3"]]);
    });
  });
  it("without browser storage it says so", () => {
    expect(loadSample()).toEqual({ status: "UNAVAILABLE" });
    expect(removeSample()).toEqual({ status: "UNAVAILABLE" });
    expect(readSampleIds()).toEqual([]);
  });
});
