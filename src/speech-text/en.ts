// Lane B replies in English, for the English screen language (the design's हिं / EN toggle).
// Same rules as the Hindi text in ./index.ts: figures come in as given (money in paise), nothing
// is calculated here, and a missing figure is left out rather than invented. Never throws.
import type { ReplyId, ReplyValues } from "../contract";

const RATE_RECHECK_THRESHOLD_PAISE = 10_000;

function count(values: ReplyValues, key: string): number | undefined {
  const v = values[key];
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : undefined;
}

/** ₹6, ₹6.50, ₹1,20,000: the same figures the screen shows. */
export function rupeesEn(paise: number): string {
  const whole = Math.floor(paise / 100), part = paise % 100;
  return `₹${whole.toLocaleString("en-IN")}${part ? `.${String(part).padStart(2, "0")}` : ""}`;
}

function batchName(values: ReplyValues): string {
  const id = values.batchId;
  const text = typeof id === "number" ? String(id) : typeof id === "string" ? id.trim() : "";
  return /^\d+$/.test(text) ? `Batch ${text}` : "This batch";
}

const pcs = (n: number) => `${n} ${n === 1 ? "piece" : "pieces"}`;

function sentences(...parts: (string | null | undefined)[]): string {
  return parts.filter((p): p is string => typeof p === "string" && p !== "").join(" ");
}

function remaining(values: ReplyValues, lead: string): string {
  const r = count(values, "remainingPaise");
  if (r === undefined) return "The amount due can't be told for sure yet.";
  return r === 0 ? `${lead}nothing is due.` : `${lead}${rupeesEn(r)} is due.`;
}

function figures(values: ReplyValues, withRate = true): string {
  const parts: string[] = [];
  const n = count(values, "pieces"), rate = count(values, "ratePaise"), got = count(values, "receivedPaise");
  if (n !== undefined) parts.push(pcs(n));
  if (withRate && rate !== undefined) parts.push(`${rupeesEn(rate)} each`);
  if (got !== undefined) parts.push(got === 0 ? "nothing received" : `${rupeesEn(got)} received`);
  return parts.join(", ");
}

function rejectedNote(values: ReplyValues): string | null {
  const n = count(values, "rejectedCount");
  return n === undefined || n === 0 ? null : `${pcs(n)} recorded as rejected; no money was deducted for them.`;
}

function confirmQuestion(values: ReplyValues): string {
  const rate = count(values, "ratePaise");
  return rate !== undefined && rate > RATE_RECHECK_THRESHOLD_PAISE ? "The rate is more than ₹100 a piece. Is that right?" : "Is that right?";
}

function readback(v: ReplyValues): string {
  const batch = batchName(v);
  switch (v.kind) {
    case "correct_rate": {
      const rate = count(v, "ratePaise");
      return sentences(rate === undefined ? `${batch}: the rate is changing.` : `${batch}: new rate ${rupeesEn(rate)} a piece.`,
        figures(v, false) ? `${figures(v, false)}.` : null, remaining(v, "Now "), confirmQuestion(v));
    }
    case "add_payment": {
      const delta = count(v, "deltaPaise"), got = count(v, "receivedPaise");
      return sentences(delta === undefined ? null : `${rupeesEn(delta)} more received on ${batch.toLowerCase()}.`,
        got === undefined ? null : `${rupeesEn(got)} received in total.`, remaining(v, "Now "), "Is that right?");
    }
    case "set_rejected": {
      const n = count(v, "rejectedCount");
      return sentences(n === undefined ? `${batch}: the rejected pieces are changing.` : n === 0 ? `${batch}: no pieces rejected.` : `${batch}: ${pcs(n)} rejected.`,
        "No money is deducted for them.", remaining(v, "Still "), "Is that right?");
    }
    default:
      return sentences(`You said: ${figures(v)}.`, rejectedNote(v), remaining(v, "By your account "), confirmQuestion(v));
  }
}

const QUESTIONS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  pieces: { missing: "How many pieces did you hand over?", ambiguous: "The piece count wasn't clear. Say one number of pieces.", invalid: "Pieces must be whole. Say again how many you handed over." },
  ratePaise: { missing: "How many rupees per piece?", ambiguous: "The rate wasn't clear. Say one rate per piece.", invalid: "That rate doesn't look right. Say the rate per piece again." },
  receivedPaise: { missing: "Did you receive any money? If not, say 'kuch nahi'.", ambiguous: "The amount received wasn't clear. Say one amount.", invalid: "That amount doesn't look right. Say again how much you received." },
  rejectedCount: { missing: "How many pieces were rejected?", ambiguous: "The rejected count wasn't clear. Say one number.", invalid: "Rejected pieces must be whole and not more than the total. Say it again." },
  batch: { missing: "Which batch? Pick it on screen, say its number, or say 'the second one'.", ambiguous: "That number matches more than one batch. Pick the batch on screen.", invalid: "No batch has that number. Pick a batch on screen, or say it again with the right number." },
};
const WHAT_TO_CHANGE = "What should change: pieces, rate or money received?";

function clarify(v: ReplyValues): string {
  const field = typeof v.field === "string" ? v.field : "", reason = typeof v.reason === "string" ? v.reason : "missing";
  if (field === "correction_field") return WHAT_TO_CHANGE;
  const byReason = Object.hasOwn(QUESTIONS, field) ? QUESTIONS[field] : undefined;
  return (byReason && Object.hasOwn(byReason, reason) ? byReason[reason] : byReason?.missing) ?? "Sorry, please say that again.";
}

const BASIS: Readonly<Record<string, string>> = {
  dozen: "Rates per dozen aren't recorded yet. Say the rate for one piece.",
  per_100: "Rates per hundred pieces aren't recorded yet. Say the rate for one piece.",
  unknown: "It wasn't clear how many pieces that rate is for. Say the rate for one piece.",
};

function totalOwed(v: ReplyValues): string {
  if (v.status === "unreadable") return "The records couldn't be read, so the total due can't be told now.";
  if (v.status === "too_large") return "The total is too large to add up exactly.";
  const n = count(v, "batchCount"), total = count(v, "totalPaise"), skipped = count(v, "skippedCount") ?? 0;
  if (v.status !== "ok" || n === undefined || total === undefined) return "The total due can't be told for sure yet.";
  const left = skipped === 0 ? null : skipped === 1 ? "One record couldn't be added; it isn't included." : `${skipped} records couldn't be added; they aren't included.`;
  if (n === 0) return sentences(skipped === 0 ? "No batch is saved yet." : "No batch could be added.", left);
  const batches = n === 1 ? "1 batch" : `${n} batches`;
  return sentences(total === 0 ? `Across ${batches}, nothing is due.` : `Across ${batches}, ${rupeesEn(total)} is due in total.`, left);
}

/** The English text for a reply. Never throws: an unknown ID or missing figure gets safe text. */
export function formatReplyEn(replyId: ReplyId, values: ReplyValues): string {
  const v: ReplyValues = values ?? {};
  switch (replyId) {
    case "intro": return "Hello. Press the button and say how many pieces you handed over, the rate per piece, and how much you received.";
    case "replay_offer": return "To hear it again, say 'phir se sunao'.";
    case "readback": return readback(v);
    case "clarify_field": return clarify(v);
    case "unsupported_rate_basis": return typeof v.basis === "string" && Object.hasOwn(BASIS, v.basis) ? BASIS[v.basis]! : BASIS.unknown!;
    case "incoming_or_handed_over": return "Did you hand these pieces over, or did they come to you?";
    case "incoming_not_supported": return "Only pieces you handed over are recorded as a batch. No batch was made from the pieces that came in.";
    case "not_understood": return "Sorry, I didn't understand. Please say it again.";
    case "saved": return count(v, "remainingPaise") === undefined ? "Saved." : sentences("Saved.", remaining(v, `${batchName(v)}: `));
    case "save_failed": return "Not saved. Your entry is only on the screen for now.";
    case "unverified": return `Not sure. Checking whether the change to ${batchName(v).toLowerCase()} was saved.`;
    case "conflict": return `${batchName(v)} changed meanwhile, so this change wasn't saved. Check it and say it again.`;
    case "query_balance": {
      const head = figures(v);
      return sentences(head ? `${batchName(v)}: ${head}.` : `${batchName(v)}.`, rejectedNote(v), remaining(v, ""));
    }
    case "explain_gross": {
      const n = count(v, "pieces"), rate = count(v, "ratePaise"), gross = count(v, "grossPaise");
      const head = [n === undefined ? null : pcs(n), rate === undefined ? null : `${rupeesEn(rate)} each`].filter(Boolean).join(", ");
      if (gross === undefined) return head ? `${head}. The total isn't certain.` : "The total isn't certain.";
      return head ? `${head}: ${rupeesEn(gross)}.` : `Total ${rupeesEn(gross)}.`;
    }
    case "explain_received": {
      const got = count(v, "receivedPaise");
      return got === undefined ? "The amount received isn't certain." : got === 0 ? "You said nothing was received." : `You said ${rupeesEn(got)} was received.`;
    }
    case "explain_remaining": return remaining(v, "");
    case "rejected_count": return rejectedNote(v) ?? "No pieces are recorded as rejected.";
    case "cancelled": return "Nothing was saved.";
    case "unreadable_record": return v.status === "missing" ? `${batchName(v)} wasn't found.` : `${batchName(v)} couldn't be read, so its account can't be told.`;
    case "voice_unavailable": return "Voice wasn't picked up. Type the numbers with the keypad.";
    case "tts_unavailable": return "No voice is available to read aloud. Read the reply on screen.";
    case "total_owed": return totalOwed(v);
    default: return "Sorry, I didn't understand. Please say it again.";
  }
}
