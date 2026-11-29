// Lane B parser: gives each number in the utterance a meaning from the marker words around it.
import type { BatchTarget } from "../contract";
import type { Tag } from "./lexicon";
import type { NumberPhrase, Segment } from "./read";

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
  return last === "RATE" || (has(prev, "PER") && has(prev, "PIECE") && !has(prev, "GAVE"));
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
        number: { ...prev.number!, hundredths: sum, fractional: sum % 100 !== 0, precision: prev.number!.precision || paise.precision,
          ambiguous: prev.number!.ambiguous || paise.ambiguous },
        tags: ["RUPEE", ...seg.tags.filter((t) => t !== "PAISA")], words: [...prev.words, ...seg.words],
      };
    } else {
      out.push({ ...seg, number: paise, tags: ["RUPEE", ...seg.tags.filter((t) => t !== "PAISA")] });
    }
  }
  return out;
}

export function classify(raw: readonly Segment[], receiptAsked: boolean): Classified {
  const segs = withPaise(raw);
  const items: Item[] = [];
  let target: BatchTarget | null = null;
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
      const whole = !n.fractional && !n.ambiguous && !n.unsafe && !n.precision;
      if (whole && target === null) target = { kind: "spoken", reference: String(n.hundredths / 100) };
      continue;
    }
    const { own, rest } = splitOwn(seg.tags);
    if (zeroClause(rest, receiptAsked)) zeroReceived = true;
    let role: Role;
    if (has(own, "PIECE") && !isMoney(own)) {
      if (has(own, "REJECT")) role = "rejectedCount";
      else if (has(own, "KE") && next?.number && isMoney(splitOwn(next.tags).own)) {
        // "sau piece ke chhe rupaye": a rate for N pieces.
        const b = n.fractional || n.ambiguous ? "unknown" : basisOf(n.hundredths / 100);
        skip.add(i + 1);
        if (b === "per_piece") role = "ratePaise";
        else { basis = basis ?? b; continue; }
        items.push({ role, n: next.number });
        continue;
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
        if (aur >= 0 && got > aur) role = "delta";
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
    if (pendingFrom !== undefined) { correction = correction ?? { from: pendingFrom, to: item }; pendingFrom = undefined; continue; }
    if (rest[0] === "NAHI" && !zeroClause(rest, receiptAsked) && i + 1 < segs.length) { pendingFrom = n; continue; }
    items.push(item);
  }
  const allTags = segs.flatMap((s) => s.tags);
  return { items, target, basis, zeroReceived, newHandover, correction, allTags };
}
