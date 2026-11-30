// Shared pure workflow helpers.
import type {
  Batch, BatchId, BatchValues, CalculationResult, ClarificationField, DraftFields, DraftValues,
  FrozenChange, ListBatchesResult, ReadBatchResult, Reply, ReplyId, ReplyValues, WorkflowDraft,
  ValidationIssue, WorkflowEffect, WorkflowState,
} from "../contract";
import { CREATE_REQUIRED } from "./model";
import type { ControllerModel, ControllerTransition, WorkflowDeps } from "./model";

export function readRecord(deps: WorkflowDeps, id: BatchId): ReadBatchResult {
  try { return deps.readBatch(id); }
  catch { return { status: "UNREADABLE", record: { key: `kkh.batch.${id}`, batchId: id, reason: "read failed" } }; }
}
export function readList(deps: WorkflowDeps): ListBatchesResult {
  try { return deps.listBatches(); } catch { return { status: "UNREADABLE", reason: "list failed" }; }
}

/** A saved batch's figures; totals only when the canonical values calculate as valid. */
export function figures(batch: Batch, calc: CalculationResult): ReplyValues {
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

export function valuesOf(b: Batch): BatchValues {
  return { pieces: b.pieces, rejectedCount: b.rejectedCount, ratePaise: b.ratePaise, receivedPaise: b.receivedPaise, source: b.source };
}

export function checkDraft(m: ControllerModel, deps: WorkflowDeps): ControllerTransition {
  const draft = m.draft;
  if (!draft) return stay(m);
  if (draft.kind === "add_payment" && (draft.paymentDeltaPaise === null || !Number.isSafeInteger(draft.paymentDeltaPaise) || draft.paymentDeltaPaise <= 0)) {
    return ask(m, "receivedPaise", "invalid");
  }
  const missing = CREATE_REQUIRED.find((f) => draft.values[f] === undefined);
  if (missing) return ask(m, missing, "missing");
  const result = deps.calculate(withDefaults(draft.values));
  if (result.status === "INVALID") {
    return askInvalid(m, result.issues, deps);
  }
  return readback(m, result);
}

export function readback(m: ControllerModel, result: Extract<CalculationResult, { status: "VALID" }>): ControllerTransition {
  const next: ControllerModel = {
    ...m, state: "READBACK", confirmationRevision: null, requestedField: null, listenPurpose: null,
  };
  return say(next, reply("readback", readbackValues(result, m.draft)));
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** A new create replaces an uncommitted draft unless it answers the pending question. */
export function answering(m: ControllerModel): boolean {
  return m.requestedField !== null && m.state === "DRAFT";
}

/** States where the frozen operation is unresolved, so the draft must not change. */
export function inFlight(m: ControllerModel): boolean {
  return m.state === "SAVING" || m.state === "UNVERIFIED";
}

export function isOpenCreateDraft(m: ControllerModel): boolean {
  return m.draft?.kind === "create" && !inFlight(m) && m.state !== "SAVED";
}

export function isOpenAmendDraft(m: ControllerModel): boolean {
  return m.draft !== null && m.draft.kind !== "create" && !inFlight(m) && m.state !== "SAVED";
}

export function mergeCreateDraft(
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
export function keepOpenCreate(m: ControllerModel, fields: DraftFields, inQuestion: ClarificationField | null): WorkflowDraft {
  const draft = mergeCreateDraft(m, fields, "voice", answering(m));
  if (inQuestion === null || !(inQuestion in draft.values) || definedOnly(fields)[inQuestion as keyof DraftFields] !== undefined) return draft;
  const { [inQuestion as keyof DraftFields]: _cleared, ...values } = draft.values;
  return { ...draft, values: values as WorkflowDraft["values"] };
}

export function bump(m: ControllerModel, draft: WorkflowDraft): ControllerModel {
  return { ...m, draft, draftRevision: m.draftRevision + 1, confirmationRevision: null };
}

export function clearDraft(m: ControllerModel, state: WorkflowState): ControllerModel {
  return {
    ...m, state, draft: null, pendingOperation: null, confirmationRevision: null,
    requestedField: null, listenPurpose: null,
    applyInFlight: false, lookupInFlight: false, cancelRequested: false, suspended: false, storageRefreshPending: false,
  };
}

export function ask(
  m: ControllerModel, field: ClarificationField, reason: "missing" | "ambiguous" | "invalid",
  detail: { readonly issueCode?: string; readonly grossPaise?: number } = {},
): ControllerTransition {
  const next: ControllerModel = { ...m, state: "DRAFT", requestedField: field, confirmationRevision: null };
  return say(next, reply("clarify_field", { field, reason, ...detail }));
}

/** Explain this specific validation failure only when the unchanged batch's total is verified. */
export function askInvalid(m: ControllerModel, issues: readonly ValidationIssue[], deps: WorkflowDeps): ControllerTransition {
  const issue = issues[0];
  const field = issue ? clarificationFor(issue.field) : "pieces";
  if (issue?.code === "receipt_above_gross" && field === "receivedPaise" && m.draft) {
    const received = m.draft.values.receivedPaise;
    // Use the money module to validate the other figures and obtain its canonical gross.
    // The neutral receipt exists only in this calculation; no draft or record is changed.
    const total = deps.calculate(withDefaults({ ...m.draft.values, receivedPaise: 0 }));
    if (total.status === "VALID" && typeof received === "number" && Number.isSafeInteger(received)
      && received > total.totals.grossPaise) {
      return ask(m, field, "invalid", { issueCode: issue.code, grossPaise: total.totals.grossPaise });
    }
  }
  return ask(m, field, "invalid");
}

/** Rejected pieces default to 0 on a new batch: nothing reported means none recorded. */
export function withDefaults(values: DraftValues): DraftValues {
  return { rejectedCount: 0, source: "voice", ...values };
}

export function freeze(draft: WorkflowDraft, values: BatchValues, deps: WorkflowDeps): FrozenChange | null {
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
export function nextBatchId(deps: WorkflowDeps): BatchId {
  const list = readList(deps);
  if (list.status !== "READABLE") return deps.newId();
  const ids = [...list.batches.map((b) => b.id), ...list.unreadable.map((u) => u.batchId ?? "")];
  const max = ids.reduce((acc, id) => (/^\d+$/.test(id) ? Math.max(acc, Number(id)) : acc), 0);
  return String(max + 1);
}

export function clarificationFor(field: string): ClarificationField {
  if (field === "grossPaise" || field === "receivedPaise") return "receivedPaise";
  if (field === "pieces" || field === "ratePaise" || field === "rejectedCount") return field;
  return "pieces";
}

export function readbackValues(result: Extract<CalculationResult, { status: "VALID" }>, draft: WorkflowDraft | null): ReplyValues {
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

export function draftFields(draft: WorkflowDraft | null): DraftFields {
  if (!draft) return {};
  const { source: _source, ...fields } = draft.values;
  return fields;
}

export function definedOnly(fields: DraftFields): DraftFields {
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as DraftFields;
}

export function reply(replyId: ReplyId, values: ReplyValues): Reply {
  return { replyId, values };
}

export function stay(m: ControllerModel): ControllerTransition {
  return { model: m, effects: [] };
}

/** Every spoken reply stops the mic first, and is mirrored as the caption by the app. */
export function say(m: ControllerModel, r: Reply): ControllerTransition {
  return sayAll(m, [r]);
}

export function sayAll(m: ControllerModel, replies: readonly Reply[]): ControllerTransition {
  const effects: WorkflowEffect[] = [{ type: "stop_mic" }];
  for (const r of replies) effects.push({ type: "reply", reply: r, draftRevision: m.draftRevision });
  return { model: { ...m, lastReply: replies.at(-1) ?? m.lastReply }, effects };
}
