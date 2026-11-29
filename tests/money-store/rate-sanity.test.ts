import { describe, expect, it } from "vitest";
import { calculate } from "../../src/money";
import { RATE_RECHECK_THRESHOLD_PAISE, rateNeedsRecheck } from "../../src/money/rate-sanity";

describe("rate sanity threshold", () => {
  it("flags a rate strictly above ₹100 per piece, not the boundary", () => {
    expect(RATE_RECHECK_THRESHOLD_PAISE).toBe(10_000);
    expect(rateNeedsRecheck(10_000)).toBe(false);
    expect(rateNeedsRecheck(10_001)).toBe(true);
  });

  it("does not turn the advisory threshold into a hard cap on legitimate rates", () => {
    const result = calculate({ pieces: 2, rejectedCount: 0, ratePaise: 66_000, receivedPaise: 0, source: "voice" });
    expect(result).toMatchObject({ status: "VALID", values: { ratePaise: 66_000 }, totals: { grossPaise: 132_000 } });
  });
});
