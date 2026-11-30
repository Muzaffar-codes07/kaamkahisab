// Save, lookup, and storage reconciliation transitions.
import type {
  Batch, BatchId, CalculationResult, DraftValues, FrozenChange, WorkflowEffect, WorkflowEvent,
} from "../contract";
import type { ControllerModel, ControllerTransition, WorkflowDeps } from "./model";
import {
  ask, bump, checkDraft, clearDraft, clarificationFor, figures, freeze, inFlight, readList, readRecord,
  reply, say, stay, valuesOf, withDefaults,
} from "./helpers";

// ── Save results ─────────────────────────────────────────────────────────────

export function onApplyResult(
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
export function requestLookup(m: ControllerModel): ControllerTransition {
  if (!m.pendingOperation || m.applyInFlight || m.lookupInFlight) return stay(m);
  return {
    model: { ...m, state: "UNVERIFIED", lookupInFlight: true, confirmationRevision: null },
    effects: [{ type: "lookup", change: m.pendingOperation }],
  };
}

function uncertain(m: ControllerModel): ControllerTransition {
  return say({ ...m, state: "UNVERIFIED", lookupInFlight: false }, reply("unverified", { batchId: m.pendingOperation?.batchId ?? "" }));
}

export function onLookupResult(m: ControllerModel, e: Extract<WorkflowEvent, { type: "lookup_result" }>, deps: WorkflowDeps): ControllerTransition {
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

export function onStorageChanged(m: ControllerModel, deps: WorkflowDeps): ControllerTransition {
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
export function reloadDraft(m: ControllerModel, deps: WorkflowDeps): ControllerTransition {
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

export function saved(m: ControllerModel, batch: Batch, deps: WorkflowDeps): ControllerTransition {
  const values = figures(batch, deps.calculate(valuesOf(batch)));
  // The batch she has just confirmed is the one on screen, so it becomes the selected batch:
  // "kitna baaki" or "hisaab samjhao" right after a save answers for it. No other path picks one.
  const receipt = say({ ...clearDraft(m, "SAVED"), awaitingBatch: null, selectedBatchId: batch.id }, reply("saved", values));
  return m.storageRefreshPending ? { ...receipt, effects: [{ type: "reload_records" }, ...receipt.effects] } : receipt;
}

