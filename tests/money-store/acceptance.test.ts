import { describe, expect, it } from "vitest";
import type { DraftValues, Totals, ValidationIssue } from "../../src/contract";
import { calculate } from "../../src/money";
import { casesFor } from "../fixtures/acceptance";

type FixtureInput = Omit<DraftValues, "receivedPaise"> & { readonly receivedPaise?: number | null };

const validationFields: Record<string, ValidationIssue["field"]> = {
  receipt_above_gross: "receivedPaise",
  nonpositive_rate: "ratePaise",
  negative_count: "pieces",
  negative_receipt: "receivedPaise",
  rejected_above_count: "rejectedCount",
  fractional_count: "pieces",
  unsafe_product: "grossPaise",
  missing_receipt: "receivedPaise",
};

describe("acceptance: money and store", () => {
  it.each(casesFor("moneyStore"))("$id ($area)", ({ area, expected, ...fixture }) => {
    const { input } = fixture as typeof fixture & { readonly input: FixtureInput };
    const draft = { ...input, source: "typed" } as DraftValues;
    const result = calculate(draft);

    if (area === "arithmetic") {
      const { grossPaise, remainingPaise } = expected as Totals;
      expect(result).toEqual({ status: "VALID", values: draft, totals: { grossPaise, remainingPaise } });
      return;
    }

    const { invalid } = expected as { readonly invalid: string };
    const code = invalid === "missing_receipt" ? "missing_field" : invalid;
    expect(result).toEqual({ status: "INVALID", issues: [{ code, field: validationFields[invalid] }] });
  });

  it("accepts explicit zero values and bounds arithmetic at the largest safe integer", () => {
    const zero = { pieces: 0, ratePaise: 1, rejectedCount: 0, receivedPaise: 0, source: "typed" } as const;
    expect(calculate(zero)).toEqual({
      status: "VALID", values: zero, totals: { grossPaise: 0, remainingPaise: 0 },
    });
    const limit = { ...zero, pieces: Number.MAX_SAFE_INTEGER, receivedPaise: 1 };
    expect(calculate(limit)).toEqual({
      status: "VALID",
      values: limit,
      totals: { grossPaise: Number.MAX_SAFE_INTEGER, remainingPaise: Number.MAX_SAFE_INTEGER - 1 },
    });
  });

  it("reports missing values, invalid sources, fractional paise and unsafe integers", () => {
    const draft = {
      pieces: Number.MAX_SAFE_INTEGER + 1, ratePaise: 100.5, rejectedCount: 0.5, source: "unknown",
    } as unknown as DraftValues;
    expect(calculate(draft)).toEqual({
      status: "INVALID",
      issues: [
        { code: "unsafe_integer", field: "pieces" },
        { code: "fractional_count", field: "rejectedCount" },
        { code: "money_precision", field: "ratePaise" },
        { code: "missing_field", field: "receivedPaise" },
        { code: "invalid_source", field: "source" },
      ],
    });
  });
});
