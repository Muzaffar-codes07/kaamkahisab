// Lane A workflow controller (TRD §3, §5). Pure transitions: every side effect is returned
// as a WorkflowEffect, and every outside read goes through the injected deps.
import type {
  Batch, BatchId, BatchValues, CalculationResult, ClarificationField, DraftFields, DraftValues,
  ExplanationRow, FrozenChange, IsoTimestamp, ListBatchesResult, ParseContext, ParseResult,
  ReadBatchResult, Reply, ReplyId, ReplyValues, WorkflowDraft, WorkflowEffect, WorkflowEvent,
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

export type ListenPurpose = Extract<WorkflowEvent, { type: "listen" }>["purpose"];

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
}

export interface ControllerTransition extends WorkflowTransition {
  readonly model: ControllerModel;
}

const CREATE_REQUIRED = ["pieces", "ratePaise", "receivedPaise"] as const;

export function createWorkflow(): ControllerModel {
  return {
    state: "IDLE", selectedBatchId: null, draft: null, draftRevision: 0,
    confirmationRevision: null, pendingOperation: null, lastReply: null,
    listenPurpose: null, requestedField: null, heardSession: null, heardSegmentIds: [], pastSessions: [],
    cancelRequested: false, suspended: false,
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
  };
}

export function transition(
  model: WorkflowModel, event: WorkflowEvent, deps: WorkflowDeps = defaultDeps,
): ControllerTransition {
  const m = asControllerModel(model);
  switch (event.type) {
    case "listen": return onListen(m, event.purpose);
    case "final_transcript": return onFinalTranscript(m, event.transcript);
    case "parsed": return onParsed(m, event.result, deps);
    case "typed_fields": return onDraftFields(m, event.fields, "typed", true, deps);
    case "select_batch": return stay({ ...m, selectedBatchId: event.batchId });
    case "readback_completed": return onReadbackCompleted(m, event.draftRevision, event.reducedFunction);
    case "apply_result": return onApplyResult(m, event, deps);
    case "lookup_result":
    case "storage_changed":
    case "speech_error":
      return stay(m); // S4: failures and storage changes.
  }
}

// ── Listening and transcripts ────────────────────────────────────────────────

function onListen(m: ControllerModel, purpose: ListenPurpose): ControllerTransition {
  // The mic stays off while the app is reading back (TRD §3 READBACK).
  if (m.state === "READBACK") return { model: m, effects: [{ type: "stop_mic" }] };
  const state: WorkflowState = m.state === "IDLE" || m.state === "SAVED" ? "LISTENING" : m.state;
  return stay({ ...m, state, listenPurpose: purpose });
}

function onFinalTranscript(m: ControllerModel, t: { sessionId: string; segmentId: number; text: string }): ControllerTransition {
  // Each final segment is handled once per recognition session; a late one from an
  // earlier session is stale. No cap: evicting a key would let a segment through twice.
  if (m.pastSessions.includes(t.sessionId)) return stay(m);
  if (t.sessionId === m.heardSession && m.heardSegmentIds.includes(t.segmentId)) return stay(m);
  const heard: ControllerModel = t.sessionId === m.heardSession
    ? { ...m, heardSegmentIds: [...m.heardSegmentIds, t.segmentId] }
    : {
        ...m, heardSession: t.sessionId, heardSegmentIds: [t.segmentId],
        pastSessions: m.heardSession === null ? m.pastSessions : [...m.pastSessions, m.heardSession],
      };
  // Heard while the read-back is playing: consumed (never parsed later) and the mic stays off.
  if (m.state === "READBACK") return { model: heard, effects: [{ type: "stop_mic" }] };
  const next = heard;
  const context: ParseContext = {
    state: next.state, draft: draftFields(next.draft), requestedField: next.requestedField,
    selectedBatchId: next.selectedBatchId,
  };
  return { model: next, effects: [{ type: "parse", text: t.text, context }] };
}

// ── Parsed intents ───────────────────────────────────────────────────────────

function onParsed(m: ControllerModel, r: ParseResult, deps: WorkflowDeps): ControllerTransition {
  switch (r.kind) {
    case "draft":
      if (r.intent === "create" && r.target === null) return onDraftFields(m, r.fields, "voice", answering(m), deps);
      if (r.intent === "correct" && r.target === null && isOpenCreateDraft(m)) {
        return onDraftFields(m, r.fields, "voice", true, deps);
      }
      return stay(m); // S3: amending a saved batch.
    case "clarify": {
      if (inFlight(m)) return stay(m);
      const draft = mergeCreateDraft(m, r.fields, "voice", answering(m));
      return ask(bump(m, draft), r.field, r.reason);
    }
    case "unsupported_rate_basis": {
      if (inFlight(m)) return stay(m);
      const { ratePaise: _drop, ...rest } = r.fields;
      const draft = mergeCreateDraft(m, rest, "voice", answering(m));
      const next = { ...bump(m, draft), state: "DRAFT" as const, requestedField: "ratePaise" as const };
      return say(next, reply("unsupported_rate_basis", { basis: r.basis }));
    }
    case "incoming_or_handed_over": {
      if (inFlight(m)) return stay(m);
      const draft = mergeCreateDraft(m, r.fields, "voice", answering(m));
      // The open question is about the pieces (handed over or came in), so the answer merges.
      const next = { ...bump(m, draft), state: "DRAFT" as const, requestedField: "pieces" as const };
      return say(next, reply("incoming_or_handed_over", {}));
    }
    case "incoming_not_supported": {
      if (inFlight(m)) return stay(m);
      return say(clearDraft(m, "IDLE"), reply("incoming_not_supported", {}));
    }
    case "confirm": return onConfirm(m, deps);
    case "replay": return onReplay(m, deps);
    case "not_understood": return say(m, reply("not_understood", {}));
    case "cancel":
    case "add_payment":
    case "set_rejected":
    case "query":
    case "explain":
      return stay(m); // S3.
  }
}

/** A create draft gets new or corrected fields, then goes back through DRAFT checks. */
function onDraftFields(
  m: ControllerModel, fields: DraftFields, source: "voice" | "typed", keep: boolean, deps: WorkflowDeps,
): ControllerTransition {
  if (inFlight(m)) return stay(m);
  const draft = mergeCreateDraft(m, fields, source, keep);
  return checkDraft(bump(m, draft), deps);
}

/** DRAFT guard: only a complete, valid draft reaches READBACK. */
function checkDraft(m: ControllerModel, deps: WorkflowDeps): ControllerTransition {
  const draft = m.draft;
  if (!draft) return stay(m);
  const missing = CREATE_REQUIRED.find((f) => draft.values[f] === undefined);
  if (missing) return ask(m, missing, "missing");
  const result = deps.calculate(withDefaults(draft.values));
  if (result.status === "INVALID") {
    const issue = result.issues[0];
    return ask(m, issue ? clarificationFor(issue.field) : "pieces", "invalid");
  }
  return readback(m, result);
}

function readback(m: ControllerModel, result: Extract<CalculationResult, { status: "VALID" }>): ControllerTransition {
  const next: ControllerModel = {
    ...m, state: "READBACK", confirmationRevision: null, requestedField: null, listenPurpose: null,
  };
  return say(next, reply("readback", readbackValues(result, m.draft?.paymentDeltaPaise ?? null)));
}

function onReadbackCompleted(m: ControllerModel, revision: number, reducedFunction: boolean): ControllerTransition {
  // Only completion of the CURRENT revision's read-back opens consent.
  if (m.state !== "READBACK" || revision !== m.draftRevision) return stay(m);
  const next: ControllerModel = { ...m, state: "AWAITING_CONFIRM", confirmationRevision: m.draftRevision };
  // No TTS: disclose reduced function on the caption; consent still needs an explicit "haan".
  return reducedFunction ? say(next, reply("tts_unavailable", {})) : stay(next);
}

function onConfirm(m: ControllerModel, deps: WorkflowDeps): ControllerTransition {
  // A stale, early or repeated "haan" never saves.
  if (m.state !== "AWAITING_CONFIRM" || m.confirmationRevision !== m.draftRevision || !m.draft) return stay(m);
  const values = withDefaults(m.draft.values);
  const check = deps.calculate(values);
  if (check.status !== "VALID") return checkDraft({ ...m, state: "DRAFT", confirmationRevision: null }, deps);
  const change = freeze(m.draft, check.values, deps);
  if (!change) return stay(m); // S3: amend changes.
  const next: ControllerModel = { ...m, state: "SAVING", pendingOperation: change, listenPurpose: null };
  return { model: next, effects: [{ type: "apply", change }] };
}

function onReplay(m: ControllerModel, deps: WorkflowDeps): ControllerTransition {
  if ((m.state === "AWAITING_CONFIRM" || m.state === "READBACK") && m.draft) {
    const result = deps.calculate(withDefaults(m.draft.values));
    // Same values, fresh revision: a completion event from the earlier read-back is now stale.
    if (result.status === "VALID") return readback(bump(m, m.draft), result);
  }
  if (m.lastReply) return say(m, m.lastReply);
  return stay(m);
}

// ── Save results ─────────────────────────────────────────────────────────────

function onApplyResult(
  m: ControllerModel, e: Extract<WorkflowEvent, { type: "apply_result" }>, deps: WorkflowDeps,
): ControllerTransition {
  if (m.state !== "SAVING" || m.pendingOperation?.opId !== e.opId) return stay(m);
  if (e.result.status !== "VERIFIED") return stay(m); // S4: failure outcomes.
  return saved(m, e.result.batch, deps);
}

function saved(m: ControllerModel, batch: Batch, deps: WorkflowDeps): ControllerTransition {
  const totals = deps.calculate(batch);
  const values: Record<string, string | number> = {
    batchId: batch.id, pieces: batch.pieces, ratePaise: batch.ratePaise, receivedPaise: batch.receivedPaise,
    rejectedCount: batch.rejectedCount,
  };
  if (totals.status === "VALID") {
    values.grossPaise = totals.totals.grossPaise;
    values.remainingPaise = totals.totals.remainingPaise;
  }
  return say({ ...clearDraft(m, "SAVED"), cancelRequested: false }, reply("saved", values));
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** A new create replaces an uncommitted draft unless it answers the pending question. */
function answering(m: ControllerModel): boolean {
  return m.requestedField !== null && m.state === "DRAFT";
}

/** States where the frozen operation is unresolved, so the draft must not change. */
function inFlight(m: ControllerModel): boolean {
  return m.state === "SAVING" || m.state === "UNVERIFIED";
}

function isOpenCreateDraft(m: ControllerModel): boolean {
  return m.draft?.kind === "create" && !inFlight(m) && m.state !== "SAVED";
}

function mergeCreateDraft(
  m: ControllerModel, fields: DraftFields, source: "voice" | "typed", keepExisting: boolean,
): WorkflowDraft {
  const base = keepExisting && m.draft?.kind === "create" ? m.draft.values : {};
  // Any typed field marks the batch as typed (TRD §5: mark typed fallback).
  const priorSource = base.source === "typed" ? "typed" : source;
  return {
    kind: "create", target: null, baseRevision: null, paymentDeltaPaise: null,
    values: { ...base, ...definedOnly(fields), source: priorSource },
  };
}

/** Every change to the draft is a new revision and clears any earlier confirmation. */
function bump(m: ControllerModel, draft: WorkflowDraft): ControllerModel {
  return { ...m, draft, draftRevision: m.draftRevision + 1, confirmationRevision: null };
}

function clearDraft(m: ControllerModel, state: WorkflowState): ControllerModel {
  return {
    ...m, state, draft: null, pendingOperation: null, confirmationRevision: null,
    requestedField: null, listenPurpose: null,
  };
}

function ask(m: ControllerModel, field: ClarificationField, reason: "missing" | "ambiguous" | "invalid"): ControllerTransition {
  const next: ControllerModel = { ...m, state: "DRAFT", requestedField: field, confirmationRevision: null };
  return say(next, reply("clarify_field", { field, reason }));
}

/** Rejected pieces default to 0 on a new batch: nothing reported means none recorded. */
function withDefaults(values: DraftValues): DraftValues {
  return { rejectedCount: 0, source: "voice", ...values };
}

function freeze(draft: WorkflowDraft, values: BatchValues, deps: WorkflowDeps): FrozenChange | null {
  if (draft.kind !== "create") return null;
  return {
    opId: deps.newId(), batchId: nextBatchId(deps), kind: "create", expectedRevision: null,
    payload: { ...values, createdAt: deps.now() },
  };
}

/** Batch IDs are small numbers so they can be spoken ("batch teen"). */
function nextBatchId(deps: WorkflowDeps): BatchId {
  const list = deps.listBatches();
  if (list.status !== "READABLE") return deps.newId();
  const ids = [...list.batches.map((b) => b.id), ...list.unreadable.map((u) => u.batchId ?? "")];
  const max = ids.reduce((acc, id) => (/^\d+$/.test(id) ? Math.max(acc, Number(id)) : acc), 0);
  return String(max + 1);
}

function clarificationFor(field: string): ClarificationField {
  if (field === "grossPaise" || field === "receivedPaise") return "receivedPaise";
  if (field === "pieces" || field === "ratePaise" || field === "rejectedCount") return field;
  return "pieces";
}

function readbackValues(result: Extract<CalculationResult, { status: "VALID" }>, deltaPaise: number | null): ReplyValues {
  const v = result.values;
  const values: Record<string, number> = {
    pieces: v.pieces, ratePaise: v.ratePaise, receivedPaise: v.receivedPaise, rejectedCount: v.rejectedCount,
    grossPaise: result.totals.grossPaise, remainingPaise: result.totals.remainingPaise,
  };
  if (deltaPaise !== null) values.deltaPaise = deltaPaise;
  return values;
}

function draftFields(draft: WorkflowDraft | null): DraftFields {
  if (!draft) return {};
  const { source: _source, ...fields } = draft.values;
  return fields;
}

function definedOnly(fields: DraftFields): DraftFields {
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as DraftFields;
}

function reply(replyId: ReplyId, values: ReplyValues): Reply {
  return { replyId, values };
}

function stay(m: ControllerModel): ControllerTransition {
  return { model: m, effects: [] };
}

/** Every spoken reply stops the mic first, and is mirrored as the caption by the app. */
function say(m: ControllerModel, r: Reply): ControllerTransition {
  const effects: WorkflowEffect[] = [{ type: "stop_mic" }, { type: "reply", reply: r, draftRevision: m.draftRevision }];
  return { model: { ...m, lastReply: r }, effects };
}
