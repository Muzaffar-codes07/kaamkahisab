// Lane B: choose among the recogniser's guesses for one turn (#24). Pure: no speech or storage.
// Chrome's hi-IN recogniser often hears a sound-alike word for a number (साथ for सात, बीच for
// बीस). Its other guesses for the same audio can hold the number she said. A guess is used only
// when the first guess was not understood, and only when every understood guess means exactly the
// same thing. If two of them disagree on any figure, the first guess's question stands: a wrong
// confident number is worse than a question. The read-back still asks "सही है?" before any save.
import type { ParseContext, ParseResult } from "../contract";
import { tokenize } from "./read";

type Parse = (words: string, context: ParseContext) => ParseResult;

/** Only these may come from a later guess. Consent ("हाँ"), cancel and replay come from the first guess only. */
const FROM_A_LATER_GUESS: ReadonlySet<ParseResult["kind"]> = new Set(["draft", "add_payment", "set_rejected", "query", "explain"]);
const YA = "या".normalize("NFC");

/** candidates[0] is the recogniser's first guess; the rest are its alternatives, best first. */
export function chooseTranscript(candidates: readonly string[], context: ParseContext, parse: Parse): ParseResult {
  const [first = "", ...rest] = candidates;
  const primary = parse(first, context);
  if (primary.kind !== "clarify" && primary.kind !== "not_understood") return primary;
  // "छह या सात": she said both numbers herself. No guess may answer that for her.
  if (rest.length === 0 || saidEitherOr(first)) return primary;
  const understood: ParseResult[] = [];
  for (const text of rest) {
    const result = tryParse(parse, text, context);
    if (result && FROM_A_LATER_GUESS.has(result.kind)) understood.push(result);
  }
  const [pick, ...others] = understood;
  if (!pick) return primary;
  const meaning = stable(pick);
  return others.every(other => stable(other) === meaning) ? pick : primary;
}

function saidEitherOr(text: string): boolean {
  try { return tokenize(text).some(token => token.normalize("NFC") === YA); }
  catch { return true; } // can't tell: keep the question
}

/** A later guess that breaks the parser is ignored; the first guess's own failure is not hidden. */
function tryParse(parse: Parse, text: string, context: ParseContext): ParseResult | null {
  try { return parse(text, context); } catch { return null; }
}

/** Same kind, intent, figures and batch, whatever the key order. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
