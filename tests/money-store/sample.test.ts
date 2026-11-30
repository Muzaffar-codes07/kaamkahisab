// The demo link's sample is the full showcase: every screen has something to show, and it never
// mixes with, overwrites or leaves traces in a real hisaab.
import { describe, expect, it } from "vitest";
import { WORKED_EXAMPLE } from "../../src/contract";
import type { Batch, FrozenChange } from "../../src/contract";
import { calculate } from "../../src/money";
import { addStock, apply, exportBackup, importBackup, listBatches, listStock, loadSample, readContractors, readSampleIds, removeSample, setContractor } from "../../src/store";
import { decodeBatch } from "../../src/store/records";
import { loadSampleWith } from "../../src/store/sample";
import { buildShowcase, buildShowcaseBackup } from "../../src/store/showcase";
import { withMemoryStorage } from "./memory-storage";

const NOW = new Date("2026-11-30T15:00:00+05:30");
const real = (batchId: string) => ({
  kind: "create", batchId, opId: `real-${batchId}`, expectedRevision: null,
  payload: { ...WORKED_EXAMPLE.draft, createdAt: "2026-11-30T06:30:00Z" },
}) as const satisfies FrozenChange;
const owed = () => {
  const list = listBatches();
  return list.status === "READABLE" ? list.batches.reduce((sum, b) => { const r = calculate(b); return r.status === "VALID" ? sum + r.totals.remainingPaise : sum; }, 0) : -1;
};
const ids = Array.from({ length: 12 }, (_, i) => String(i + 1));

describe("the showcase data", () => {
  it("is twelve valid records with payments, rejects and a rate correction dated on their own days", () => {
    const { batches, contractors, stock } = buildShowcase(NOW);
    expect(batches.map((b) => b.id)).toEqual(ids);
    for (const b of batches) expect(decodeBatch(JSON.parse(JSON.stringify(b)), b.id)).not.toBeNull();
    const kinds = batches.flatMap((b) => b.history.map((h) => h.kind));
    for (const k of ["create", "add_payment", "set_rejected", "correct_rate"]) expect(kinds).toContain(k);
    const pay = batches[0]!.history[1]!;
    expect(pay.kind).toBe("add_payment"); expect(Date.parse(pay.time)).toBeLessThan(NOW.getTime() - 30 * 86_400_000); // 33 days ago
    expect(batches.at(-1)!.createdAt.slice(0, 10)).toBe(NOW.toISOString().slice(0, 10)); // today's batch
    expect(Object.keys(contractors)).toHaveLength(11); expect(contractors["10"]).toBeUndefined(); // one with no name
    expect(stock.map((s) => s.pieces)).toEqual([120, 150, 100, 80]);
    expect(batches.some((b) => b.source === "typed")).toBe(true);
  });
  it("as a backup file it restores completely into an empty phone", () => {
    withMemoryStorage(() => {
      expect(importBackup(buildShowcaseBackup(NOW))).toEqual({ status: "RESTORED", added: 12, alreadyHere: 0, conflicts: 0, invalid: 0, names: 11, stock: 4 });
      expect(owed()).toBe(82850);
      expect(listStock().reduce((a, s) => a + s.pieces, 0)).toBe(450);
    });
  });
});

describe("the demo link's sample hisaab", () => {
  it("fills an empty hisaab with the whole showcase, all marked as sample", () => {
    withMemoryStorage(() => {
      expect(loadSample(NOW)).toEqual({ status: "LOADED", count: 12 });
      expect(readSampleIds()).toEqual(ids);
      expect(readContractors()["1"]).toBe("रमेश सेठ");
      expect(owed()).toBe(82850);
      expect(listStock()).toHaveLength(4);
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
  it("removal takes away exactly the sample and its stock; real records saved after it stay", () => {
    withMemoryStorage(({ storage }) => {
      loadSample(NOW);
      expect(apply(real("13")).status).toBe("VERIFIED"); setContractor("13", "असली सेठ"); addStock(25, "typed", "real-stock");
      expect(removeSample()).toEqual({ status: "REMOVED", count: 12 });
      const list = listBatches();
      expect(list.status === "READABLE" && list.batches.map((b) => b.id)).toEqual(["13"]);
      expect(readContractors()).toEqual({ 13: "असली सेठ" });
      expect(listStock().map((s) => s.opId)).toEqual(["real-stock"]);
      expect(storage.records.has("kkh.sample")).toBe(false);
      expect(removeSample()).toEqual({ status: "NONE" });
    });
  });
  it("is never part of her backup (batches, names or stock)", () => {
    withMemoryStorage(() => {
      loadSample(NOW); apply(real("13")); setContractor("13", "असली सेठ"); addStock(25, "typed", "real-stock");
      const result = exportBackup();
      if (result.status !== "OK") throw new Error("export failed");
      const data = JSON.parse(result.json);
      expect(data.batches.map((b: { id: string }) => b.id)).toEqual(["13"]);
      expect(data.contractors).toEqual({ 13: "असली सेठ" });
      expect(data.stock.map((s: { opId: string }) => s.opId)).toEqual(["real-stock"]);
    });
  });
  it("a write that fails part-way leaves nothing behind", () => {
    withMemoryStorage(({ storage }) => {
      let calls = 0;
      const flaky = (b: Batch) => { if (++calls === 2) return false; storage.setItem(`kkh.batch.${b.id}`, JSON.stringify(b)); return true; };
      expect(loadSampleWith(NOW, flaky)).toEqual({ status: "UNAVAILABLE" });
      expect([...storage.records.keys()].filter((k) => k.startsWith("kkh.batch.") || k.startsWith("kkh.contractor.") || k === "kkh.sample")).toEqual([]);
    });
  });
  it("if the sample marker can't be saved, nothing is written", () => {
    withMemoryStorage(({ storage }) => {
      const realSet = storage.setItem.getMockImplementation()!;
      storage.setItem.mockImplementation((key: string, value: string) => { if (key === "kkh.sample") throw new Error("quota"); realSet(key, value); });
      expect(loadSample(NOW)).toEqual({ status: "UNAVAILABLE" });
      expect([...storage.records.keys()]).toEqual([]);
    });
  });
  it("if a name can't be saved, every sample batch, name and the marker are removed", () => {
    withMemoryStorage(({ storage }) => {
      const realSet = storage.setItem.getMockImplementation()!;
      storage.setItem.mockImplementation((key: string, value: string) => { if (key === "kkh.contractor.2") throw new Error("quota"); realSet(key, value); });
      expect(loadSample(NOW)).toEqual({ status: "UNAVAILABLE" });
      expect([...storage.records.keys()]).toEqual([]);
    });
  });
  it("while loading, every written batch is already marked as sample", () => {
    withMemoryStorage(({ storage }) => {
      const seen: (readonly string[])[] = [];
      expect(loadSampleWith(NOW, (b) => { seen.push(readSampleIds()); storage.setItem(`kkh.batch.${b.id}`, JSON.stringify(b)); return true; })).toMatchObject({ status: "LOADED" });
      expect(seen.every((s) => s.length === 12)).toBe(true);
    });
  });
  it("a real batch another tab saves during loading is never removed", () => {
    for (const racing of ["1", "2"]) {
      withMemoryStorage(({ storage }) => {
        let calls = 0;
        const result = loadSampleWith(NOW, (b) => {
          if (++calls === Number(racing)) { expect(apply(real(racing)).status).toBe("VERIFIED"); setContractor(racing, "असली सेठ"); }
          const key = `kkh.batch.${b.id}`;
          if (storage.getItem(key) !== null) return false; // the default writer never overwrites
          storage.setItem(key, JSON.stringify(b)); return true;
        });
        expect(result).toEqual({ status: "UNAVAILABLE" });
        const list = listBatches();
        expect(list.status === "READABLE" && list.batches.map((b) => [b.id, b.pieces])).toEqual([[racing, WORKED_EXAMPLE.draft.pieces]]);
        expect(readContractors()).toEqual({ [racing]: "असली सेठ" });
        expect(storage.records.has("kkh.sample")).toBe(false);
      });
    }
  });
  it("without browser storage it says so", () => {
    expect(loadSample()).toEqual({ status: "UNAVAILABLE" });
    expect(removeSample()).toEqual({ status: "UNAVAILABLE" });
    expect(readSampleIds()).toEqual([]);
  });
});
