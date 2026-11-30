// Corrections to an open saved-batch amendment.
import type { DraftFields, DraftValues } from "../contract";
import type { ControllerModel, ControllerTransition, WorkflowDeps } from "./model";
import { ask, bump, checkDraft, stay } from "./helpers";

/** "Nahi, aath rupaye": a correction to the open amend draft, re-checked and re-read. */
export function amendCorrection(m: ControllerModel, fields: DraftFields, source: "voice" | "typed", deps: WorkflowDeps): ControllerTransition {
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

