import type {
  ApplyOptions, ApplyResult, Batch, BatchId, ExternalStorageChange, FrozenChange, ListBatchesResult,
  LookupResult, ReadBatchResult, Unsubscribe,
} from "../contract";
import { calculate } from "../money";

const batchKey = (id: BatchId) => `kkh.batch.${id}`;

export function apply(change: FrozenChange, options?: ApplyOptions): ApplyResult {
  if (change.kind !== "create" || (options?.simulate && options.simulate !== "none")) {
    throw new Error("not implemented");
  }

  const result = calculate(change.payload);
  if (result.status === "INVALID") return result;

  const { batchId, opId, payload: { createdAt } } = change;
  const key = batchKey(batchId);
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

export function lookup(_change: FrozenChange): LookupResult {
  throw new Error("not implemented");
}

export function readBatch(batchId: BatchId): ReadBatchResult {
  const key = batchKey(batchId);
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return { status: "ABSENT" };
    const batch = JSON.parse(raw) as Batch;
    if (
      batch.id === batchId && batch.schemaVersion === 1 && batch.revision === 1 &&
      Array.isArray(batch.history) && Array.isArray(batch.appliedOpIds) &&
      calculate(batch).status === "VALID"
    ) return { status: "FOUND", batch };
  } catch {
    // A read or parse failure has the same outcome as an invalid stored record.
  }
  return { status: "UNREADABLE", record: { key, batchId, reason: "The saved batch could not be read." } };
}

export function listBatches(): ListBatchesResult {
  throw new Error("not implemented");
}

export function subscribeToExternalChanges(_listener: (change: ExternalStorageChange) => void): Unsubscribe {
  throw new Error("not implemented");
}
