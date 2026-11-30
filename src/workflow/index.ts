// Lane A workflow controller (TRD §3, §5). Pure transitions: every side effect is returned
// as a WorkflowEffect, and every outside read goes through the injected deps.
import type {
  Batch, BatchId, BatchTarget, BatchValues, CalculationResult, ClarificationField, DraftFields, DraftValues,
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

/** An intent that needs a saved batch; kept while the app asks which batch. */
export type TargetIntent = Extract<ParseResult, { kind: "draft" | "add_payment" | "set_rejected" | "query" | "explain" }>;

const FIGURES = ["batchId", "pieces", "ratePaise", "receivedPaise", "rejectedCount", "grossPaise", "remainingPaise"] as const;
/** The value keys each reply may carry, for lane B's formatReply. Money is integer paise.
 * readback: no `kind`/`batchId` means a new batch; amends add `kind` (correct_rate |
 * add_payment | set_rejected) and `batchId`, and add_payment adds `deltaPaise`.
 * clarify_field: `field` is a ClarificationField, `reason` missing | ambiguous | invalid.
 * unreadable_record: `status` is missing | unreadable; `batchId` may be "" when unknown.
 * Spoken batch references are matched to saved IDs as ASCII digits ("batch teen" → "3").
 */
export const REPLY_VALUE_KEYS: Readonly<Record<ReplyId, readonly string[]>> = {
  intro: [], replay_offer: [],
  readback: [...FIGURES, "kind", "deltaPaise"],
  clarify_field: ["field", "reason"],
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

export interface ControllerTransition extends WorkflowTransition {
  readonly model: ControllerModel;
}

const CREATE_REQUIRED = ["pieces", "ratePaise", "receivedPaise"] as const;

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

export function transition(
  model: WorkflowModel, event: WorkflowEvent, deps: WorkflowDeps = defaultDeps,
): ControllerTransition {
  const m = asControllerModel(model);
  // Freeze every editing path while an operation is unresolved. Parsed events are
  // internal results, not fresh consent while a write/lookup is outstanding.
  if (inFlight(m) && !["apply_result", "lookup_result", "storage_changed", "final_transcript"].includes(event.type)) {
    if (event.type === "parsed" && event.result.kind === "cancel") return onCancel(m);
    return m.state === "UNVERIFIED" ? requestLookup(m) : { model: m, effects: [{ type: "stop_mic" }] };
  }
  if (m.suspended && !inFlight(m)) {
    if (event.type === "listen") return reloadDraft(m, deps);
    if (event.type === "select_batch") {
      const target = m.draft?.target;
      if (target?.kind === "selected" && target.batchId === event.batchId) return reloadDraft(m, deps);
      // An explicit different selection abandons the old uncommitted amendment.
      return onSelectBatch({ ...m, suspended: false }, event.batchId, deps);
    }
    if (event.type !== "storage_changed" && !(event.type === "parsed" && event.result.kind === "cancel")) {
      return { model: m, effects: [{ type: "stop_mic" }] };
    }
  }
  switch (event.type) {
    case "listen":
      return m.state === "SAVE_FAILED" && m.draft ? reloadDraft(m, deps) : onListen(m, event.purpose);
    case "final_transcript": return onFinalTranscript(m, event.transcript);
    case "parsed": return onParsed(m, event.result, deps);
    case "typed_fields":
      return isOpenAmendDraft(m) ? amendCorrection(m, event.fields, "typed", deps) : onDraftFields(m, event.fields, "typed", true, deps);
    case "select_batch": return onSelectBatch(m, event.batchId, deps);
    case "readback_completed": return onReadbackCompleted(m, event.draftRevision, event.reducedFunction);
    case "apply_result": return onApplyResult(m, event, deps);
    case "lookup_result": return onLookupResult(m, event, deps);
    case "storage_changed": return onStorageChanged(m, deps);
    case "speech_error": {
      const next = { ...m, state: m.draft ? "DRAFT" as const : "IDLE" as const, confirmationRevision: null };
      return say(next, reply("voice_unavailable", {}));
    }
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
  if (m.state === "UNVERIFIED") return requestLookup(heard);
  if (m.state === "READBACK" || m.state === "SAVING" || m.suspended) return { model: heard, effects: [{ type: "stop_mic" }] };
  const next = heard;
  const context: ParseContext = {
    state: next.state, draft: draftFields(next.draft), requestedField: next.requestedField,
    selectedBatchId: next.selectedBatchId,
  };
  return { model: next, effects: [{ type: "parse", text: t.text, context }] };
}

// ── Parsed intents ───────────────────────────────────────────────────────────

function onParsed(m: ControllerModel, r: ParseResult, deps: WorkflowDeps): ControllerTransition {
  if (m.requestedField === "batch" && m.awaitingBatch !== null && r.kind === "query" && r.target?.kind === "spoken") {
    // The parser uses query+spoken-target as a contract-safe carrier for a batch answer. Resume the
    // original intent (query, explanation or amendment) instead of converting it into a new query.
    const pending: TargetIntent = { ...m.awaitingBatch, target: r.target };
    return onTargetIntent({ ...m, requestedField: null, awaitingBatch: null }, pending, deps);
  }
  switch (r.kind) {
    case "draft":
      // With an amend open, a target-less answer or correction changes that same amendment.
      if (r.target === null && isOpenAmendDraft(m) && (r.intent === "correct" || answering(m))) {
        return amendCorrection(m, r.fields, "voice", deps);
      }
      if (r.intent === "create" && r.target === null) return onDraftFields(m, r.fields, "voice", answering(m), deps);
      if (r.intent === "correct" && r.target === null && isOpenCreateDraft(m)) {
        return onDraftFields(m, r.fields, "voice", true, deps);
      }
      return onTargetIntent(m, r, deps);
    case "clarify": {
      if (inFlight(m)) return stay(m);
      // The amendment keeps its kind, base revision and batch while the question is asked.
      if (isOpenAmendDraft(m)) return ask(m, r.field, r.reason);
      const draft = keepOpenCreate(m, r.fields, r.reason === "missing" ? null : r.field);
      return ask(bump(m, draft), r.field, r.reason);
    }
    case "unsupported_rate_basis": {
      if (inFlight(m)) return stay(m);
      if (isOpenAmendDraft(m)) return sayAll({ ...m, state: "DRAFT", confirmationRevision: null, requestedField: "ratePaise" },
        [reply("unsupported_rate_basis", { basis: r.basis })]);
      const { ratePaise: _drop, ...rest } = r.fields;
      const draft = keepOpenCreate(m, rest, "ratePaise");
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
    // A press that was not understood ends the listening turn: back to IDLE, any draft kept.
    case "not_understood": return say(m.state === "LISTENING" ? { ...m, state: "IDLE" } : m, reply("not_understood", {}));
    case "cancel": return onCancel(m);
    case "add_payment":
    case "set_rejected":
    case "query":
    case "explain":
      return onTargetIntent(m, r, deps);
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
  if (draft.kind === "add_payment" && (draft.paymentDeltaPaise === null || !Number.isSafeInteger(draft.paymentDeltaPaise) || draft.paymentDeltaPaise <= 0)) {
    return ask(m, "receivedPaise", "invalid");
  }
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
  return say(next, reply("readback", readbackValues(result, m.draft)));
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
  if (!change) return stay(m);
  Object.freeze(change.payload); Object.freeze(change);
  const next: ControllerModel = {
    ...m, state: "SAVING", pendingOperation: change, listenPurpose: null,
    applyInFlight: true, lookupInFlight: false, cancelRequested: false,
  };
  return { model: next, effects: [{ type: "apply", change }] };
}

function onReplay(m: ControllerModel, deps: WorkflowDeps): ControllerTransition {
  // A voice error revokes consent without changing values. Replay is an explicit
  // recovery action: validate and read them again under a new completion revision.
  if (m.state === "DRAFT" && m.requestedField === null && m.draft) {
    return checkDraft(bump(m, m.draft), deps);
  }
  if ((m.state === "AWAITING_CONFIRM" || m.state === "READBACK") && m.draft) {
    const result = deps.calculate(withDefaults(m.draft.values));
    // Same values, fresh revision: a completion event from the earlier read-back is now stale.
    if (result.status === "VALID") return readback(bump(m, m.draft), result);
  }
  if (m.lastReply) return say(m, m.lastReply);
  return stay(m);
}

// ── Saved batches: targets, amends, queries, cancel ─────────────────────────

function onSelectBatch(m: ControllerModel, batchId: BatchId, deps: WorkflowDeps): ControllerTransition {
  if (inFlight(m)) return stay({ ...m, selectedBatchId: batchId });
  const draftTarget = m.draft?.target?.kind === "selected" ? m.draft.target.batchId : null;
  if (isOpenAmendDraft(m) && draftTarget !== batchId) {
    // Choosing another batch abandons the amendment of this one: no earlier "haan" may apply it.
    return say({ ...clearDraft(m, "IDLE"), selectedBatchId: batchId, awaitingBatch: null }, reply("cancelled", {}));
  }
  const selected: ControllerModel = { ...m, selectedBatchId: batchId };
  const pending = m.awaitingBatch;
  if (!pending) return stay(selected);
  // Her explicit selection answers "which batch?": the waiting intent resumes on it.
  const target: BatchTarget = { kind: "selected", batchId };
  return onTargetIntent({ ...selected, awaitingBatch: null, requestedField: null }, { ...pending, target }, deps);
}

/** Amends, queries and explanations. Each needs exactly one saved batch, never a guess. */
function onTargetIntent(m: ControllerModel, r: TargetIntent, deps: WorkflowDeps): ControllerTransition {
  if (inFlight(m)) return stay(m); // S4: the pending save is settled first.
  const isQuery = r.kind === "query" || r.kind === "explain";
  // A follow-up amend with no reference stays on the batch of the open amend draft.
  const openTarget = !isQuery && isOpenAmendDraft(m) ? m.draft?.target ?? null : null;
  const resolved = resolveBatch(m, r.target ?? openTarget, r, deps);
  if (!resolved.ok) return resolved.transition;
  const base: ControllerModel = { ...m, awaitingBatch: null };
  if (isQuery) return answerQuery(base, r, resolved.batch, deps);
  return startAmend(base, r, resolved.batch, deps);
}

type Resolved = { readonly ok: true; readonly batch: Batch } | { readonly ok: false; readonly transition: ControllerTransition };

/** Shared ordering for the visible batch list and spoken ordinals. */
export function batchDisplayOrder(a: Batch, b: Batch): number {
  return b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
}

function resolveBatch(m: ControllerModel, target: BatchTarget | null, r: TargetIntent, deps: WorkflowDeps): Resolved {
  let id: BatchId | null;
  if (target?.kind === "selected") id = target.batchId;
  else if (target?.kind === "spoken") {
    const ref = target.reference.trim().toLowerCase();
    const ordinal = /^@ordinal:(\d+)$/.exec(ref);
    const list = readList(deps);
    if (list.status !== "READABLE") return { ok: false, transition: unreadable(m, ordinal ? "" : ref, "unreadable", r) };
    if (ordinal) {
      const index = Number(ordinal[1]) - 1;
      const batch = Number.isSafeInteger(index) && index >= 0 ? [...list.batches].sort(batchDisplayOrder)[index] : undefined;
      if (!batch) return { ok: false, transition: askBatch(m, r, "invalid") };
      id = batch.id;
    } else {
      const hits = list.batches.filter((b) => b.id.toLowerCase() === ref);
      const bad = list.unreadable.filter((u) => u.batchId?.toLowerCase() === ref);
      // Unreadable records count as matches too: a reference is resolved only if it fits exactly one record.
      if (hits.length === 0 && bad.length === 1) return { ok: false, transition: unreadable(m, ref, "unreadable", r) };
      if (hits.length + bad.length !== 1) {
        return { ok: false, transition: askBatch(m, r, hits.length + bad.length === 0 ? "invalid" : "ambiguous") };
      }
      id = hits[0]!.id;
    }
  } else id = m.selectedBatchId;
  // No reference and no selection: ask, even when only one batch exists.
  if (id === null) return { ok: false, transition: askBatch(m, r, "missing") };
  const read = readRecord(deps, id);
  if (read.status !== "FOUND") {
    return { ok: false, transition: unreadable(m, id, read.status === "ABSENT" ? "missing" : "unreadable", r) };
  }
  return { ok: true, batch: read.batch };
}

/** Ask which batch, keeping the intent so a selection can resume it. */
function askBatch(m: ControllerModel, r: TargetIntent, reason: "missing" | "ambiguous" | "invalid"): ControllerTransition {
  return sayAll(waitForBatch(m, r), [reply("clarify_field", { field: "batch", reason })]);
}

/** Missing or unreadable record: say so, claim no figures, and ask for a valid batch. */
function unreadable(m: ControllerModel, batchId: BatchId, status: "missing" | "unreadable", r: TargetIntent): ControllerTransition {
  const next = waitForBatch({ ...m, selectedBatchId: m.selectedBatchId === batchId ? null : m.selectedBatchId }, r);
  return sayAll(next, [
    reply("unreadable_record", { batchId, status }),
    reply("clarify_field", { field: "batch", reason: "invalid" }),
  ]);
}

function waitForBatch(m: ControllerModel, r: TargetIntent): ControllerModel {
  const isQuery = r.kind === "query" || r.kind === "explain";
  // A new amend supersedes an uncommitted draft; a question keeps it but voids its consent.
  if (!isQuery || !m.draft) return { ...clearDraft(m, "IDLE"), requestedField: "batch", awaitingBatch: r };
  return { ...m, state: "DRAFT", confirmationRevision: null, requestedField: "batch", awaitingBatch: r };
}

function startAmend(m: ControllerModel, r: TargetIntent, batch: Batch, deps: WorkflowDeps): ControllerTransition {
  const saved = valuesOf(batch);
  const target: BatchTarget = { kind: "selected", batchId: batch.id };
  const draft = (kind: WorkflowDraft["kind"], values: BatchValues, delta: number | null = null): WorkflowDraft =>
    ({ kind, target, baseRevision: batch.revision, values, paymentDeltaPaise: delta });
  const fresh = clearDraft(m, "DRAFT");
  switch (r.kind) {
    case "add_payment":
      if (!Number.isSafeInteger(r.deltaPaise) || r.deltaPaise <= 0) {
        return ask(bump(fresh, draft("add_payment", saved)), "receivedPaise", "invalid");
      }
      return checkDraft(bump(fresh, draft("add_payment", {
        ...saved, receivedPaise: saved.receivedPaise + r.deltaPaise, source: "voice",
      }, r.deltaPaise)), deps);
    case "set_rejected":
      return checkDraft(bump(fresh, draft("set_rejected", { ...saved, rejectedCount: r.rejectedCount, source: "voice" })), deps);
    case "draft":
      // A saved batch's only field correction is its rate (TRD §2).
      if (r.fields.ratePaise === undefined) return ask(fresh, "correction_field", "ambiguous");
      return checkDraft(bump(fresh, draft("correct_rate", { ...saved, ratePaise: r.fields.ratePaise, source: "voice" })), deps);
    case "query":
    case "explain":
      return stay(m);
  }
}

/** "Nahi, aath rupaye": a correction to the open amend draft, re-checked and re-read. */
function amendCorrection(m: ControllerModel, fields: DraftFields, source: "voice" | "typed", deps: WorkflowDeps): ControllerTransition {
  const d = m.draft;
  if (!d || d.kind === "create") return stay(m);
  const kept = d.values.source === "typed" ? "typed" : source;
  if (d.kind === "add_payment") {
    // Asked "how much was paid?": the answer replaces this payment's amount, added once to the saved receipt.
    const delta = fields.receivedPaise;
    if (delta === undefined) return ask({ ...m, confirmationRevision: null }, "correction_field", "ambiguous");
    const savedReceived = (d.values.receivedPaise ?? 0) - (d.paymentDeltaPaise ?? 0);
    if (!Number.isSafeInteger(delta) || delta <= 0) {
      return ask(bump(m, { ...d, values: { ...d.values, receivedPaise: savedReceived }, paymentDeltaPaise: null }), "receivedPaise", "invalid");
    }
    return checkDraft(bump(m, { ...d, paymentDeltaPaise: delta, values: { ...d.values, receivedPaise: savedReceived + delta, source: kept } }), deps);
  }
  const field = d.kind === "correct_rate" ? "ratePaise" : "rejectedCount";
  const value = fields[field];
  if (value === undefined) return ask({ ...m, confirmationRevision: null }, "correction_field", "ambiguous");
  const values: DraftValues = { ...d.values, [field]: value, source: kept };
  return checkDraft(bump(m, { ...d, values }), deps);
}

function answerQuery(m: ControllerModel, r: TargetIntent, batch: Batch, deps: WorkflowDeps): ControllerTransition {
  const calc = deps.calculate(valuesOf(batch));
  // A stored record that fails validation is unreadable: no balance is claimed from it.
  if (calc.status !== "VALID") return unreadable(m, batch.id, "unreadable", r);
  const replies: Reply[] = r.kind === "explain"
    ? deps.explain(batch).map((row) => explainReply(batch.id, row))
    : [reply("query_balance", figures(batch, calc))];
  const openDraft = m.draft !== null && (m.state === "DRAFT" || m.state === "READBACK" || m.state === "AWAITING_CONFIRM");
  if (!openDraft) {
    const state: WorkflowState = m.state === "LISTENING" ? "IDLE" : m.state;
    return sayAll({ ...m, state, requestedField: null }, replies);
  }
  // The answer interrupts the pending draft: it is checked and read back afresh before consent.
  const answered = sayAll({ ...m, requestedField: null }, replies);
  const reread = checkDraft(bump(answered.model, m.draft!), deps);
  return { model: reread.model, effects: [...answered.effects, ...reread.effects.filter((e) => e.type !== "stop_mic")] };
}

function explainReply(batchId: BatchId, row: ExplanationRow): Reply {
  switch (row.kind) {
    case "gross": return reply("explain_gross", { batchId, pieces: row.pieces, ratePaise: row.ratePaise, grossPaise: row.grossPaise });
    case "received": return reply("explain_received", { batchId, receivedPaise: row.receivedPaise });
    case "remaining": return reply("explain_remaining", { batchId, remainingPaise: row.remainingPaise });
    case "rejected": return reply("rejected_count", { batchId, rejectedCount: row.rejectedCount });
  }
}

/** "Rehne do" discards only an uncommitted draft; nothing saved is undone or denied. */
function onCancel(m: ControllerModel): ControllerTransition {
  if (inFlight(m)) {
    const next = { ...m, cancelRequested: true, confirmationRevision: null };
    // Wait for the original apply result; an early ABSENT lookup could race it.
    return m.applyInFlight ? { model: next, effects: [{ type: "stop_mic" }] } : requestLookup(next);
  }
  if (m.draft === null && m.awaitingBatch === null) return stay(m);
  return say({ ...clearDraft(m, "IDLE"), awaitingBatch: null, suspended: false, storageRefreshPending: false }, reply("cancelled", {}));
}

// ── Save results ─────────────────────────────────────────────────────────────

function onApplyResult(
  m: ControllerModel, e: Extract<WorkflowEvent, { type: "apply_result" }>, deps: WorkflowDeps,
): ControllerTransition {
  if (!inFlight(m) || !m.applyInFlight || m.pendingOperation?.opId !== e.opId) return stay(m);
  const settled = { ...m, applyInFlight: false, lookupInFlight: false, confirmationRevision: null };
  switch (e.result.status) {
    case "VERIFIED":
      if (m.storageRefreshPending || !matchesApplied(m.pendingOperation, e.result.batch, deps)) {
        return requestLookup({ ...settled, state: "UNVERIFIED" });
      }
      return saved(settled, e.result.batch, deps);
    case "KNOWN_FAILED":
      if (m.cancelRequested) return say(clearDraft(settled, "IDLE"), reply("cancelled", {}));
      return say({ ...settled, state: "SAVE_FAILED", pendingOperation: null }, reply("save_failed", {}));
    case "UNVERIFIED": return requestLookup({ ...settled, state: "UNVERIFIED" });
    case "CONFLICT": return resolveConflict(settled, deps);
    case "INVALID": {
      if (m.cancelRequested) return say(clearDraft(settled, "IDLE"), reply("cancelled", {}));
      const next = { ...settled, pendingOperation: null, state: "DRAFT" as const, draftRevision: m.draftRevision + 1 };
      return ask(next, clarificationFor(e.result.issues[0]?.field ?? "pieces"), "invalid");
    }
  }
}

/** Exactly one lookup outstanding; unreadable results never create a retry loop. */
function requestLookup(m: ControllerModel): ControllerTransition {
  if (!m.pendingOperation || m.applyInFlight || m.lookupInFlight) return stay(m);
  return {
    model: { ...m, state: "UNVERIFIED", lookupInFlight: true, confirmationRevision: null },
    effects: [{ type: "lookup", change: m.pendingOperation }],
  };
}

function uncertain(m: ControllerModel): ControllerTransition {
  return say({ ...m, state: "UNVERIFIED", lookupInFlight: false }, reply("unverified", { batchId: m.pendingOperation?.batchId ?? "" }));
}

function onLookupResult(m: ControllerModel, e: Extract<WorkflowEvent, { type: "lookup_result" }>, deps: WorkflowDeps): ControllerTransition {
  const change = m.pendingOperation;
  if (m.state !== "UNVERIFIED" || !change || change.opId !== e.opId || !m.lookupInFlight || m.applyInFlight) return stay(m);
  const next = { ...m, lookupInFlight: false };
  switch (e.result.status) {
    case "FOUND":
      if (!sameChange(change, e.result.entry.change) || e.result.entry.opId !== change.opId || !matchesApplied(change, e.result.batch, deps)) return uncertain(next);
      return saved(next, e.result.batch, deps);
    case "UNREADABLE": return uncertain(next);
    case "CONFLICT": return resolveConflict(next, deps);
    case "ABSENT":
      // An external change invalidates prior consent; never silently rebase/recreate.
      if (m.storageRefreshPending) return resolveConflict(next, deps);
      if (m.cancelRequested) return say(clearDraft(next, "IDLE"), reply("cancelled", {}));
      return {
        model: { ...next, state: "SAVING", applyInFlight: true },
        effects: [{ type: "apply", change }], // same object, opId, target, payload and base revision
      };
  }
}

function sameChange(a: FrozenChange, b: FrozenChange): boolean {
  if (a.opId !== b.opId || a.batchId !== b.batchId || a.expectedRevision !== b.expectedRevision || a.kind !== b.kind) return false;
  const left = a.payload as unknown as Record<string, unknown>, right = b.payload as unknown as Record<string, unknown>;
  return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(k => Object.hasOwn(right, k) && left[k] === right[k]);
}

function matchesApplied(change: FrozenChange, batch: Batch, deps: WorkflowDeps): boolean {
  const entry = batch.history.find(h => h.opId === change.opId);
  return batch.id === change.batchId && batch.appliedOpIds.includes(change.opId)
    && entry?.kind === change.kind && sameChange(change, entry.change) && deps.calculate(valuesOf(batch)).status === "VALID";
}

/** A conclusive conflict permits reconciliation, never an automatic rebased retry. */
function resolveConflict(m: ControllerModel, deps: WorkflowDeps): ControllerTransition {
  const batchId = m.pendingOperation?.batchId ?? (m.draft?.target?.kind === "selected" ? m.draft.target.batchId : "");
  if (m.cancelRequested) return say(clearDraft(m, "IDLE"), reply("conflict", { batchId }));
  const reconciled = reloadDraft({ ...m, pendingOperation: null, applyInFlight: false, lookupInFlight: false }, deps);
  const notice = say({ ...reconciled.model, confirmationRevision: null }, reply("conflict", { batchId }));
  return { model: { ...reconciled.model, lastReply: reconciled.model.lastReply ?? notice.model.lastReply }, effects: [...notice.effects, ...reconciled.effects] };
}

function onStorageChanged(m: ControllerModel, deps: WorkflowDeps): ControllerTransition {
  const suspended = { ...m, suspended: true, storageRefreshPending: true, confirmationRevision: null };
  if (inFlight(m)) {
    const lookup = m.state === "UNVERIFIED" ? requestLookup(suspended) : stay(suspended);
    return { model: lookup.model, effects: [{ type: "stop_mic" }, { type: "reload_records" }, ...lookup.effects] };
  }
  return reloadDraft(suspended, deps);
}

/** Reload canonical values before any new read-back. Read failures preserve the
 * unsaved intention on screen and suspend edits; listen/reselection retries loading.
 */
function reloadDraft(m: ControllerModel, deps: WorkflowDeps): ControllerTransition {
  const prefix: WorkflowEffect[] = [{ type: "stop_mic" }, { type: "reload_records" }];
  const d = m.draft;
  let fresh: ControllerModel = { ...m, confirmationRevision: null, pendingOperation: null, applyInFlight: false, lookupInFlight: false };
  if (!d || d.kind === "create") {
    if (readList(deps).status !== "READABLE") {
      const notice = say({ ...fresh, state: d ? "DRAFT" : "IDLE", suspended: true }, reply("unreadable_record", { batchId: "", status: "unreadable" }));
      return { model: notice.model, effects: [...prefix, ...notice.effects] };
    }
  } else {
    const id = d.target?.kind === "selected" ? d.target.batchId : "";
    const read = readRecord(deps, id);
    if (read.status !== "FOUND" || deps.calculate(valuesOf(read.batch)).status !== "VALID") {
      const notice = say({ ...fresh, state: "DRAFT", suspended: true, requestedField: "batch" },
        reply("unreadable_record", { batchId: id, status: read.status === "ABSENT" ? "missing" : "unreadable" }));
      return { model: notice.model, effects: [...prefix, ...notice.effects] };
    }
    const values: DraftValues = { ...valuesOf(read.batch), source: d.values.source ?? "voice" };
    if (d.kind === "correct_rate") Object.assign(values, { ratePaise: d.values.ratePaise });
    else if (d.kind === "set_rejected") Object.assign(values, { rejectedCount: d.values.rejectedCount });
    else Object.assign(values, { receivedPaise: read.batch.receivedPaise + (d.paymentDeltaPaise ?? 0) });
    fresh = { ...fresh, draft: { ...d, values, baseRevision: read.batch.revision } };
  }
  fresh = { ...fresh, suspended: false, storageRefreshPending: false, cancelRequested: false };
  if (!fresh.draft) return { model: { ...fresh, state: "IDLE", lastReply: null }, effects: prefix };
  const checked = checkDraft(bump(fresh, fresh.draft), deps);
  return { model: checked.model, effects: [...prefix, ...checked.effects] };
}

function readRecord(deps: WorkflowDeps, id: BatchId): ReadBatchResult {
  try { return deps.readBatch(id); }
  catch { return { status: "UNREADABLE", record: { key: `kkh.batch.${id}`, batchId: id, reason: "read failed" } }; }
}
function readList(deps: WorkflowDeps): ListBatchesResult {
  try { return deps.listBatches(); } catch { return { status: "UNREADABLE", reason: "list failed" }; }
}

function saved(m: ControllerModel, batch: Batch, deps: WorkflowDeps): ControllerTransition {
  const values = figures(batch, deps.calculate(valuesOf(batch)));
  // The batch she has just confirmed is the one on screen, so it becomes the selected batch:
  // "kitna baaki" or "hisaab samjhao" right after a save answers for it. No other path picks one.
  const receipt = say({ ...clearDraft(m, "SAVED"), awaitingBatch: null, selectedBatchId: batch.id }, reply("saved", values));
  return m.storageRefreshPending ? { ...receipt, effects: [{ type: "reload_records" }, ...receipt.effects] } : receipt;
}

/** A saved batch's figures; totals only when the canonical values calculate as valid. */
function figures(batch: Batch, calc: CalculationResult): ReplyValues {
  const values: Record<string, string | number> = {
    batchId: batch.id, pieces: batch.pieces, ratePaise: batch.ratePaise, receivedPaise: batch.receivedPaise,
    rejectedCount: batch.rejectedCount,
  };
  if (calc.status === "VALID") {
    values.grossPaise = calc.totals.grossPaise;
    values.remainingPaise = calc.totals.remainingPaise;
  }
  return values;
}

function valuesOf(b: Batch): BatchValues {
  return { pieces: b.pieces, rejectedCount: b.rejectedCount, ratePaise: b.ratePaise, receivedPaise: b.receivedPaise, source: b.source };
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

function isOpenAmendDraft(m: ControllerModel): boolean {
  return m.draft !== null && m.draft.kind !== "create" && !inFlight(m) && m.state !== "SAVED";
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
/** A question about an open new-batch draft clears the figure in question, so a stale value is
 * never read back or confirmed while it is being asked again. Outside an asked question the draft
 * is NOT merged here: the parser alone knows an edit from a new batch. For an edit ("chhe ya
 * saat" during the read-back) it sends her other figures in `fields`; for a new batch ("Tees
 * piece diye, ...") it sends only the new ones, which must not inherit the old batch's figures. */
function keepOpenCreate(m: ControllerModel, fields: DraftFields, inQuestion: ClarificationField | null): WorkflowDraft {
  const draft = mergeCreateDraft(m, fields, "voice", answering(m));
  if (inQuestion === null || !(inQuestion in draft.values) || definedOnly(fields)[inQuestion as keyof DraftFields] !== undefined) return draft;
  const { [inQuestion as keyof DraftFields]: _cleared, ...values } = draft.values;
  return { ...draft, values: values as WorkflowDraft["values"] };
}

function bump(m: ControllerModel, draft: WorkflowDraft): ControllerModel {
  return { ...m, draft, draftRevision: m.draftRevision + 1, confirmationRevision: null };
}

function clearDraft(m: ControllerModel, state: WorkflowState): ControllerModel {
  return {
    ...m, state, draft: null, pendingOperation: null, confirmationRevision: null,
    requestedField: null, listenPurpose: null,
    applyInFlight: false, lookupInFlight: false, cancelRequested: false, suspended: false, storageRefreshPending: false,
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
  if (draft.kind === "create") {
    return {
      opId: deps.newId(), batchId: nextBatchId(deps), kind: "create", expectedRevision: null,
      payload: { ...values, createdAt: deps.now() },
    };
  }
  if (draft.target?.kind !== "selected" || draft.baseRevision === null) return null;
  const base = { opId: deps.newId(), batchId: draft.target.batchId, expectedRevision: draft.baseRevision };
  const source = values.source;
  switch (draft.kind) {
    case "correct_rate": return { ...base, kind: "correct_rate", payload: { ratePaise: values.ratePaise, source } };
    case "set_rejected": return { ...base, kind: "set_rejected", payload: { rejectedCount: values.rejectedCount, source } };
    case "add_payment":
      if (draft.paymentDeltaPaise === null) return null;
      return { ...base, kind: "add_payment", payload: { deltaPaise: draft.paymentDeltaPaise, source } };
  }
}

/** Batch IDs are small numbers so they can be spoken ("batch teen"). */
function nextBatchId(deps: WorkflowDeps): BatchId {
  const list = readList(deps);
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

function readbackValues(result: Extract<CalculationResult, { status: "VALID" }>, draft: WorkflowDraft | null): ReplyValues {
  const v = result.values;
  const values: Record<string, string | number> = {
    pieces: v.pieces, ratePaise: v.ratePaise, receivedPaise: v.receivedPaise, rejectedCount: v.rejectedCount,
    grossPaise: result.totals.grossPaise, remainingPaise: result.totals.remainingPaise,
  };
  if (draft && draft.kind !== "create") {
    values.kind = draft.kind;
    if (draft.target?.kind === "selected") values.batchId = draft.target.batchId;
  }
  if (draft?.paymentDeltaPaise != null) values.deltaPaise = draft.paymentDeltaPaise;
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
  return sayAll(m, [r]);
}

function sayAll(m: ControllerModel, replies: readonly Reply[]): ControllerTransition {
  const effects: WorkflowEffect[] = [{ type: "stop_mic" }];
  for (const r of replies) effects.push({ type: "reply", reply: r, draftRevision: m.draftRevision });
  return { model: { ...m, lastReply: replies.at(-1) ?? m.lastReply }, effects };
}
