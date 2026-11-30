// Lane B replies (Tuhin): the Hindi text for every reply. Pure text only: the workflow decides
// when to speak it and shows the same words as captions. Figures come in as given (money in
// paise, REPLY_VALUE_KEYS in src/workflow); nothing is calculated here, and a missing figure is
// left out rather than invented. Wording marked "agreed" comes from the PRD/TRD/Round 1 prompt;
// the rest is proposed wording for the team to check.
import type { ReplyId, ReplyValues } from "../contract";
import { hindiNumber } from "./hindi-numbers";

export { hindiNumber } from "./hindi-numbers";

/** A safe whole number ≥ 0 from the values, or undefined. Strings are not coerced. */
function count(values: ReplyValues, key: string): number | undefined {
  const v = values[key];
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : undefined;
}

// Lane-B advisory only: unusual rates get an explicit read-back question, never a cap.
const RATE_RECHECK_THRESHOLD_PAISE = 10_000;

function rateNeedsRecheck(ratePaise: number | undefined): boolean {
  return ratePaise !== undefined && Number.isSafeInteger(ratePaise) && ratePaise > RATE_RECHECK_THRESHOLD_PAISE;
}

/** Whole paise as spoken rupees: 600 → "छह रुपये", 150 → "डेढ़ रुपये", 12000 → "एक सौ बीस रुपये". */
export function rupees(paise: number): string {
  if (!Number.isSafeInteger(paise) || paise < 0) return `${paise} पैसे`;
  const r = Math.floor(paise / 100);
  const p = paise % 100;
  if (p === 0) return r === 1 ? "एक रुपया" : `${hindiNumber(r)} रुपये`;
  if (r === 0) return p === 1 ? "एक पैसा" : `${hindiNumber(p)} पैसे`;
  if (p === 50 && r === 1) return "डेढ़ रुपये";
  if (p === 50 && r === 2) return "ढाई रुपये";
  if (p === 50 && r < 100) return `साढ़े ${hindiNumber(r)} रुपये`;
  if (p === 25 && r === 1) return "सवा रुपया";
  if (p === 25 && r < 100) return `सवा ${hindiNumber(r)} रुपये`;
  if (p === 75 && r < 99) return `पौने ${hindiNumber(r + 1)} रुपये`;
  return `${hindiNumber(r)} रुपये ${p === 1 ? "एक पैसा" : `${hindiNumber(p)} पैसे`}`;
}

function pieces(n: number): string {
  return `${hindiNumber(n)} पीस`;
}

/** "बैच तीन" for a speakable ID; "यह बैच" when the ID is missing or not a number. */
function batchName(values: ReplyValues): string {
  const id = values.batchId;
  const text = typeof id === "number" ? String(id) : typeof id === "string" ? id.trim() : "";
  if (/^\d+$/.test(text)) {
    const words = hindiNumber(Number(text));
    if (words !== null) return `बैच ${words}`;
  }
  return "यह बैच";
}

function receivedClause(paise: number): string {
  if (paise === 0) return "कुछ नहीं मिला";
  const amount = rupees(paise);
  // "एक रुपया मिला", "सवा रुपया मिला", "एक पैसा मिला"; anything more takes "मिले".
  return amount === "एक रुपया" || amount === "सवा रुपया" || amount === "एक पैसा" ? `${amount} मिला` : `${amount} मिले`;
}

function remainingSentence(values: ReplyValues, lead: string): string {
  const remaining = count(values, "remainingPaise");
  if (remaining === undefined) return "बाकी रकम अभी पक्की नहीं बता सकते।";
  if (remaining === 0) return `${lead}कुछ बाकी नहीं।`;
  return `${lead}${rupees(remaining)} बाकी।`;
}

function rejectedNote(values: ReplyValues): string | null {
  const n = count(values, "rejectedCount");
  if (n === undefined || n === 0) return null;
  return `${pieces(n)} रिजेक्ट दर्ज हैं, इनसे पैसे नहीं कटे।`;
}

function readbackConfirmation(values: ReplyValues): string {
  const rate = count(values, "ratePaise");
  return rateNeedsRecheck(rate)
    ? "हर पीस का रेट सौ रुपये से ज़्यादा है। सही है?"
    : "सही है?";
}

/** "बीस पीस, छह रुपये हर पीस, चालीस रुपये मिले": only the figures that are present. */
function figuresClause(values: ReplyValues, withRate = true): string {
  const parts: string[] = [];
  const n = count(values, "pieces");
  const rate = count(values, "ratePaise");
  const received = count(values, "receivedPaise");
  if (n !== undefined) parts.push(pieces(n));
  if (withRate && rate !== undefined) parts.push(`${rupees(rate)} हर पीस`);
  if (received !== undefined) parts.push(receivedClause(received));
  return parts.join(", ");
}

function sentences(...parts: (string | null)[]): string {
  return parts.filter((p): p is string => p !== null && p !== "").join(" ");
}

function asSentence(clause: string): string | null {
  return clause === "" ? null : `${clause}।`;
}

function readback(values: ReplyValues): string {
  const batch = batchName(values);
  switch (values.kind) {
    case "correct_rate": {
      const rate = count(values, "ratePaise");
      return sentences(
        rate === undefined ? `${batch} का रेट बदलना है।` : `${batch} का नया रेट: ${rupees(rate)} हर पीस।`,
        asSentence(figuresClause(values, false)), remainingSentence(values, "अब "), readbackConfirmation(values),
      );
    }
    case "add_payment": {
      const delta = count(values, "deltaPaise");
      const received = count(values, "receivedPaise");
      return sentences(
        delta === undefined ? null : `${batch} में ${rupees(delta)} और मिले।`,
        received === undefined ? null : `कुल ${receivedClause(received)}।`,
        remainingSentence(values, "अब "), "सही है?",
      );
    }
    case "set_rejected": {
      const n = count(values, "rejectedCount");
      const what = n === undefined ? `${batch} में रिजेक्ट पीस बदलने हैं।`
        : n === 0 ? `${batch} में कोई पीस रिजेक्ट नहीं।` : `${batch} में ${pieces(n)} रिजेक्ट।`;
      return sentences(what, "इनसे पैसे नहीं कटेंगे।", remainingSentence(values, "अब भी "), "सही है?");
    }
    default:
      // A new batch (agreed): "Aapne bataya: bees piece, chhe rupaye har piece, chaalis rupaye
      // mile. Aapke hisaab se assi rupaye baaki. Sahi hai?"
      return sentences(
        `आपने बताया: ${figuresClause(values)}।`, rejectedNote(values),
        remainingSentence(values, "आपके हिसाब से "), readbackConfirmation(values),
      );
  }
}

const WHAT_TO_CHANGE = "क्या बदलना है: पीस, रेट या मिले पैसे?";

const FIELD_QUESTIONS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  pieces: {
    missing: "कितने पीस दिए?",
    ambiguous: "पीस की गिनती साफ़ नहीं सुनाई दी। कितने पीस दिए, एक संख्या बोलिए।",
    invalid: "पीस पूरे होने चाहिए। कितने पीस दिए, फिर से बोलिए।",
  },
  ratePaise: {
    missing: "हर पीस कितने रुपये का है?", // agreed (PRD US2)
    ambiguous: "रेट साफ़ नहीं सुनाई दिया। हर पीस का एक रेट बोलिए।",
    invalid: "यह रेट सही नहीं लगा। हर पीस का रेट रुपये और पैसे में फिर से बोलिए।",
  },
  receivedPaise: {
    missing: "कुछ पैसे मिले? नहीं तो 'कुछ नहीं' बोलिए।", // agreed (PRD US2)
    ambiguous: "मिली रकम साफ़ नहीं सुनाई दी। कितने रुपये मिले, एक रकम बोलिए।",
    invalid: "मिली रकम सही नहीं लगी। फिर से बोलिए, कितने रुपये मिले।",
  },
  rejectedCount: {
    missing: "कितने पीस रिजेक्ट हुए?",
    ambiguous: "रिजेक्ट पीस की गिनती साफ़ नहीं सुनाई दी। एक संख्या बोलिए।",
    invalid: "रिजेक्ट पीस पूरे होने चाहिए और कुल पीस से ज़्यादा नहीं। फिर से बोलिए।",
  },
  batch: {
    missing: "कौन सा बैच? स्क्रीन पर चुनिए, बैच नंबर बोलिए जैसे दो, या सूची में दूसरा कहिए। पूरी बात भी फिर से बोल सकती हैं।",
    ambiguous: "यह नंबर एक से ज़्यादा बैच से मिलता है। स्क्रीन पर बैच चुनिए।",
    invalid: "इस नंबर का कोई बैच नहीं मिला। स्क्रीन पर बैच चुनिए, या सही नंबर के साथ फिर से बोलिए।",
  },
  correction_field: { missing: WHAT_TO_CHANGE, ambiguous: WHAT_TO_CHANGE, invalid: WHAT_TO_CHANGE },
};

function clarify(values: ReplyValues): string {
  const field = typeof values.field === "string" ? values.field : "";
  const reason = typeof values.reason === "string" ? values.reason : "missing";
  if (field === "receivedPaise" && reason === "invalid" && values.issueCode === "receipt_above_gross") {
    const total = count(values, "grossPaise");
    if (total !== undefined) return `मिली रकम कुल ${rupees(total)} से ज़्यादा है। फिर से बोलिए, कितने रुपये मिले।`;
  }
  const byReason = Object.hasOwn(FIELD_QUESTIONS, field) ? FIELD_QUESTIONS[field] : undefined;
  const text = byReason && Object.hasOwn(byReason, reason) ? byReason[reason] : byReason?.missing;
  return text ?? "माफ़ कीजिए, एक बात फिर से बोलिए।";
}

const BASIS: Readonly<Record<string, string>> = {
  dozen: "दर्जन के हिसाब से रेट अभी नहीं लिखा जाता। एक पीस का रेट बोलिए।",
  per_100: "सौ पीस के हिसाब से रेट अभी नहीं लिखा जाता। एक पीस का रेट बोलिए।",
  unknown: "यह रेट कितने पीस का है, समझ नहीं आया। एक पीस का रेट बोलिए।",
};

/** "कुल कितना बाकी है?" (#66): the total across saved batches, and what was left out. */
function totalOwed(values: ReplyValues): string {
  if (values.status === "unreadable") return "हिसाब पढ़ा नहीं जा सका, इसलिए कुल बाकी अभी नहीं बता सकते।";
  if (values.status === "too_large") return "कुल रकम इतनी बड़ी है कि पक्का जोड़ नहीं बता सकते।";
  const n = count(values, "batchCount"), total = count(values, "totalPaise"), skipped = count(values, "skippedCount") ?? 0;
  if (values.status !== "ok" || n === undefined || total === undefined) return "कुल बाकी अभी पक्का नहीं बता सकते।";
  const left = skipped === 0 ? null : skipped === 1 ? "एक रिकॉर्ड जोड़ा नहीं जा सका, वह इसमें नहीं है।"
    : `${hindiNumber(skipped)} रिकॉर्ड जोड़े नहीं जा सके, वे इसमें नहीं हैं।`;
  if (n === 0) return sentences(skipped === 0 ? "अभी कोई बैच सेव नहीं है।" : "कोई बैच जोड़ा नहीं जा सका।", left);
  const batches = n === 1 ? "एक बैच" : `${hindiNumber(n)} बैच`;
  return sentences(total === 0 ? `${batches} मिलाकर कुछ बाकी नहीं।` : `${batches} मिलाकर कुल ${rupees(total)} बाकी।`, left);
}

function queryBalance(values: ReplyValues): string {
  const head = figuresClause(values);
  return sentences(
    head ? `${batchName(values)}: ${head}।` : `${batchName(values)}।`,
    rejectedNote(values), remainingSentence(values, ""),
  );
}

function explainGross(values: ReplyValues): string {
  // agreed: "Bees piece, chhe rupaye har piece: ek sau bees rupaye."
  const n = count(values, "pieces");
  const rate = count(values, "ratePaise");
  const gross = count(values, "grossPaise");
  const head = [n === undefined ? null : pieces(n), rate === undefined ? null : `${rupees(rate)} हर पीस`]
    .filter((p): p is string => p !== null).join(", ");
  if (gross === undefined) return head ? `${head}। कुल रकम पक्की नहीं।` : "कुल रकम पक्की नहीं।";
  return head ? `${head}: ${rupees(gross)}।` : `कुल ${rupees(gross)}।`;
}

/** The Hindi text for a reply. Never throws: an unknown ID or missing figure gets safe text. */
export function formatReply(replyId: ReplyId, values: ReplyValues): string {
  const v: ReplyValues = values ?? {};
  switch (replyId) {
    case "intro":
      return "नमस्ते। बटन दबाकर बोलिए: कितने पीस दिए, हर पीस कितने रुपये का, और कितने रुपये मिले।";
    case "replay_offer":
      return "फिर से सुनना हो तो 'फिर से सुनाओ' बोलिए।";
    case "readback":
      return readback(v);
    case "clarify_field":
      return clarify(v);
    case "unsupported_rate_basis":
      return typeof v.basis === "string" && Object.hasOwn(BASIS, v.basis) ? BASIS[v.basis]! : BASIS.unknown!;
    case "incoming_or_handed_over":
      return "ये पीस आपने वापस दिए, या आपको मिले?"; // agreed (Round 1 prompt)
    case "incoming_not_supported":
      return "अभी सिर्फ़ आपके दिए हुए पीस का हिसाब लिखा जाता है। आए हुए पीस से कोई बैच नहीं बना।";
    case "not_understood":
      return "माफ़ कीजिए, समझ नहीं आया। फिर से बोलिए।";
    case "saved":
      // agreed: "Save ho gaya". The workflow sends it only after a verified write.
      return count(v, "remainingPaise") === undefined ? "सेव हो गया।"
        : sentences("सेव हो गया।", remainingSentence(v, `${batchName(v)}: `));
    case "save_failed":
      return "सेव नहीं हुआ। आपका हिसाब अभी सिर्फ़ स्क्रीन पर है।"; // agreed: "Save nahi hua"
    case "unverified":
      return `पक्का नहीं। ${batchName(v)} में बदलाव सेव हुआ या नहीं, अभी जाँच रहे हैं।`; // agreed: "Pakka nahi"
    case "conflict":
      return `${batchName(v)} इस बीच बदल गया, इसलिए यह बदलाव सेव नहीं हुआ। देखकर फिर से बोलिए।`;
    case "query_balance":
      return queryBalance(v);
    case "total_owed":
      return totalOwed(v);
    case "explain_gross":
      return explainGross(v);
    case "explain_received": {
      const received = count(v, "receivedPaise");
      return received === undefined ? "मिली रकम पक्की नहीं।" : `आपने बताया ${receivedClause(received)}।`;
    }
    case "explain_remaining":
      return remainingSentence(v, "");
    case "rejected_count":
      return rejectedNote(v) ?? "कोई पीस रिजेक्ट दर्ज नहीं।";
    case "cancelled":
      return "कुछ सेव नहीं हुआ।"; // agreed: "Kuch save nahi hua"
    case "unreadable_record":
      return v.status === "missing"
        ? `${batchName(v)} नहीं मिला।`
        : `${batchName(v)} पढ़ा नहीं जा सका, इसलिए उसका हिसाब नहीं बता सकते।`;
    case "voice_unavailable":
      return "आवाज़ नहीं पकड़ी गई, नंबर बटन से लिखिए।"; // agreed (Round 1 prompt)
    case "tts_unavailable":
      return "बोलकर सुनाने वाली आवाज़ नहीं मिली। जवाब स्क्रीन पर पढ़िए।";
    default:
      return "माफ़ कीजिए, समझ नहीं आया। फिर से बोलिए।";
  }
}
