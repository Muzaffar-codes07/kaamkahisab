import type { DraftFields, WorkflowDraft } from "../contract";

export interface KeypadValues {
  readonly pieces: string;
  readonly rate: string;
  readonly received: string;
  readonly rejected: string;
}
export type KeypadResult = { readonly ok: true; readonly fields: DraftFields } | { readonly ok: false; readonly error: string };
const MAX = BigInt(Number.MAX_SAFE_INTEGER);

/** Exact decimal-text conversion, never floating-point multiplication or rounding. */
export function rupeesToPaise(text: string): number | null {
  const clean = text.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(clean) || clean.length > 24) return null;
  const [whole = "", fraction = ""] = clean.split(".");
  const value = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return value <= MAX ? Number(value) : null;
}
export function wholeCount(text: string): number | null {
  const clean = text.trim();
  if (!/^\d+$/.test(clean) || clean.length > 24) return null;
  const count = BigInt(clean);
  return count <= MAX ? Number(count) : null;
}
export function paiseInput(paise: number | undefined | null): string {
  if (paise === undefined || paise === null || !Number.isSafeInteger(paise)) return "";
  const value = BigInt(paise), positive = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}${positive / 100n}.${String(positive % 100n).padStart(2, "0")}`;
}
export function formatPaise(paise: unknown): string {
  if (typeof paise !== "number" || !Number.isSafeInteger(paise)) return "—";
  const text = paiseInput(paise), [whole, fraction] = text.replace(/^-/, "").split(".");
  const grouped = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(BigInt(whole!));
  return `${paise < 0 ? "−" : ""}₹${grouped}${fraction === "00" ? "" : `.${fraction}`}`;
}
export function initialKeypad(draft: WorkflowDraft | null): KeypadValues {
  const values = draft?.values;
  return {
    pieces: values?.pieces === undefined ? "" : String(values.pieces), rate: paiseInput(values?.ratePaise),
    received: paiseInput(draft?.kind === "add_payment" ? draft.paymentDeltaPaise : values?.receivedPaise),
    rejected: values?.rejectedCount === undefined ? "" : String(values.rejectedCount),
  };
}
export function parseKeypad(values: KeypadValues, kind: WorkflowDraft["kind"] = "create"): KeypadResult {
  const fields: { pieces?: number; ratePaise?: number; receivedPaise?: number; rejectedCount?: number } = {};
  if (kind === "create") {
    const pieces = wholeCount(values.pieces);
    if (pieces === null) return { ok: false, error: "पीस पूरी संख्या में लिखिए, जैसे 20। आधा या माइनस नहीं चलेगा।" };
    fields.pieces = pieces;
  }
  if (kind === "create" || kind === "correct_rate") {
    const rate = rupeesToPaise(values.rate);
    if (rate === null || rate <= 0) return { ok: false, error: "रेट रुपयों में लिखिए, जैसे 6 या 6.50। शून्य नहीं चलेगा।" };
    fields.ratePaise = rate;
  }
  if (kind === "create" || kind === "add_payment") {
    const received = rupeesToPaise(values.received);
    if (received === null || (kind === "add_payment" && received <= 0)) return { ok: false, error: kind === "add_payment" ? "और कितने मिले, रुपयों में लिखिए, जैसे 40।" : "मिले पैसे रुपयों में लिखिए, जैसे 40 (कुछ नहीं मिला तो 0)।" };
    fields.receivedPaise = received; // For an open payment amendment this replaces its delta.
  }
  if (kind === "set_rejected" || (kind === "create" && values.rejected.trim() !== "")) {
    const rejected = wholeCount(values.rejected);
    if (rejected === null) return { ok: false, error: "रिजेक्ट पीस पूरी संख्या में लिखिए, जैसे 2 (कोई नहीं तो 0)।" };
    fields.rejectedCount = rejected;
  }
  return { ok: true, fields };
}
