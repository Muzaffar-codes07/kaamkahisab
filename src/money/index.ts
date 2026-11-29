import type {
  Batch, BatchValues, CalculationResult, DraftValues, ExplanationRow, ValidationIssue,
} from "../contract";
import { numberIssue } from "./validation";

export function calculate(draft: DraftValues): CalculationResult {
  const { pieces, rejectedCount, ratePaise, receivedPaise, source } = draft;
  const issues: ValidationIssue[] = [];

  function check(field: keyof Omit<BatchValues, "source">, value: number | undefined) {
    const code = numberIssue(field, value);
    if (code) {
      issues.push({ code, field });
      return undefined;
    }
    return value;
  }

  const pieceCount = check("pieces", pieces);
  const rejected = check("rejectedCount", rejectedCount);
  const rate = check("ratePaise", ratePaise);
  const received = check("receivedPaise", receivedPaise);
  if (source == null) {
    issues.push({ code: "missing_field", field: "source" });
  } else if (source !== "voice" && source !== "typed") {
    issues.push({ code: "invalid_source", field: "source" });
  }

  if (pieceCount !== undefined && rejected !== undefined && rejected > pieceCount) {
    issues.push({ code: "rejected_above_count", field: "rejectedCount" });
  }

  const grossPaise = pieceCount !== undefined && rate !== undefined ? pieceCount * rate : undefined;
  if (grossPaise !== undefined) {
    if (!Number.isSafeInteger(grossPaise)) {
      issues.push({ code: "unsafe_product", field: "grossPaise" });
    } else if (received !== undefined && received > grossPaise) {
      issues.push({ code: "receipt_above_gross", field: "receivedPaise" });
    }
  }

  if (
    issues.length || pieceCount === undefined || rejected === undefined || rate === undefined ||
    received === undefined || grossPaise === undefined || source === undefined
  ) {
    return { status: "INVALID", issues };
  }

  return {
    status: "VALID",
    values: { pieces: pieceCount, rejectedCount: rejected, ratePaise: rate, receivedPaise: received, source },
    totals: { grossPaise, remainingPaise: grossPaise - received },
  };
}

export function explain(batch: Batch): readonly ExplanationRow[] {
  const result = calculate(batch);
  if (result.status === "INVALID") throw new Error("Cannot explain an invalid batch");

  const { pieces, ratePaise, receivedPaise, rejectedCount } = result.values;
  const { grossPaise, remainingPaise } = result.totals;
  return [
    { kind: "gross", pieces, ratePaise, grossPaise },
    { kind: "received", receivedPaise },
    { kind: "remaining", remainingPaise },
    { kind: "rejected", rejectedCount },
  ];
}
