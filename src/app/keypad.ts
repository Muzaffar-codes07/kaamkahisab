// Exact money and count conversion for typed figures, and the one money formatter.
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
