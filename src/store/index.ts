import type {
  ApplyOptions, ApplyResult, BatchId, ExternalStorageChange, FrozenChange, ListBatchesResult,
  LookupResult, ReadBatchResult, Unsubscribe,
} from "../contract";

export function apply(_change: FrozenChange, _options?: ApplyOptions): ApplyResult {
  throw new Error("not implemented");
}

export function lookup(_change: FrozenChange): LookupResult {
  throw new Error("not implemented");
}

export function readBatch(_batchId: BatchId): ReadBatchResult {
  throw new Error("not implemented");
}

export function listBatches(): ListBatchesResult {
  throw new Error("not implemented");
}

export function subscribeToExternalChanges(_listener: (change: ExternalStorageChange) => void): Unsubscribe {
  throw new Error("not implemented");
}
