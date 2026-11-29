// Hindi number words for lane B, shared by the replies (speech-text) and the parser.
// Devanagari, because the hi-IN voice reads it reliably (docs/test-log.md, 29 Nov 12:31).
// Keep this file byte-identical wherever it is added: both lane B branches carry it.

/** 0 to 99 in Hindi words. Indices are the values. */
export const HINDI_0_TO_99: readonly string[] = [
  "शून्य", "एक", "दो", "तीन", "चार", "पाँच", "छह", "सात", "आठ", "नौ",
  "दस", "ग्यारह", "बारह", "तेरह", "चौदह", "पंद्रह", "सोलह", "सत्रह", "अठारह", "उन्नीस",
  "बीस", "इक्कीस", "बाईस", "तेईस", "चौबीस", "पच्चीस", "छब्बीस", "सत्ताईस", "अट्ठाईस", "उनतीस",
  "तीस", "इकतीस", "बत्तीस", "तैंतीस", "चौंतीस", "पैंतीस", "छत्तीस", "सैंतीस", "अड़तीस", "उनतालीस",
  "चालीस", "इकतालीस", "बयालीस", "तैंतालीस", "चवालीस", "पैंतालीस", "छियालीस", "सैंतालीस", "अड़तालीस", "उनचास",
  "पचास", "इक्यावन", "बावन", "तिरपन", "चौवन", "पचपन", "छप्पन", "सत्तावन", "अट्ठावन", "उनसठ",
  "साठ", "इकसठ", "बासठ", "तिरसठ", "चौंसठ", "पैंसठ", "छियासठ", "सड़सठ", "अड़सठ", "उनहत्तर",
  "सत्तर", "इकहत्तर", "बहत्तर", "तिहत्तर", "चौहत्तर", "पचहत्तर", "छिहत्तर", "सतहत्तर", "अठहत्तर", "उन्यासी",
  "अस्सी", "इक्यासी", "बयासी", "तिरासी", "चौरासी", "पचासी", "छियासी", "सत्तासी", "अट्ठासी", "नवासी",
  "नब्बे", "इक्यानवे", "बानवे", "तिरानवे", "चौरानवे", "पचानवे", "छियानवे", "सत्तानवे", "अट्ठानवे", "निन्यानवे",
];

/** Indian place words, largest first, with their values. */
export const HINDI_SCALES: readonly (readonly [word: string, value: number])[] = [
  ["करोड़", 10_000_000], ["लाख", 100_000], ["हज़ार", 1_000], ["सौ", 100],
];

/** A whole number in Hindi words, e.g. 120 → "एक सौ बीस". Null if it is not a safe whole number ≥ 0. */
export function hindiNumber(n: number): string | null {
  if (!Number.isSafeInteger(n) || n < 0) return null;
  if (n < 100) return HINDI_0_TO_99[n]!;
  const words: string[] = [];
  let rest = n;
  for (const [word, value] of HINDI_SCALES) {
    const count = Math.floor(rest / value);
    if (count === 0) continue;
    rest -= count * value;
    words.push(hindiNumber(count)!, word);
  }
  if (rest > 0) words.push(HINDI_0_TO_99[rest]!);
  return words.join(" ");
}
