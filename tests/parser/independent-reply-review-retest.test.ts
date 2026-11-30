// Independent meaning-based checks of review findings R1–R5.
import { describe, expect, it } from "vitest";
import type { ReplyId, ReplyValues } from "../../src/contract";
import { formatReply } from "../../src/speech-text";

describe("independent reply-review re-test", () => {
  it("R1 directs batch selection to the screen or repetition of the complete intent", () => {
    const text = formatReply("clarify_field", { field: "batch", reason: "missing" });
    expect(text).toContain("स्क्रीन");
    expect(text).toContain("चुनिए");
    expect(text).toContain("पूरी बात");
    expect(text).toContain("बैच नंबर");
    expect(text).toContain("दूसरा");
    expect(text).not.toContain("बैच का नंबर बोलिए या चुनिए");
  });
  it.each(["pieces", "ratePaise", "receivedPaise", "rejectedCount", "batch"])("R2 does not claim two heard candidates for a single confusable %s", field => {
    const text = formatReply("clarify_field", { field, reason: "ambiguous" });
    expect(typeof text).toBe("string");
    expect(text.trim()).not.toBe("");
    expect(text).not.toMatch(/दो अलग|छह या सात/);
  });
  it.each([
    ["clarify_field", { field: "ratePaise", reason: "toString" }],
    ["clarify_field", { field: "toString", reason: "missing" }],
    ["clarify_field", { field: "constructor", reason: "constructor" }],
    ["clarify_field", { field: "__proto__", reason: "__proto__" }],
    ["unsupported_rate_basis", { basis: "toString" }],
  ] satisfies [ReplyId, ReplyValues][])("R3 %s prototype-name values produce safe text", (id, values) => {
    const result = formatReply(id, Object.freeze(values));
    expect(typeof result).toBe("string");
    expect(result.trim().length).toBeGreaterThan(0);
    expect(result).not.toMatch(/function|native code|\[object Object\]|undefined/);
  });
  it("R4 allows rejected count equal to total in the invalid-count explanation", () => {
    const text = formatReply("clarify_field", { field: "rejectedCount", reason: "invalid" });
    expect(text).toContain("ज़्यादा नहीं");
    expect(text).not.toContain("कुल पीस से कम");
  });
  it("R5 speaks singular rupee receipt with singular agreement", () => {
    expect(formatReply("explain_received", { receivedPaise: 100 })).toContain("एक रुपया मिला");
  });
  it("R5 distinguishes one paisa from multiple paise", () => {
    expect(formatReply("explain_received", { receivedPaise: 1 })).toContain("एक पैसा");
    expect(formatReply("explain_received", { receivedPaise: 601 })).toContain("छह रुपये एक पैसा");
    expect(formatReply("explain_received", { receivedPaise: 602 })).toContain("छह रुपये दो पैसे");
  });
});
