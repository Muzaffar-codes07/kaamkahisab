// Lane B parser (Tuhin): what she said → one ParseResult. Pure: no clock, speech, storage,
// consent, totals or batch choice (src/contract.ts). Anything unclear becomes a question, never
// a guess: no rounding, no clamping, no invented zero, and a named batch comes back as digits.
import type { BatchTarget, ClarificationField, DraftFields, ParseContext, ParseResult } from "../contract";
import { classify, type Classified, type Field, type Item } from "./classify";
import { tag, type Tag } from "./lexicon";
import { isNumberToken, segments, tokenize, type NumberPhrase } from "./read";

const COUNT_FIELDS: readonly Field[] = ["pieces", "rejectedCount"];
const CREATE_ORDER: readonly Field[] = ["pieces", "ratePaise", "receivedPaise"];
const MONEY_FIELDS: readonly Field[] = ["ratePaise", "receivedPaise"];

type Reason = "missing" | "ambiguous" | "invalid";
type Checked = { readonly ok: true; readonly value: number } | { readonly ok: false; readonly reason: Reason };

function isField(f: ClarificationField | null): f is Field {
  return f === "pieces" || f === "rejectedCount" || f === "ratePaise" || f === "receivedPaise";
}

function clarify(field: ClarificationField, reason: Reason, fields: DraftFields): ParseResult {
  return { kind: "clarify", field, reason, fields };
}

/** A number checked for one field: counts must be whole; money needs at most two decimals. */
function check(field: Field, n: NumberPhrase): Checked {
  if (n.ambiguous) return { ok: false, reason: "ambiguous" };
  if (n.unsafe || n.precision) return { ok: false, reason: "invalid" };
  if (COUNT_FIELDS.includes(field)) return n.fractional ? { ok: false, reason: "invalid" } : { ok: true, value: n.hundredths / 100 };
  return { ok: true, value: n.hundredths };
}

function hasValues(draft: DraftFields): boolean {
  return Object.values(draft).some((v) => v !== undefined);
}

// ── Whole-utterance commands ────────────────────────────────────────────────

function command(tokens: readonly string[], tags: readonly (Tag | undefined)[], ctx: ParseContext): ParseResult | null {
  const content = tokens.map((w, i) => ({ w, t: tags[i] })).filter((x) => x.t !== "FILLER_OK" && x.w !== "|");
  const rehne = content.findIndex((x) => x.t === "REHNE");
  const after = rehne >= 0 ? content[rehne + 1] : undefined;
  const isDo = (w: string) => w === "do" || w === "दो";
  const isCancel = (after !== undefined && (isDo(after.w) || after.t === "DO_IMP")) || content.some((x) => x.t === "CANCEL");
  // "do"/"दो" in "rehne do" is a word here, not the number two.
  const numbers = content.filter((x, i) => isNumberToken(x.w) && !(isCancel && isDo(x.w) && i === rehne + 1));
  if (numbers.length > 0) return null;
  const any = (t: Tag) => content.some((x) => x.t === t);
  const negated = any("NAHI");
  // "rehne do": the workflow settles a pending save first. "cancel nahi" / "rehne do nahi" must
  // keep the draft, so any "nahi" with a cancel word is not understood rather than a cancel.
  if (isCancel) return negated ? { kind: "not_understood" } : { kind: "cancel" };
  const only = (...allowed: Tag[]) => content.length > 0 && content.every((x) => x.t !== undefined && allowed.includes(x.t));
  if (only("HAAN", "SAHI") && !negated) return { kind: "confirm" };
  if (only("HAAN", "SAHI", "NAHI") && negated && any("HAAN")) {
    return { kind: "not_understood" }; // "haan nahi" is mixed input, never a confirmation
  }
  if (any("REPEAT") || ((any("PHIR") || any("DOBARA")) && (any("SUNAO") || any("BOLO")) && !any("HISAAB"))) return { kind: "replay" };
  const negativeFeedback = content.length > 0
    && content.some((x) => x.t === "NAHI" || x.t === "GALAT")
    && content.every((x) => x.t === "NAHI" || x.t === "GALAT" || x.t === "SAHI" || x.t === "FILLER_OK");
  if (ctx.state === "AWAITING_CONFIRM" && negativeFeedback) {
    return clarify("correction_field", "ambiguous", ctx.draft);
  }
  if (only("NAHI")) {
    // "Kuch paise mile?" is answered by "nahi" as nothing received; anywhere else it is unclear.
    return ctx.requestedField === "receivedPaise"
      ? { kind: "draft", intent: "create", fields: { receivedPaise: 0 }, target: null }
      : { kind: "not_understood" };
  }
  return null;
}

/** "Is batch ka kitna baaki hai", "hisaab sunao" → query; "hisaab samjhao" → explain;
 * "kul kitna baaki", "sab milakar kitna baaki" (no figure, no batch named) → query_total. */
function question(c: Classified): ParseResult | null {
  const t = c.allTags;
  if (t.includes("SAMJHAO")) return { kind: "explain", target: c.target };
  const asksBalance = (t.includes("KITNA") && t.includes("BAAKI")) || t.includes("BALANCE")
    || (t.includes("HISAAB") && t.includes("SUNAO"));
  const asksTotal = t.includes("TOTAL") && (t.includes("BAAKI") || t.includes("BALANCE") || (t.includes("HISAAB") && t.includes("SUNAO")));
  // A figure or a named batch means something else ("kul chaalis mile", "batch do ka kul baaki").
  if (asksTotal && c.items.length === 0 && c.target === null && c.correction === null) return { kind: "query_total" };
  return asksBalance ? { kind: "query", target: c.target } : null;
}

// ── Corrections: "chhe nahi, saat rupaye" ───────────────────────────────────

/** The field being corrected: from the new value's own marker, else the old value matching one field. */
function correctionField(c: NonNullable<Classified["correction"]>, draft: DraftFields): Field | null {
  const role = c.to.role;
  if (role === "pieces" || role === "rejectedCount" || role === "ratePaise" || role === "receivedPaise") return role;
  if (role !== "bare" && role !== "bareMoney") return null;
  const from = c.from;
  // An unclear old value ("saath": 60 or "with") can't pick a field (it reads as 0).
  if (from !== null && (from.ambiguous || from.unsafe || from.precision)) return null;
  const candidates = (role === "bareMoney" ? MONEY_FIELDS : [...COUNT_FIELDS, ...MONEY_FIELDS]).filter((f) => {
    const current = draft[f];
    if (current === undefined) return false;
    if (from === null) return role === "bareMoney";
    // Compared as the same unit: counts in pieces, money in paise (hundredths are paise).
    return COUNT_FIELDS.includes(f) ? from.hundredths === current * 100 : from.hundredths === current;
  });
  return candidates.length === 1 ? candidates[0]! : null;
}

function correction(c: Classified, ctx: ParseContext): ParseResult {
  const corr = c.correction!;
  const field = correctionField(corr, ctx.draft);
  // The question carries the open draft: a clarify outside an asked question replaces it.
  if (field === null) return clarify("correction_field", "ambiguous", ctx.draft);
  const checked = check(field, corr.to.n);
  if (!checked.ok) return clarify(field, checked.reason, ctx.draft);
  return { kind: "draft", intent: "correct", fields: { [field]: checked.value }, target: c.target };
}

// ── Fields ──────────────────────────────────────────────────────────────────

type Built = { readonly ok: true; readonly fields: DraftFields } | { readonly ok: false; readonly result: ParseResult };
const FIELD_ROLES: readonly string[] = ["pieces", "rejectedCount", "ratePaise", "receivedPaise"];

/** One value per field; two different values for a field, or a bad value, become a question. */
function build(items: readonly Item[], extra: Partial<Record<Field, NumberPhrase[]>> = {}): Built {
  const byField = new Map<Field, NumberPhrase[]>();
  const add = (f: Field, n: NumberPhrase) => byField.set(f, [...(byField.get(f) ?? []), n]);
  for (const it of items) if (FIELD_ROLES.includes(it.role)) add(it.role as Field, it.n);
  for (const [f, list] of Object.entries(extra) as [Field, NumberPhrase[]][]) for (const n of list) add(f, n);
  const fields: Record<string, number> = {};
  const problems: [Field, Reason][] = [];
  for (const [f, list] of byField) {
    const checked = list.map((n) => check(f, n));
    const bad = checked.find((x): x is Extract<Checked, { ok: false }> => !x.ok);
    if (bad) { problems.push([f, bad.reason]); continue; }
    const values = [...new Set(checked.map((x) => (x as { value: number }).value))];
    if (values.length > 1) problems.push([f, "ambiguous"]); // "chhe ya saat" (P10)
    else fields[f] = values[0]!;
  }
  if (problems.length > 0) {
    const [f, reason] = problems[0]!;
    return { ok: false, result: clarify(f, reason, fields) };
  }
  return { ok: true, fields };
}

const ZERO: NumberPhrase = { hundredths: 0, fractional: false, precision: false, ambiguous: false, unsafe: false };

/** Parses what she said, in the workflow's current context, into one ParseResult. */
export function parse(words: string, context: ParseContext): ParseResult {
  return withoutAskedValue(carryOpenDraft(decide(words, context), context, words));
}

/** Outside an asked question, the workflow may replace the open create draft with a clarify's or
 * unsupported basis's fields (onParsed → mergeCreateDraft). When she is editing that draft, carry
 * it, so a question about one value never wipes the others. A new handover is never carried. */
function carryOpenDraft(result: ParseResult, context: ParseContext, words: string): ParseResult {
  if (!editingDraft(context, words)) return result;
  if (result.kind === "clarify" || result.kind === "incoming_or_handed_over") {
    return { ...result, fields: { ...context.draft, ...result.fields } };
  }
  if (result.kind === "unsupported_rate_basis") {
    const { ratePaise: _rate, ...kept } = context.draft;
    return { ...result, fields: { ...kept, ...result.fields } };
  }
  return result;
}

/** A question about a value never sends that value back: an old figure must not stay in the
 * draft (or be read back) while it is being asked again. */
function withoutAskedValue(result: ParseResult): ParseResult {
  if (result.kind !== "clarify" || !isField(result.field) || !(result.field in result.fields)) return result;
  const { [result.field]: _asked, ...rest } = result.fields;
  return { ...result, fields: rest };
}

/** True when there is an open draft and this utterance edits it rather than answering or starting anew. */
function editingDraft(context: ParseContext, words: string): boolean {
  if (context.requestedField !== null || !hasValues(context.draft)) return false;
  const tokens = tokenize(typeof words === "string" ? words : "");
  return !classify(segments(tokens), false).newHandover;
}

/** Ordinal selection is only meaningful after the workflow explicitly asked which batch. */
function secondBatchReference(tokens: readonly string[]): string | null {
  const content = tokens.filter((word) => word !== "|" && tag(word) !== "FILLER_OK" && tag(word) !== "BATCH");
  return content.length === 1 && ["dusra", "doosra", "dusri", "doosri", "dusre", "doosre", "second", "दूसरा", "दूसरी", "दूसरे"]
    .includes(content[0]!) ? "@ordinal:2" : null;
}

function decide(words: string, context: ParseContext): ParseResult {
  const requested = context.requestedField;
  const tokens = tokenize(typeof words === "string" ? words : "");
  if (tokens.every((t) => t === "|")) {
    // Silence is never an answer: ask the same question again (P07).
    return isField(requested) || requested === "correction_field" ? clarify(requested, "missing", {}) : { kind: "not_understood" };
  }
  if (requested === "batch") {
    const ordinal = secondBatchReference(tokens);
    if (ordinal !== null) return { kind: "query", target: { kind: "spoken", reference: ordinal } };
  }
  const cmd = command(tokens, tokens.map((t) => tag(t)), context);
  if (cmd) return cmd;

  const c = classify(segments(tokens), requested === "receivedPaise");
  // An unclear named batch: ask which, before any intent can act on a wrong or fallback batch.
  if (c.targetUnclear) return clarify("batch", "ambiguous", {});
  const q = question(c);
  if (q) return q;

  const answering = isField(requested);
  const target: BatchTarget | null = c.target;
  // The workflow keeps the pending query/amend intent; this query result carries only the spoken
  // selection through the frozen ParseResult union. Lane A resumes the saved intent on that target.
  if (requested === "batch" && target !== null) return { kind: "query", target };
  if (c.correction && hasValues(context.draft)) {
    // "chhe nahi saat, chaalis nahi pachaas": one change at a time, never a silent drop.
    if (c.items.length > 0) return clarify("correction_field", "ambiguous", context.draft);
    return correction(c, context);
  }
  const items: Item[] = c.correction ? [...c.items, c.correction.to] : [...c.items];

  const creates = items.some((i) => i.role === "pieces" || i.role === "ratePaise");
  const rejected = items.filter((i) => i.role === "rejectedCount");
  // A rejected count with another number but no new batch (e.g. plus a payment): one change at a
  // time, nothing dropped. Inside a new batch's sentence it is just one of its values.
  if (rejected.length > 0 && !creates && items.some((i) => i.role !== "rejectedCount")) return { kind: "not_understood" };
  if (rejected.length > 0 && !creates) {
    const built = build(rejected);
    if (!built.ok) return built.result;
    return { kind: "set_rejected", rejectedCount: built.fields.rejectedCount!, target };
  }
  const incoming = items.filter((i) => i.role === "incoming");
  if (incoming.length > 0) {
    // "Bees piece aaye/mile": came in or handed over? Incoming pieces never become earnings (P11, P12).
    // The other values she gave are kept for after the question, never dropped.
    const others = items.filter((i) => i.role !== "incoming" && i.role !== "delta" && i.role !== "bare" && i.role !== "bareMoney");
    const built = build([...incoming.map((i) => ({ role: "pieces" as const, n: i.n })), ...others]);
    return built.ok ? { kind: "incoming_or_handed_over", fields: built.fields } : built.result;
  }
  const deltas = items.filter((i) => i.role === "delta");
  // An extra payment plus a rate change, with no piece count ("batch teen mein pachaas rupaye aur
  // mile, saat rupaye har piece"), is two amendments. The contract carries one, so neither half
  // is prepared. A full new-batch sentence (with pieces) still treats "aur mile" as received.
  const hasPieces = items.some((i) => i.role === "pieces");
  if (deltas.length > 0 && !hasPieces && items.some((i) => i.role === "ratePaise")) return { kind: "not_understood" };
  if (deltas.length > 0 && !creates) {
    // "aur chaalis rupaye mile" while a new batch is being read back: an edit of that draft or a
    // payment to a saved batch? Without a named batch, ask rather than guess.
    if (target === null && requested === null && hasValues(context.draft)) {
      return clarify("correction_field", "ambiguous", context.draft);
    }
    // An extra payment is one operation: another amount, a bare number or a second payment in the
    // same utterance can't be represented, so nothing is prepared.
    if (deltas.length > 1 || c.zeroReceived || items.some((i) => i.role !== "delta")) return { kind: "not_understood" };
    const built = build(deltas.map((i) => ({ role: "receivedPaise" as const, n: i.n })));
    if (!built.ok) return built.result;
    return { kind: "add_payment", deltaPaise: built.fields.receivedPaise!, target };
  }

  const extra: Partial<Record<Field, NumberPhrase[]>> = {};
  const leftover: NumberPhrase[] = [];
  for (const it of items) {
    if (it.role === "delta") (extra.receivedPaise ??= []).push(it.n);
    else if (it.role === "bare" && answering) (extra[requested] ??= []).push(it.n);
    else if (it.role === "bareMoney" && answering && MONEY_FIELDS.includes(requested)) (extra[requested] ??= []).push(it.n);
    else if (it.role === "bare" || it.role === "bareMoney") leftover.push(it.n);
  }
  if (c.zeroReceived) (extra.receivedPaise ??= []).push(ZERO);
  const built = build(items, extra);
  if (!built.ok) return built.result;
  const fields = built.fields;

  if (c.basis !== null) {
    // Per dozen / per hundred never becomes a per-piece rate (P15–P18).
    const { ratePaise: _rate, ...rest } = fields;
    return { kind: "unsupported_rate_basis", basis: c.basis, fields: rest };
  }
  if (leftover.length > 0) {
    // A bare number answers "which batch?". Lane A uses its saved intent and resolves this ID.
    if (requested === "batch" && leftover.length === 1) {
      const n = leftover[0]!;
      if (!n.fractional && !n.ambiguous && !n.unsafe && !n.precision) {
        return { kind: "query", target: { kind: "spoken", reference: String(n.hundredths / 100) } };
      }
    }
    if (requested === "batch" && Object.keys(fields).length === 0) return { kind: "not_understood" };
    // Asked "which value?": an unmarked number still doesn't say which, so ask again.
    if (requested === "correction_field") return clarify("correction_field", "ambiguous", context.draft);
    // Editing an open draft: a number with no marker could belong to any field, so ask which.
    if (requested === null && hasValues(context.draft) && !c.newHandover) return clarify("correction_field", "ambiguous", fields);
    // A number with nothing saying what it is: ask, never drop it silently.
    const missing = CREATE_ORDER.find((f) => fields[f] === undefined);
    return missing ? clarify(missing, "ambiguous", fields) : { kind: "not_understood" };
  }

  const empty = Object.keys(fields).length === 0;
  if (empty && requested === "pieces") {
    // The answer to "Ye piece aapne wapas diye, ya aapko mile?"
    if (c.allTags.includes("GAVE")) return { kind: "draft", intent: "create", fields: {}, target: null };
    if (c.allTags.some((t) => t === "CAME" || t === "GOT" || t === "INCOMING_ME")) return { kind: "incoming_not_supported" };
  }
  // One change at a time. The workflow applies only one field of an amendment, so a follow-up or
  // answer carrying several values would be half-applied ("saat rupaye har piece, do piece reject
  // hue" on an open amendment). Ask again and keep the open draft. A new handover sentence
  // ("bees piece diye, ...") is a whole new batch and is not limited.
  const several = Object.keys(fields).length > 1;
  if (requested === "correction_field") {
    if (empty) return clarify("correction_field", "missing", context.draft);
    if (several) return clarify("correction_field", "ambiguous", context.draft);
    return { kind: "draft", intent: "correct", fields, target };
  }
  if (answering) {
    if (empty) return clarify(requested, "missing", {});
    if (!c.newHandover && Object.keys(fields).some((f) => f !== requested)) return clarify(requested, "ambiguous", context.draft);
    return { kind: "draft", intent: "create", fields, target: null };
  }
  if (empty) return { kind: "not_understood" };
  // "Batch teen ka rate saat rupaye": a change to a named saved batch; the workflow resolves it.
  if (target !== null && !c.newHandover) {
    // A saved batch changes one thing at a time (the workflow applies only the rate of a
    // correction); several values for a named batch must not be half-applied.
    if (Object.keys(fields).length > 1) return { kind: "not_understood" };
    return { kind: "draft", intent: "correct", fields, target };
  }
  // "Rate saat rupaye" with a saved batch selected and no draft: a rate change on that batch.
  const rateOnly = Object.keys(fields).length === 1 && fields.ratePaise !== undefined;
  if (context.selectedBatchId !== null && !hasValues(context.draft) && rateOnly && !c.newHandover) {
    return { kind: "draft", intent: "correct", fields, target: null };
  }
  // With a draft open, a partial statement edits it; "N piece diye" starts a new batch.
  if (hasValues(context.draft) && !c.newHandover) {
    if (several) return clarify("correction_field", "ambiguous", context.draft);
    return { kind: "draft", intent: "correct", fields, target };
  }
  const missing = CREATE_ORDER.find((f) => fields[f] === undefined);
  if (missing) return clarify(missing, "missing", fields); // P05: never assume nothing was received
  return { kind: "draft", intent: "create", fields, target: null };
}
