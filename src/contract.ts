/** Frozen cross-lane API. Coordinate changes with all affected lanes before editing.
 * All numbers are safe integers; money is integer paise. Types do not replace validation.
 * Lane A owns orchestration/consent, B owns pure language, C owns money/storage.
 */
export type BatchId = string;
export type OperationId = string;
export type IsoTimestamp = string;
export type Source = "voice" | "typed";
export type MutationKind = "create" | "correct_rate" | "add_payment" | "set_rejected";

export interface BatchValues {
  readonly pieces: number;
  readonly rejectedCount: number;
  readonly ratePaise: number;
  readonly receivedPaise: number;
  readonly source: Source;
}
export type DraftFields = Readonly<Partial<Omit<BatchValues, "source">>>;
export type DraftValues = Readonly<Partial<BatchValues>>;

interface ChangeBase {
  readonly opId: OperationId;
  readonly batchId: BatchId;
}
/** Freeze once after fresh consent. Retry preserves ALL fields, including base revision.
 * An existing opId is success only when kind, payload and history match; otherwise CONFLICT.
 * Creation requires a missing batch (null base); updates require the saved base revision.
 */
export type FrozenChange = ChangeBase & (
  | { readonly kind: "create"; readonly expectedRevision: null;
      readonly payload: BatchValues & { readonly createdAt: IsoTimestamp } }
  | { readonly kind: "correct_rate"; readonly expectedRevision: number;
      readonly payload: { readonly ratePaise: number; readonly source: Source } }
  | { readonly kind: "add_payment"; readonly expectedRevision: number;
      readonly payload: { readonly deltaPaise: number; readonly source: Source } }
  | { readonly kind: "set_rejected"; readonly expectedRevision: number;
      readonly payload: { readonly rejectedCount: number; readonly source: Source } }
);
export interface HistoryEntry {
  readonly opId: OperationId;
  readonly kind: MutationKind;
  readonly time: IsoTimestamp;
  readonly before: BatchValues | null;
  readonly after: BatchValues;
  readonly change: FrozenChange;
}
export interface Batch extends BatchValues {
  readonly id: BatchId;
  readonly createdAt: IsoTimestamp;
  readonly appliedOpIds: readonly OperationId[];
  readonly history: readonly HistoryEntry[];
  readonly schemaVersion: 1;
  readonly revision: number;
}

export type ValidationCode = "missing_field" | "non_integer" | "negative_count"
  | "fractional_count" | "rejected_above_count" | "nonpositive_rate"
  | "negative_receipt" | "receipt_above_gross" | "money_precision"
  | "unsafe_integer" | "unsafe_product" | "invalid_source";
export interface ValidationIssue {
  readonly code: ValidationCode;
  readonly field: keyof BatchValues | "grossPaise";
}
export interface Totals {
  readonly grossPaise: number;
  readonly remainingPaise: number;
}
export type CalculationResult =
  | { readonly status: "VALID"; readonly values: BatchValues; readonly totals: Totals }
  | { readonly status: "INVALID"; readonly issues: readonly ValidationIssue[] };
/** Explanation always uses the canonical saved batch, never an unconfirmed draft.
 * Rejections are informational and never reduce gross or remaining money.
 */
export type ExplanationRow =
  | { readonly kind: "gross"; readonly pieces: number; readonly ratePaise: number; readonly grossPaise: number }
  | { readonly kind: "received"; readonly receivedPaise: number }
  | { readonly kind: "remaining"; readonly remainingPaise: number }
  | { readonly kind: "rejected"; readonly rejectedCount: number };

/** Demo-only, visibly labelled simulations. Lookup always reads real storage.
 * fail_before_write proves nothing committed → KNOWN_FAILED.
 * ack_lost_after_write commits once but suppresses acknowledgement → UNVERIFIED.
 */
export type SaveSimulation = "none" | "fail_before_write" | "ack_lost_after_write";
export interface ApplyOptions {
  readonly simulate?: SaveSimulation;
}
export type ApplyResult =
  | { readonly status: "VERIFIED"; readonly batch: Batch }
  | { readonly status: "KNOWN_FAILED"; readonly reason: string }
  | { readonly status: "UNVERIFIED"; readonly reason: string }
  | { readonly status: "CONFLICT"; readonly reason: string }
  | { readonly status: "INVALID"; readonly issues: readonly ValidationIssue[] };
/** FOUND proves the frozen operation's history/effect, not merely an ID string.
 * ABSENT requires a conclusive valid read. Failed/corrupt reads are UNREADABLE.
 * A stale base or same ID with different operation data is CONFLICT.
 */
export type LookupResult =
  | { readonly status: "FOUND"; readonly batch: Batch; readonly entry: HistoryEntry }
  | { readonly status: "ABSENT" }
  | { readonly status: "UNREADABLE"; readonly reason: string }
  | { readonly status: "CONFLICT"; readonly reason: string };
export interface UnreadableRecord {
  readonly key: string;
  readonly batchId: BatchId | null;
  readonly reason: string;
}
export type ReadBatchResult =
  | { readonly status: "FOUND"; readonly batch: Batch }
  | { readonly status: "ABSENT" }
  | { readonly status: "UNREADABLE"; readonly record: UnreadableRecord };
export type ListBatchesResult =
  | { readonly status: "READABLE"; readonly batches: readonly Batch[]; readonly unreadable: readonly UnreadableRecord[] }
  | { readonly status: "UNREADABLE"; readonly reason: string };
export interface ExternalStorageChange {
  readonly key: string | null;
  readonly batchId: BatchId | null;
}
export type Unsubscribe = () => void;

/** A never silently picks a batch: selected explicitly, or a spoken reference
 * resolving to exactly one saved batch. No reference/selection means ask, even with one record.
 * B returns the spoken reference; A resolves it against canonical storage.
 */
export type BatchTarget =
  | { readonly kind: "selected"; readonly batchId: BatchId }
  | { readonly kind: "spoken"; readonly reference: string };
export type ClarificationField = keyof Omit<BatchValues, "source"> | "batch" | "correction_field";
export type WorkflowState = "IDLE" | "LISTENING" | "DRAFT" | "READBACK" | "AWAITING_CONFIRM"
  | "SAVING" | "SAVED" | "SAVE_FAILED" | "UNVERIFIED";
export interface ParseContext {
  readonly state: WorkflowState;
  readonly draft: DraftFields;
  readonly requestedField: ClarificationField | null;
  readonly selectedBatchId: BatchId | null;
}
/** Pure parsing only: no clock, speech, storage, consent, totals or automatic batch choice. */
export type ParseResult =
  | { readonly kind: "draft"; readonly intent: "create" | "correct"; readonly fields: DraftFields; readonly target: BatchTarget | null }
  | { readonly kind: "add_payment"; readonly deltaPaise: number; readonly target: BatchTarget | null }
  | { readonly kind: "set_rejected"; readonly rejectedCount: number; readonly target: BatchTarget | null }
  | { readonly kind: "clarify"; readonly field: ClarificationField; readonly reason: "missing" | "ambiguous" | "invalid"; readonly fields: DraftFields }
  | { readonly kind: "unsupported_rate_basis"; readonly basis: "dozen" | "per_100" | "unknown"; readonly fields: DraftFields }
  | { readonly kind: "incoming_or_handed_over"; readonly fields: DraftFields }
  | { readonly kind: "incoming_not_supported" }
  | { readonly kind: "query" | "explain"; readonly target: BatchTarget | null }
  /** "कुल कितना बाकी है?": what is owed across every saved batch. Never selects a batch (#66). */
  | { readonly kind: "query_total" }
  | { readonly kind: "confirm" | "cancel" | "replay" | "not_understood" };

export type ReplyId = "intro" | "replay_offer" | "readback" | "clarify_field"
  | "unsupported_rate_basis" | "incoming_or_handed_over" | "incoming_not_supported"
  | "not_understood" | "saved" | "save_failed" | "unverified" | "conflict"
  | "query_balance" | "explain_gross" | "explain_received" | "explain_remaining"
  | "rejected_count" | "cancelled" | "unreadable_record" | "voice_unavailable" | "tts_unavailable"
  | "total_owed";
/** Formatting is pure text; A decides when to speak and mirrors it in captions. */
export type ReplyValues = Readonly<Record<string, string | number>>;
export interface Reply {
  readonly replyId: ReplyId;
  readonly values: ReplyValues;
}

export interface WorkflowDraft {
  readonly kind: MutationKind;
  readonly target: BatchTarget | null;
  readonly baseRevision: number | null;
  readonly values: DraftValues;
  readonly paymentDeltaPaise: number | null;
}
export interface WorkflowModel {
  readonly state: WorkflowState;
  readonly selectedBatchId: BatchId | null;
  readonly draft: WorkflowDraft | null;
  readonly draftRevision: number;
  readonly confirmationRevision: number | null;
  readonly pendingOperation: FrozenChange | null;
  readonly lastReply: Reply | null;
}
export interface FinalTranscript {
  readonly sessionId: string;
  readonly segmentId: number;
  readonly text: string;
}
export type WorkflowEvent =
  | { readonly type: "listen"; readonly purpose: "create" | "amend" | "query" | "clarify" | "confirm" }
  | { readonly type: "final_transcript"; readonly transcript: FinalTranscript }
  | { readonly type: "parsed"; readonly result: ParseResult }
  | { readonly type: "select_batch"; readonly batchId: BatchId }
  | { readonly type: "typed_fields"; readonly fields: DraftFields }
  | { readonly type: "readback_completed"; readonly draftRevision: number; readonly reducedFunction: boolean }
  | { readonly type: "apply_result"; readonly opId: OperationId; readonly result: ApplyResult }
  | { readonly type: "lookup_result"; readonly opId: OperationId; readonly result: LookupResult }
  | { readonly type: "storage_changed"; readonly change: ExternalStorageChange }
  | { readonly type: "speech_error"; readonly message: string };
export type WorkflowEffect =
  | { readonly type: "parse"; readonly text: string; readonly context: ParseContext }
  | { readonly type: "reply"; readonly reply: Reply; readonly draftRevision: number }
  | { readonly type: "apply" | "lookup"; readonly change: FrozenChange }
  | { readonly type: "stop_mic" | "reload_records" };
export interface WorkflowTransition {
  readonly model: WorkflowModel;
  readonly effects: readonly WorkflowEffect[];
}
/** A gates fresh consent on completed current-revision readback, deduplicates final
 * segments per session, stops mic during output, and suspends edits on storage change.
 * SAVING/UNVERIFIED cancellation resolves pendingOperation before claiming an outcome.
 */

export interface SpeechVoice {
  readonly voiceURI: string;
  readonly name: string;
  readonly lang: string;
  readonly localService: boolean;
}
export interface SpeechCapabilities {
  readonly recognition: boolean;
  readonly synthesis: boolean;
  readonly hindiVoices: readonly SpeechVoice[];
}
export type SpeechEvent =
  | { readonly type: "interim"; readonly sessionId: string; readonly text: string }
  | { readonly type: "final"; readonly transcript: FinalTranscript }
  | { readonly type: "ended"; readonly sessionId: string }
  | { readonly type: "error"; readonly message: string }
  | { readonly type: "capabilities"; readonly capabilities: SpeechCapabilities };
export interface SpeechAdapterOptions {
  readonly lang: "hi-IN";
  readonly onEvent: (event: SpeechEvent) => void;
}
export interface SpeechAdapter {
  readonly capabilities: () => SpeechCapabilities;
  readonly start: (sessionId: string) => void;
  readonly stop: () => void;
  readonly speak: (text: string, voiceURI: string) => Promise<void>;
  readonly cancelSpeech: () => void;
  readonly dispose: () => void;
}

/** Contract fixture only; no lane implementation is provided by this example. */
export const WORKED_EXAMPLE = {
  draft: { pieces: 20, rejectedCount: 0, ratePaise: 600, receivedPaise: 4000, source: "voice" },
  totals: { grossPaise: 12000, remainingPaise: 8000 },
} as const satisfies { readonly draft: BatchValues; readonly totals: Totals };
