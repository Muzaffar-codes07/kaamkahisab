// Lane C sample hisaab for the demo link (?demo): the full showcase (src/store/showcase.ts) — six
// weeks, twelve batches, three contractors, payments, rejects, a rate correction and stock — so a
// first-time visitor sees everything the app does without speaking. Loaded only on an explicit tap
// and only into an empty hisaab; every record is written, read back and checked like a normal save;
// removed in one tap; never included in a backup. The batch ids are kept under kkh.sample.
import type { Batch } from "../contract";
import { setContractor } from "./contractors";
import { decodeBatch } from "./records";
import { SHOWCASE_OP_PREFIX, buildShowcase } from "./showcase";
import { listStock, restoreStock } from "./stock";

const SAMPLE_KEY = "kkh.sample";
const batchPrefix = "kkh.batch.";
const contractorPrefix = "kkh.contractor.";
const stockPrefix = "kkh.stock.";

export type SampleResult =
  | { readonly status: "LOADED" | "REMOVED"; readonly count: number }
  | { readonly status: "ALREADY" | "NOT_EMPTY" | "NONE" | "UNAVAILABLE" };

function browserStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

function batchKeys(storage: Storage): string[] {
  const keys: string[] = [];
  for (let index = 0, length = storage.length; index < length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith(batchPrefix)) keys.push(key);
  }
  return keys;
}

/** The ids of the sample batches now saved; [] when there is no sample or it can't be read. */
export function readSampleIds(): readonly string[] {
  const storage = browserStorage();
  if (!storage) return [];
  try {
    const value: unknown = JSON.parse(storage.getItem(SAMPLE_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && /^\d+$/.test(id)) : [];
  } catch {
    return [];
  }
}

function removeIds(storage: Storage, ids: readonly string[]): void {
  for (const id of ids) { storage.removeItem(batchPrefix + id); storage.removeItem(contractorPrefix + id); }
}

/** Writes one batch record unless its key is taken, then reads it back and checks it. */
function writeBatchRecord(storage: Storage, batch: Batch): boolean {
  const key = batchPrefix + batch.id;
  if (storage.getItem(key) !== null) return false; // never over another batch (another tab may have saved one)
  const serialized = JSON.stringify(batch);
  storage.setItem(key, serialized);
  const raw = storage.getItem(key);
  return raw === serialized && decodeBatch(JSON.parse(raw), batch.id) !== null;
}

/** The sample's stock entries (their operation ids carry the showcase prefix). */
function removeSampleStock(storage: Storage): void {
  for (const r of listStock()) if (r.opId.startsWith(SHOWCASE_OP_PREFIX)) storage.removeItem(stockPrefix + r.id);
}

/** Loads the showcase into an empty hisaab only: a real batch is never mixed with sample ones.
 * The sample marker is written first, so a batch written later is always known to be sample. Any
 * failure after that removes only what this load wrote (a batch another tab saved meanwhile is
 * never touched), and the marker last. `writeBatch` is replaceable for tests. */
export function loadSampleWith(now: Date = new Date(), writeBatch?: (batch: Batch) => boolean): SampleResult {
  const storage = browserStorage();
  if (!storage) return { status: "UNAVAILABLE" };
  const showcase = buildShowcase(now), write = writeBatch ?? ((b: Batch) => writeBatchRecord(storage, b));
  const ids = showcase.batches.map((b) => b.id), marker = JSON.stringify(ids);
  try {
    if (readSampleIds().length) return { status: "ALREADY" };
    if (batchKeys(storage).length) return { status: "NOT_EMPTY" };
  } catch {
    return { status: "UNAVAILABLE" };
  }
  const written: string[] = [];
  let stockWritten = false;
  try {
    storage.setItem(SAMPLE_KEY, marker);
    if (storage.getItem(SAMPLE_KEY) !== marker) throw new Error("sample marker not saved");
    for (const batch of showcase.batches) {
      if (!write(batch)) throw new Error("sample batch not saved");
      written.push(batch.id);
      const name = showcase.contractors[batch.id];
      if (name && setContractor(batch.id, name) !== "SAVED") throw new Error("sample name not saved");
    }
    stockWritten = true;
    restoreStock(showcase.stock);
    return { status: "LOADED", count: ids.length };
  } catch {
    try {
      removeIds(storage, written);
      if (stockWritten) removeSampleStock(storage);
      storage.removeItem(SAMPLE_KEY);
    } catch { /* still marked: removable, never backed up */ }
    return { status: "UNAVAILABLE" };
  }
}

/** Removes exactly the sample batches, their names and the sample's stock; real records are never touched. */
export function removeSample(): SampleResult {
  const storage = browserStorage();
  if (!storage) return { status: "UNAVAILABLE" };
  const ids = readSampleIds();
  if (!ids.length) return { status: "NONE" };
  try {
    removeIds(storage, ids);
    removeSampleStock(storage);
    storage.removeItem(SAMPLE_KEY);
    return { status: "REMOVED", count: ids.length };
  } catch {
    return { status: "UNAVAILABLE" };
  }
}
