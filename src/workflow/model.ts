// Lane A workflow model and injected boundary dependencies.
import type {
  Batch, BatchId, CalculationResult, ClarificationField, DraftValues, ExplanationRow, IsoTimestamp,
  ListBatchesResult, ParseResult, ReadBatchResult, ReplyId, WorkflowDraft, WorkflowEvent,
  WorkflowModel, WorkflowState, WorkflowTransition,
} from "../contract";
import { calculate, explain } from "../money";
import { listBatches, readBatch } from "../store";

/** Outside reads and value sources. Tests inject honest fakes; the app uses defaultDeps. */
export interface WorkflowDeps {
  readonly calculate: (draft: DraftValues) => CalculationResult;
  readonly explain: (batch: Batch) => readonly ExplanationRow[];
  readonly readBatch: (batchId: BatchId) => ReadBatchResult;
  readonly listBatches: () => ListBatchesResult;
  readonly now: () => IsoTimestamp;
  readonly newId: () => string;
}

export const defaultDeps: WorkflowDeps = {
  calculate, explain, readBatch, listBatches,
  now: () => new Date().toISOString(),
  newId: () => globalThis.crypto.randomUUID(),
};

export type ListenPurpose = Extract<WorkflowEvent, { type: "listen" }>['purpose'];
/** An intent that needs a saved batch; kept while the app asks which batch. */
export type TargetIntent = Extract<ParseResult, { kind: "draft" | "add_payment" | "set_rejected" | "query" | "explain" }>;

const FIGURES = ["batchId", "pieces", "ratePaise", "receivedPaise", "rejectedCount", "grossPaise", "remainingPaise"] as const;

/** The value keys each reply may carry, for lane B's formatReply. Money is integer paise.
 * readback: no `kind`/`batchId` means a new batch; amends add `kind` (correct_rate |
 * add_payment | set_rejected) and `batchId`, and add_payment adds `deltaPaise`.
 * clarify_field: `field` is a ClarificationField, `reason` missing | ambiguous | invalid.
 * Its optional `issueCode` receipt_above_gross carries the verified `grossPaise` total.
 * unreadable_record: `status` is missing | unreadable; `batchId` may be "" when unknown.
 * Spoken batch references are matched to saved IDs as ASCII digits ("batch teen" → "3").
 */
export const REPLY_VALUE_KEYS: Readonly<Record<ReplyId, readonly string[]>> = {
  intro: [], replay_offer: [],
  readback: [...FIGURES, "kind", "deltaPaise"],
  clarify_field: ["field", "reason", "issueCode", "grossPaise"],
  unsupported_rate_basis: ["basis"],
  incoming_or_handed_over: [], incoming_not_supported: [], not_understood: [],
  saved: FIGURES,
  save_failed: [], unverified: ["batchId"], conflict: ["batchId"],
  query_balance: FIGURES,
  explain_gross: ["batchId", "pieces", "ratePaise", "grossPaise"],
  explain_received: ["batchId", "receivedPaise"],
  explain_remaining: ["batchId", "remainingPaise"],
  rejected_count: ["batchId", "rejectedCount"],
  cancelled: [],
  unreadable_record: ["batchId", "status"],
  voice_unavailable: [], tts_unavailable: [],
  // status: ok | unreadable | too_large. skippedCount: records that were not added.
  total_owed: ["status", "totalPaise", "batchCount", "skippedCount"],
};

/** The contract's WorkflowModel plus lane A's own in-memory fields. Still a WorkflowModel. */
export interface ControllerModel extends WorkflowModel {
  readonly listenPurpose: ListenPurpose | null;
  readonly requestedField: ClarificationField | null;
  /** The current recognition session and the final segment IDs already handled in it. */
  readonly heardSession: string | null;
  readonly heardSegmentIds: readonly number[];
  /** Earlier sessions: any late final from one of them is stale and dropped. */
  readonly pastSessions: readonly string[];
  readonly cancelRequested: boolean;
  readonly suspended: boolean;
  /** No lookup snapshot can settle a write that has not returned yet. */
  readonly applyInFlight: boolean;
  readonly lookupInFlight: boolean;
  readonly storageRefreshPending: boolean;
  /** The intent waiting for her to say or select which batch. */
  readonly awaitingBatch: TargetIntent | null;
}

export interface ControllerTransition extends WorkflowTransition { readonly model: ControllerModel }

export function createWorkflow(): ControllerModel {
  return {
    state: "IDLE", selectedBatchId: null, draft: null, draftRevision: 0,
    confirmationRevision: null, pendingOperation: null, lastReply: null,
    listenPurpose: null, requestedField: null, heardSession: null, heardSegmentIds: [], pastSessions: [],
    cancelRequested: false, suspended: false, awaitingBatch: null,
    applyInFlight: false, lookupInFlight: false, storageRefreshPending: false,
  };
}

/** Accepts any WorkflowModel; lane A's extra fields default when absent. */
export function asControllerModel(model: WorkflowModel): ControllerModel {
  const m = model as Partial<ControllerModel> & WorkflowModel;
  return {
    ...model,
    listenPurpose: m.listenPurpose ?? null,
    requestedField: m.requestedField ?? null,
    heardSession: m.heardSession ?? null,
    heardSegmentIds: m.heardSegmentIds ?? [],
    pastSessions: m.pastSessions ?? [],
    cancelRequested: m.cancelRequested ?? false,
    suspended: m.suspended ?? false,
    awaitingBatch: m.awaitingBatch ?? null,
    applyInFlight: m.applyInFlight ?? model.state === "SAVING",
    lookupInFlight: m.lookupInFlight ?? false,
    storageRefreshPending: m.storageRefreshPending ?? false,
  };
}

export const CREATE_REQUIRED = ["pieces", "ratePaise", "receivedPaise"] as const;

