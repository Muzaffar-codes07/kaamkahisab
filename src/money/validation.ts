import type { BatchValues, ValidationCode } from "../contract";

type NumericField = keyof Omit<BatchValues, "source">;

const fractionalCodes: Record<NumericField, ValidationCode> = {
  pieces: "fractional_count",
  rejectedCount: "fractional_count",
  ratePaise: "money_precision",
  receivedPaise: "money_precision",
};

export function numberIssue(field: NumericField, value: unknown): ValidationCode | undefined {
  if (value == null) return "missing_field";
  if (typeof value !== "number" || !Number.isFinite(value)) return "non_integer";
  if (!Number.isInteger(value)) return fractionalCodes[field];
  if (!Number.isSafeInteger(value)) return "unsafe_integer";
  if (field === "ratePaise") return value > 0 ? undefined : "nonpositive_rate";
  if (value < 0) return field === "receivedPaise" ? "negative_receipt" : "negative_count";
}
