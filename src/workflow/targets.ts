// Saved-batch targeting, amendments, queries, and explanations.
import type {
  Batch, BatchId, BatchTarget, BatchValues, ExplanationRow, ParseResult, Reply, ReplyValues, WorkflowDraft, WorkflowState,
} from "../contract";
import type { ControllerModel, ControllerTransition, TargetIntent, WorkflowDeps } from "./model";
import {
  ask, bump, checkDraft, clearDraft, inFlight, isOpenAmendDraft, readList, readRecord,
  figures, reply, say, sayAll, stay, valuesOf,
} from "./helpers";

export function selectBatch(m: ControllerModel, batchId: BatchId, deps: WorkflowDeps): ControllerTransition {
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
export function onTargetIntent(m: ControllerModel, r: TargetIntent, deps: WorkflowDeps): ControllerTransition {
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

function answerQuery(m: ControllerModel, r: TargetIntent, batch: Batch, deps: WorkflowDeps): ControllerTransition {
  const calc = deps.calculate(valuesOf(batch));
  // A stored record that fails validation is unreadable: no balance is claimed from it.
  if (calc.status !== "VALID") return unreadable(m, batch.id, "unreadable", r);
  const replies: Reply[] = r.kind === "explain"
    ? deps.explain(batch).map((row) => explainReply(batch.id, row))
    : [reply("query_balance", figures(batch, calc))];
  return answer(m, replies, deps);
}

/** "कुल कितना बाकी है?": every saved batch that calculates, added in exact paise (#66). Records
 * that don't calculate are counted and left out; a sum past the exact integer range is never
 * stated. No batch is selected or changed, and an open draft keeps its figures. */
export function onTotalQuery(m: ControllerModel, deps: WorkflowDeps): ControllerTransition {
  if (inFlight(m)) return stay(m); // S4: the pending save is settled first.
  return answer({ ...m, awaitingBatch: null }, [reply("total_owed", totalOwed(deps))], deps);
}

function totalOwed(deps: WorkflowDeps): ReplyValues {
  const list = readList(deps);
  if (list.status !== "READABLE") return { status: "unreadable" };
  let totalPaise = 0, batchCount = 0, skippedCount = list.unreadable.length;
  for (const batch of list.batches) {
    const calc = deps.calculate(valuesOf(batch));
    if (calc.status !== "VALID") { skippedCount += 1; continue; }
    const next = totalPaise + calc.totals.remainingPaise;
    if (!Number.isSafeInteger(next)) return { status: "too_large" };
    totalPaise = next; batchCount += 1;
  }
  return { status: "ok", totalPaise, batchCount, skippedCount };
}

/** Speaks an answer. An open draft is then checked and read back afresh before any consent. */
function answer(m: ControllerModel, replies: readonly Reply[], deps: WorkflowDeps): ControllerTransition {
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

