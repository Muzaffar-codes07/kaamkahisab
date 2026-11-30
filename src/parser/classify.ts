// Lane B parser: gives each number in the utterance a meaning from the marker words around it.
import type { BatchTarget } from "../contract";
import { tag, type Tag } from "./lexicon";
import { isNumberToken, type NumberPhrase, type Segment } from "./read";

export type Field = "pieces" | "rejectedCount" | "ratePaise" | "receivedPaise";
export type Basis = "dozen" | "per_100" | "unknown";
export type Role = Field | "delta" | "incoming" | "bare" | "bareMoney";

export interface Item {
  readonly role: Role;
  readonly n: NumberPhrase;
}

export interface Classified {
  readonly items: readonly Item[];
  readonly target: BatchTarget | null;
  /** A batch was named but unclearly: a bad number, "ya" at the reference, or two different references. */
  readonly targetUnclear: boolean;
  readonly basis: Basis | null;
  readonly zeroReceived: boolean;
  readonly newHandover: boolean; // "N piece diye": a fresh batch, not an edit of the open draft
  /** "X nahi, Y": X is the value being replaced (null for "nahi, Y"), Y the new one. */
  readonly correction: { readonly from: NumberPhrase | null; readonly to: Item } | null;
  readonly allTags: readonly Tag[];
}

const has = (tags: readonly Tag[], t: Tag): boolean => tags.includes(t);

/** The words that describe this number: up to "kuch"/"nahi", which start a new clause. */
function splitOwn(tags: readonly Tag[]): { own: Tag[]; rest: Tag[] } {
  const cut = tags.findIndex((t) => t === "KUCH" || t === "NAHI");
  return cut < 0 ? { own: [...tags], rest: [] } : { own: tags.slice(0, cut), rest: tags.slice(cut) };
}

function isBatchRef(prevTags: readonly Tag[]): boolean {
  const last = prevTags[prevTags.length - 1];
  const beforeLast = prevTags[prevTags.length - 2];
  return last === "BATCH" || (last === "NUMBER" && beforeLast === "BATCH");
}

function basisOf(count: number): Basis | "per_piece" {
  if (count === 100) return "per_100";
  if (count === 1) return "per_piece";
  return count === 12 ? "dozen" : "unknown";
}

function isMoney(own: readonly Tag[]): boolean {
  const rupee = own.findIndex((t) => t === "RUPEE" || t === "PAISA");
  if (rupee < 0) return false;
  const piece = own.indexOf("PIECE");
  return piece < 0 || rupee < piece;
}

/** A rate marker just before this number: "rate chhe rupaye", "har piece ke chhe rupaye". */
function rateBefore(prev: readonly Tag[]): boolean {
  const last = prev[prev.length - 1];
  // Only the words after the previous clause's verb: "bees piece diye, har piece par chhe rupaye".
  const verb = Math.max(prev.lastIndexOf("GAVE"), prev.lastIndexOf("CAME"), prev.lastIndexOf("GOT"));
  const tail = prev.slice(verb + 1);
  return last === "RATE" || (has(tail, "PER") && has(tail, "PIECE"));
}

function zeroClause(tags: readonly Tag[], receiptAsked: boolean): boolean {
  if (!has(tags, "NAHI")) return false;
  return has(tags, "GOT") || (receiptAsked && has(tags, "KUCH"));
}

/** "do rupaye pachaas paise": paise right after bare rupees join them. Paise alone are paise. */
function withPaise(segs: readonly Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const seg of segs) {
    const prev = out[out.length - 1];
    const paiseOnly = seg.number !== null && has(seg.tags, "PAISA") && !has(seg.tags, "RUPEE");
    if (!paiseOnly) { out.push(seg); continue; }
    const n = seg.number!;
    const whole = n.hundredths % 100 === 0 && !n.fractional;
    const paise: NumberPhrase = { ...n, hundredths: whole ? n.hundredths / 100 : n.hundredths, precision: n.precision || !whole };
    const prevBareRupees = prev?.number && prev.tags.length === 1 && prev.tags[0] === "RUPEE";
    if (prev && prevBareRupees) {
      const sum = prev.number!.hundredths + paise.hundredths;
      out[out.length - 1] = {
        // Both parts' flags carry over: "6 rupaye -50 paise" must not become ₹6.50.
        number: { ...prev.number!, hundredths: sum, fractional: sum % 100 !== 0, precision: prev.number!.precision || paise.precision,
          ambiguous: prev.number!.ambiguous || paise.ambiguous,
          unsafe: prev.number!.unsafe || paise.unsafe || !Number.isSafeInteger(sum) },
        tags: ["RUPEE", ...seg.tags.filter((t) => t !== "PAISA")], words: [...prev.words, ...seg.words],
      };
    } else {
      out.push({ ...seg, number: paise, tags: ["RUPEE", ...seg.tags.filter((t) => t !== "PAISA")] });
    }
  }
  return out;
}

/** "saat ya aath rupaye": both numbers get the same meaning and are marked ambiguous (P10). */
function withAlternatives(segs: readonly Segment[]): Segment[] {
  const out = segs.map((s) => ({ ...s }));
  for (let i = out.length - 2; i >= 1; i--) {
    const seg = out[i]!;
    const next = out[i + 1]!;
    if (!seg.number || !next.number || !seg.tags.includes("YA")) continue;
    out[i + 1] = { ...next, number: { ...next.number, ambiguous: true } };
    out[i] = { ...seg, number: { ...seg.number, ambiguous: true }, tags: next.tags };
  }
  // "<word> या आठ" or "आठ या <word>": the other alternative is a word the parser doesn't know
  // (often a misheard number), so this number is one of two choices and is never picked alone.
  for (let i = 1; i < out.length; i++) {
    const seg = out[i]!;
    if (!seg.number || seg.number.ambiguous) continue;
    const before = out[i - 1]!;
    const lastWord = before.words[before.words.length - 1];
    const prevWord = before.words[before.words.length - 2];
    const yaBefore = lastWord !== undefined && tag(lastWord) === "YA" && (prevWord === undefined || !isNumberToken(prevWord));
    const yaAfter = seg.words[0] !== undefined && tag(seg.words[0]) === "YA" && !out[i + 1]?.number;
    if (yaBefore || yaAfter) out[i] = { ...seg, number: { ...seg.number, ambiguous: true } };
  }
  return out;
}

export function classify(raw: readonly Segment[], receiptAsked: boolean): Classified {
  const segs = withAlternatives(withPaise(raw));
  // A per-dozen or per-hundred word anywhere means no per-piece rate can be read (P15–P18),
  // whatever the word order: "darjan ke tees rupaye", "per dozen 30 rupees".
  const allRaw = segs.flatMap((s) => s.tags);
  let dozenCounts = 0; // "do darjan piece": darjan as a count, not a rate basis
  const items: Item[] = [];
  let target: BatchTarget | null = null;
  let targetUnclear = false;
  let basis: Basis | null = null;
  let zeroReceived = zeroClause(segs[0]!.tags, receiptAsked);
  let newHandover = false;
  let correction: Classified["correction"] = null;
  let pendingFrom: NumberPhrase | null | undefined; // set when "X nahi" waits for its Y
  const pre = segs[0]!.tags;
  if (has(pre, "NAHI") && !zeroReceived && segs.length > 1) pendingFrom = null; // "nahi, saat rupaye"
  const skip = new Set<number>();

  for (let i = 1; i < segs.length; i++) {
    if (skip.has(i)) continue;
    const seg = segs[i]!;
    const n = seg.number!;
    const prev = segs[i - 1]!.tags;
    const next = segs[i + 1];
    if (isBatchRef(prev)) {
      // A named batch must be exactly one clear number. Never fall back to the selection or
      // pick the first of two: "batch teen ya chaar", "batch minus chaar", "batch teen aur batch chaar".
      const clean = !n.fractional && !n.ambiguous && !n.unsafe && !n.precision && !has(seg.tags, "YA");
      const reference = String(n.hundredths / 100);
      if (!clean || (target?.kind === "spoken" && target.reference !== reference)) targetUnclear = true;
      else if (target === null) target = { kind: "spoken", reference };
      continue;
    }
    const { own, rest } = splitOwn(seg.tags);
    if (zeroClause(rest, receiptAsked)) zeroReceived = true;
    let role: Role;
    if (has(own, "PIECE") && !isMoney(own)) {
      const dozen = own.indexOf("DOZEN");
      if (dozen >= 0 && dozen < own.indexOf("PIECE")) {
        // "do darjan piece diye": a count in dozens. Ask the count rather than compute or guess.
        dozenCounts++;
        items.push({ role: "pieces", n: { ...n, ambiguous: true } });
        if (has(own, "GAVE")) newHandover = true;
        continue;
      }
      const perBefore = prev[prev.length - 1] === "PER";
      if (perBefore) {
        // "per 100 pieces 60 rupees", "har sau piece": N is the rate's basis, never a count.
        const b = n.fractional || n.ambiguous ? "unknown" : basisOf(n.hundredths / 100);
        if (b !== "per_piece") { basis = basis ?? b; continue; }
        // "har ek piece ke chhe rupaye": per one piece is an ordinary rate.
        if (next?.number && isMoney(splitOwn(next.tags).own)) { skip.add(i + 1); items.push({ role: "ratePaise", n: next.number }); }
        continue;
      }
      if (has(own, "REJECT")) role = "rejectedCount";
      else if (has(own, "KE") && !has(own, "GAVE") && !has(own, "PER") && next?.number && isMoney(splitOwn(next.tags).own)) {
        // "sau piece ke chhe rupaye": a rate for N pieces.
        const b = n.fractional || n.ambiguous ? "unknown" : basisOf(n.hundredths / 100);
        skip.add(i + 1);
        if (b === "per_piece") role = "ratePaise";
        else { basis = basis ?? b; continue; }
        items.push({ role, n: next.number });
        continue;
      } else if (own.indexOf("PER") >= 0 && own.indexOf("PER") < own.indexOf("PIECE") && !has(own, "GAVE")) {
        // "आठ हर पीस", or "आठ <misheard rupee word> हर पीस": an amount per piece, never a count.
        role = "ratePaise";
      } else if ((has(own, "CAME") || has(own, "GOT") || has(own, "INCOMING_ME")) && !has(own, "GAVE")) role = "incoming";
      else { role = "pieces"; if (has(own, "GAVE")) newHandover = true; }
    } else if (isMoney(own)) {
      if (has(own, "DOZEN")) { basis = basis ?? "dozen"; continue; }
      if (has(own, "HUNDRED")) { basis = basis ?? "per_100"; continue; }
      if (own[own.length - 1] === "PER" && next?.number && !isMoney(splitOwn(next.tags).own)) {
        // "chhe rupaye per sau": a rate for the next number of pieces.
        const m = next.number;
        const b = m.fractional || m.ambiguous ? "unknown" : basisOf(m.hundredths / 100);
        skip.add(i + 1);
        if (b !== "per_piece") { basis = basis ?? b; continue; }
        role = "ratePaise";
      } else {
        const aur = own.indexOf("AUR");
        const got = own.indexOf("GOT");
        const per = own.indexOf("PER"), piece = own.indexOf("PIECE");
        // "छह रुपये हर पीस, <unheard> रुपये मिले": "har piece" before "mile" makes this number the
        // rate. That "mile" belongs to an amount that wasn't heard, so the receipt is asked for,
        // never filled with the rate.
        if (per >= 0 && piece > per && got > piece) role = "ratePaise";
        // "pachaas rupaye aur mile", or "aur pachaas rupaye mile".
        else if ((aur >= 0 && got > aur) || (got >= 0 && prev[prev.length - 1] === "AUR")) role = "delta";
        else if (got >= 0) role = "receivedPaise";
        else if ((has(own, "PER") && has(own, "PIECE")) || has(own, "WALE") || rateBefore(prev)) role = "ratePaise";
        else role = "bareMoney";
      }
    } else if (has(own, "REJECT")) role = "rejectedCount";
    else if (has(own, "GAVE")) { role = "pieces"; newHandover = true; }
    else if (has(own, "CAME")) role = "incoming";
    else if (has(own, "GOT")) role = "receivedPaise";
    else if (rateBefore(prev)) role = "ratePaise";
    else role = "bare";

    const item: Item = { role, n };
    if (pendingFrom !== undefined) {
      // A second "X nahi Y" in one utterance is kept as an extra item, so the parser asks.
      if (correction) items.push(item);
      else correction = { from: pendingFrom, to: item };
      pendingFrom = undefined;
      continue;
    }
    if (rest[0] === "NAHI" && !zeroClause(rest, receiptAsked) && i + 1 < segs.length) { pendingFrom = n; continue; }
    items.push(item);
  }
  const allTags = segs.flatMap((s) => s.tags);
  const dozenBasis = allRaw.filter((t) => t === "DOZEN").length > dozenCounts;
  const globalBasis: Basis | null = dozenBasis ? "dozen" : allRaw.includes("HUNDRED") ? "per_100" : null;
  if (globalBasis !== null) {
    // Never keep a rate next to a basis word; other values (pieces, received) stay.
    const keep = items.filter((it) => it.role !== "ratePaise" && it.role !== "bareMoney");
    return { items: keep, target, targetUnclear, basis: basis ?? globalBasis, zeroReceived, newHandover, correction: null, allTags };
  }
  return { items, target, targetUnclear, basis, zeroReceived, newHandover, correction, allTags };
}
