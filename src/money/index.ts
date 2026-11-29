import type { Batch, CalculationResult, DraftValues, ExplanationRow } from "../contract";

export function calculate(_draft: DraftValues): CalculationResult {
  throw new Error("not implemented");
}

export function explain(_batch: Batch): readonly ExplanationRow[] {
  throw new Error("not implemented");
}
