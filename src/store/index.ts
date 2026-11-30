import type {
  ApplyOptions, ApplyResult, Batch, BatchId, ExternalStorageChange, FrozenChange, ListBatchesResult,
  LookupResult, ReadBatchResult, UnreadableRecord, Unsubscribe,
} from "../contract";
import { calculateChange, decodeBatch, isId, isOperation, nextBatch, sameOperation } from "./records";
import { loadSampleWith, type SampleResult } from "./sample";

const batchPrefix = "kkh.batch.";
const unavailable = "Browser storage is unavailable.";

function browserStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

function unreadable(key: string, batchId: BatchId | null, reason: string): ReadBatchResult {
  return { status: "UNREADABLE", record: { key, batchId, reason } };
}

function readRaw(raw: string | null, key: string, batchId: BatchId): ReadBatchResult {
  if (raw === null) return { status: "ABSENT" };
  try {
    const batch = decodeBatch(JSON.parse(raw), batchId);
    if (batch) return { status: "FOUND", batch };
    return unreadable(key, batchId, "The saved batch or its history is invalid.");
  } catch {
    return unreadable(key, batchId, "The saved batch could not be decoded.");
  }
}

function readStored(storage: Storage, key: string, batchId: BatchId): ReadBatchResult {
  try {
    return readRaw(storage.getItem(key), key, batchId);
  } catch {
    return unreadable(key, batchId, "The saved batch could not be read.");
  }
}

function lookupRecord(record: ReadBatchResult, change: FrozenChange): LookupResult {
  if (record.status === "UNREADABLE") return { status: "UNREADABLE", reason: record.record.reason };
  if (record.status === "FOUND") {
    const { batch } = record;
    const entry = batch.history.find(({ opId }) => opId === change.opId);
    if (entry) {
      return sameOperation(entry.change, change)
        ? { status: "FOUND", batch, entry }
        : { status: "CONFLICT", reason: "This operation ID belongs to a different change." };
    }
    if (batch.revision === change.expectedRevision) return { status: "ABSENT" };
  } else if (change.expectedRevision === null) {
    return { status: "ABSENT" };
  }
  return { status: "CONFLICT", reason: "The saved batch no longer matches the expected revision." };
}

export function apply(change: FrozenChange, options?: ApplyOptions): ApplyResult {
  if (options?.simulate === "fail_before_write") {
    return { status: "KNOWN_FAILED", reason: "Simulated failure before writing." };
  }

  const storage = browserStorage();
  if (!storage) return { status: "KNOWN_FAILED", reason: unavailable };
  if (!isOperation(change)) return { status: "KNOWN_FAILED", reason: "The frozen change is invalid." };

  const { batchId } = change;
  const key = batchPrefix + batchId;
  let serialized: string;
  try {
    const raw = storage.getItem(key);
    const record = readRaw(raw, key, batchId);
    const existing = lookupRecord(record, change);
    if (existing.status === "FOUND") return { status: "VERIFIED", batch: existing.batch };
    if (existing.status === "UNREADABLE") return { status: "KNOWN_FAILED", reason: existing.reason };
    if (existing.status === "CONFLICT") return existing;

    const before = record.status === "FOUND" ? record.batch : null;
    const result = calculateChange(change, before);
    if (result.status === "INVALID") return result;
    serialized = JSON.stringify(nextBatch(change, before, result.values));

    // Check again at the write boundary. Storage has no atomic compare-and-set.
    const latest = storage.getItem(key);
    if (latest !== raw) {
      const current = lookupRecord(readRaw(latest, key, batchId), change);
      if (current.status === "FOUND") return { status: "VERIFIED", batch: current.batch };
      if (current.status === "UNREADABLE") return { status: "KNOWN_FAILED", reason: current.reason };
      return { status: "CONFLICT", reason: "The saved batch changed before writing." };
    }
  } catch {
    return { status: "KNOWN_FAILED", reason: "The save stopped before writing." };
  }

  try {
    storage.setItem(key, serialized);
  } catch (error) {
    if (error instanceof DOMException && error.name === "QuotaExceededError") {
      return { status: "KNOWN_FAILED", reason: "Browser storage could not accept the batch." };
    }
    return { status: "UNVERIFIED", reason: "The write outcome could not be determined." };
  }

  if (options?.simulate === "ack_lost_after_write") {
    return { status: "UNVERIFIED", reason: "Simulated lost acknowledgement after writing." };
  }
  try {
    const saved = storage.getItem(key);
    if (saved === serialized) {
      const record = readRaw(saved, key, batchId);
      if (record.status === "FOUND") return { status: "VERIFIED", batch: record.batch };
    }
  } catch {
    return { status: "UNVERIFIED", reason: "The written batch could not be read back." };
  }
  return { status: "UNVERIFIED", reason: "The read-back did not match the written batch." };
}

export function lookup(change: FrozenChange): LookupResult {
  if (!isOperation(change)) return { status: "CONFLICT", reason: "The frozen change is invalid." };
  return lookupRecord(readBatch(change.batchId), change);
}

export function readBatch(batchId: BatchId): ReadBatchResult {
  const key = batchPrefix + batchId;
  if (!isId(batchId)) return unreadable(key, null, "The batch key has no valid ID.");
  const storage = browserStorage();
  if (!storage) return unreadable(key, batchId, unavailable);
  return readStored(storage, key, batchId);
}

export function listBatches(): ListBatchesResult {
  const storage = browserStorage();
  if (!storage) return { status: "UNREADABLE", reason: unavailable };
  const batches: Batch[] = [];
  const unreadable: UnreadableRecord[] = [];
  try {
    const keys = new Set<string>();
    for (let index = 0, length = storage.length; index < length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(batchPrefix)) keys.add(key);
    }
    for (const key of keys) {
      const batchId = key.slice(batchPrefix.length);
      if (!isId(batchId)) {
        unreadable.push({ key, batchId: null, reason: "The batch key has no valid ID." });
        continue;
      }
      const record = readStored(storage, key, batchId);
      if (record.status === "FOUND") batches.push(record.batch);
      if (record.status === "UNREADABLE") unreadable.push(record.record);
    }
  } catch {
    return { status: "UNREADABLE", reason: "Browser storage keys could not be read." };
  }
  return { status: "READABLE", batches, unreadable };
}

export function subscribeToExternalChanges(listener: (change: ExternalStorageChange) => void): Unsubscribe {
  const storage = browserStorage();
  if (!storage) return () => {};
  const target = window;

  function handleStorage({ storageArea, key }: StorageEvent) {
    if (storageArea !== storage || (key !== null && !key.startsWith(batchPrefix))) return;
    const id = key?.slice(batchPrefix.length);
    listener({ key, batchId: isId(id) ? id : null });
  }

  target.addEventListener("storage", handleStorage);
  return () => target.removeEventListener("storage", handleStorage);
}

/** Names, sample ids or stock changed in another tab. They never touch a figure, so a plain
 * re-read is enough (batch keys have their own listener above). */
export function subscribeToSideChanges(listener: () => void): Unsubscribe {
  const storage = browserStorage();
  if (!storage) return () => {};
  function handleStorage({ storageArea, key }: StorageEvent) {
    if (storageArea !== storage || key === null) return;
    if (key.startsWith("kkh.contractor.") || key.startsWith("kkh.stock.") || key === "kkh.sample") listener();
  }
  window.addEventListener("storage", handleStorage);
  return () => window.removeEventListener("storage", handleStorage);
}

export { exportBackup, importBackup, type BackupResult, type RestoreSummary } from "./backup";
export { readContractors, setContractor, type Contractors, type SetContractorResult } from "./contractors";
export { readSampleIds, removeSample, type SampleResult } from "./sample";
export { addStock, listStock, restoreStock, type AddStockResult, type StockRecord } from "./stock";

/** The demo link's sample hisaab, written through the same verified apply as every batch. */
export function loadSample(now: Date = new Date()): SampleResult {
  return loadSampleWith(apply, now);
}
