// Lane A workflow controller (TRD §3, §5). Pure transitions: every side effect is returned
// as a WorkflowEffect, and every outside read goes through the injected deps.
import { amendCorrection } from "./amend";
import {
  answering, ask, bump, checkDraft, clearDraft, draftFields, freeze, inFlight,
  isOpenAmendDraft, isOpenCreateDraft, keepOpenCreate, mergeCreateDraft, readback, reply, say, sayAll, stay,
  withDefaults,
} from "./helpers";
import {
  onApplyResult, onLookupResult, onStorageChanged, reloadDraft, requestLookup,
} from "./save";
import { onTargetIntent, onTotalQuery, selectBatch } from "./targets";
import type {
  BatchId, BatchTarget, ClarificationField, DraftFields, ParseContext, ParseResult,
  WorkflowEvent, WorkflowModel, WorkflowState,
} from "../contract";
import { asControllerModel, defaultDeps } from "./model";
import type { ControllerModel, ControllerTransition, ListenPurpose, TargetIntent, WorkflowDeps } from "./model";

export { asControllerModel, createWorkflow, defaultDeps, REPLY_VALUE_KEYS } from "./model";
export type { ControllerModel, ControllerTransition, ListenPurpose, TargetIntent, WorkflowDeps } from "./model";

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
      return selectBatch({ ...m, suspended: false }, event.batchId, deps);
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
    case "select_batch": return selectBatch(m, event.batchId, deps);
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
    case "query_total": return onTotalQuery(m, deps);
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
