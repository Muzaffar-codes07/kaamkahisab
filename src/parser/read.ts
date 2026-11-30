// Lane B parser: text → tokens → number phrases and the marker words after each number.
import { numberWord, tag, type Tag } from "./lexicon";

/** A spoken or written number. `hundredths` is the value × 100, so money is already in paise. */
export interface NumberPhrase {
  readonly hundredths: number;
  readonly fractional: boolean; // not a whole number (fine for money, never for a count)
  readonly precision: boolean;  // more than two decimal places
  readonly ambiguous: boolean;  // numbers run together ("chhe saat"), or a confusable word ("saath")
  readonly unsafe: boolean;     // negative, or too large to be exact: never a valid quantity
}

/** One number and the marker words that follow it, up to the next number. */
export interface Segment {
  readonly number: NumberPhrase | null; // null only for the words before the first number
  readonly tags: readonly Tag[];
  readonly words: readonly string[];
}

/** Unicode, case, Devanagari digits, ₹ and punctuation, without losing decimal points. */
export function tokenize(text: string): string[] {
  let t = text.normalize("NFC").toLowerCase();
  t = t.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
  // ".5" is 0.5, never 5; but not "rs.6" or "no.3", where the dot follows a letter.
  t = t.replace(/(?<![\p{L}\p{M}\d])\.(?=\d)/gu, "0.");
  for (let i = 0; i < 4 && /\d,\d{3}(?!\d)/.test(t); i++) t = t.replace(/(\d),(\d{3})(?!\d)/g, "$1$2");
  t = t.replace(/₹\s*(\d+(?:\.\d+)?)/g, " $1 रुपये ");
  t = t.replace(/(?<![a-z])(?:rs|inr)\.?\s*(\d+(?:\.\d+)?)/g, " $1 rupaye ");
  // Keep a sign: "-6 rupaye" or "₹-6" must not become 6. "20-25" (digit before) stays a range.
  t = t.replace(/(?<!\d)[-−]\s*(?=\d)/g, " minus ");
  t = t.replace(/(?<!\d)\.|\.(?!\d)/g, " ");
  t = t.replace(/[,।॥;]/g, " | "); // a clause break: numbers either side are not one number
  t = t.replace(/[₹?!:"'`()[\]{}“”‘’…—–\-_/\\]/g, " ");
  t = t.replace(/(\d)(?=[^\d\s.])/g, "$1 ").replace(/([^\d\s.])(?=\d)/g, "$1 ");
  // The recogniser runs "har piece" together ("हरपीज", "हर्पीज"); read it as the two words.
  const words = t.split(/\s+/).filter(Boolean).flatMap((w) => (RUN_TOGETHER.has(w) ? ["हर", "पीस"] : splitFusedYa(w)));
  const tokens: string[] = [];
  for (let i = 0; i < words.length; i++) {
    // "kar do" / "कर दो" means "do it", not two. Keep an existing imperative marker
    // instead of deleting the phrase, so "haan kar do" never becomes bare consent.
    if ((words[i] === "kar" || words[i] === "कर") && (words[i + 1] === "do" || words[i + 1] === "दो")) {
      tokens.push("dijiye");
      i++;
    } else if (words[i] === "बच" && words[i + 1] !== undefined && isNumberToken(words[i + 1]!)) {
      // Chrome writes बच for "batch" (#80). Only "बच <number>" names a batch; बच alone stays
      // an unknown word, so it can never point a payment at a batch nobody named.
      tokens.push("बैच");
    } else tokens.push(words[i]!);
  }
  return tokens;
}

/** Chrome fuses "<number> या" into one word: "साथिया" (साथ या), "सातिया", "छेया". Split it back, so
 * "या" still marks two alternatives and neither number is picked alone. Only when what is left is a
 * number word, so दिया, आया, नया and रुपया are never split. */
function splitFusedYa(word: string): string[] {
  if (!word.endsWith(YA) || word === YA) return [word];
  const stem = word.slice(0, -YA.length);
  for (const candidate of stem.endsWith(I_MATRA) ? [stem, stem.slice(0, -I_MATRA.length)] : [stem]) {
    const n = candidate ? numberWord(candidate) : undefined;
    if (n?.kind === "unit" || n?.kind === "confusable") return [candidate, YA];
  }
  return [word];
}

const MINUS: ReadonlySet<string> = new Set(["minus", "माइनस"]);
const YA = "या".normalize("NFC");
const I_MATRA = "\u093F"; // ि, as in "साथिया"
const RUN_TOGETHER: ReadonlySet<string> = new Set(
  ["हरपीज", "हर्पीज", "हरपीस", "हर्पीस", "harpiece", "harpeez"].map((w) => w.normalize("NFC")),
);

function digits(raw: string): { hundredths: number; precision: boolean } | null {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!m) return null;
  const decimals = m[2] ?? "";
  return { hundredths: Number(m[1]) * 100 + Number((decimals + "00").slice(0, 2)), precision: decimals.length > 2 };
}

export function isNumberToken(raw: string): boolean {
  return digits(raw) !== null || numberWord(raw) !== undefined;
}

/** Reads one number phrase starting at `start`, e.g. "ek sau bees", "dedh", "saadhe teen sau", "1.25". */
export function readNumber(
  tokens: readonly string[], start: number,
): { phrase: NumberPhrase; next: number; endsOnScale: boolean } | null {
  let total = 0;
  let current = 0;
  let any = false;
  let lastWasValue = false;
  let lastScale: number | null = null;
  let prefix: number | null = null;
  let ambiguous = false;
  let precision = false;
  let negative = false;
  let j = start;
  if (MINUS.has(tokens[j]!)) {
    // "minus chhe", "-6": a negative amount is never valid, but it must not lose its sign.
    if (j + 1 >= tokens.length || !isNumberToken(tokens[j + 1]!)) return null;
    negative = true;
    j++;
  }
  for (; j < tokens.length; j++) {
    const raw = tokens[j]!;
    const d = digits(raw);
    const w = d ? undefined : numberWord(raw);
    if (!d && !w) break;
    any = true;
    if (d || w?.kind === "unit" || w?.kind === "fraction") {
      if (lastWasValue) ambiguous = true; // two numbers side by side: "chhe saat", "20 6"
      let value = d ? d.hundredths : w!.kind === "unit" ? w!.value * 100 : (w as { hundredths: number }).hundredths;
      if (d?.precision) precision = true;
      if (prefix !== null) {
        if (w?.kind === "fraction") ambiguous = true;
        value += prefix;
        prefix = null;
      }
      current += value;
      lastWasValue = true;
      lastScale = null;
      continue;
    }
    if (w!.kind === "prefix") {
      if (prefix !== null || lastWasValue) ambiguous = true;
      prefix = w!.hundredths;
      continue;
    }
    if (w!.kind === "confusable") {
      ambiguous = true;
      lastWasValue = true;
      continue;
    }
    // A scale word: sau, hazaar, laakh, karod.
    const scale = w!.value;
    if (lastScale !== null && scale <= lastScale) ambiguous = true;
    let base = current === 0 ? 100 : current; // "sau" alone is 100
    if (prefix !== null && current === 0) { base = 100 + prefix; prefix = null; } // "sawa sau" = 125
    if (scale === 100) current = base * 100;
    else { total += base * scale; current = 0; }
    lastWasValue = false;
    lastScale = scale;
  }
  if (!any) return null;
  if (prefix !== null) ambiguous = true; // "sawa" with nothing after it
  const hundredths = total + current;
  return {
    phrase: {
      hundredths, fractional: hundredths % 100 !== 0, precision, ambiguous,
      unsafe: negative || !Number.isSafeInteger(hundredths),
    },
    next: j,
    endsOnScale: lastScale !== null,
  };
}

/** Splits the tokens into segments: the words before the first number, then each number with its words. */
export function segments(tokens: readonly string[]): Segment[] {
  const out: { number: NumberPhrase | null; tags: Tag[]; words: string[] }[] = [{ number: null, tags: [], words: [] }];
  let i = 0;
  while (i < tokens.length) {
    const read = readNumber(tokens, i);
    if (read) {
      // "ek sau chhiyaasi", "bees XYZ rupaye": an unknown word right after the number may be
      // part of it, so the number is not trusted ("ek sau" alone would be 100, not 186).
      const after = tokens[read.next];
      const unknownAfter = after !== undefined && after !== "|" && tag(after) === undefined;
      const unitNext = unknownAfter && ["PIECE", "RUPEE", "PAISA"].includes(tag(tokens[read.next + 1] ?? "") ?? "");
      const cutShort = unknownAfter && (read.endsOnScale || unitNext);
      out.push({ number: cutShort ? { ...read.phrase, ambiguous: true } : read.phrase, tags: [], words: [] });
      i = read.next;
      continue;
    }
    const seg = out[out.length - 1]!;
    const t = tag(tokens[i]!);
    if (t) seg.tags.push(t);
    seg.words.push(tokens[i]!);
    i++;
  }
  return out;
}
