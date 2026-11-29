import type {
  ApplyOptions, ApplyResult, Batch, BatchId, ExternalStorageChange, FrozenChange, ListBatchesResult,
  LookupResult, ReadBatchResult, UnreadableRecord, Unsubscribe,
} from "../contract";
import { calculate } from "../money";
import { decodeBatch, isId, isOperation, sameOperation } from "./records";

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
  if (change.kind !== "create" || (options?.simulate && options.simulate !== "none")) {
    throw new Error("not implemented");
  }

  const result = calculate(change.payload);
  if (result.status === "INVALID") return result;

  const { batchId, opId, payload: { createdAt } } = change;
  const key = batchPrefix + batchId;
  const batch: Batch = {
    ...result.values,
    id: batchId,
    schemaVersion: 1,
    revision: 1,
    createdAt,
    appliedOpIds: [opId],
    history: [{ opId, kind: "create", time: createdAt, before: null, after: result.values, change }],
  };

  let storage: Storage;
  let raw: string;
  try {
    storage = window.localStorage;
    raw = JSON.stringify(batch);
    if (storage.getItem(key) !== null) {
      return { status: "CONFLICT", reason: "This batch ID already has a stored record." };
    }
  } catch {
    return { status: "KNOWN_FAILED", reason: "Browser storage could not be read before writing." };
  }

  try {
    storage.setItem(key, raw);
    if (storage.getItem(key) === raw) return { status: "VERIFIED", batch };
  } catch {
    return { status: "UNVERIFIED", reason: "The save could not be verified." };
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

export function subscribeToExternalChanges(_listener: (change: ExternalStorageChange) => void): Unsubscribe {
  throw new Error("not implemented");
}
