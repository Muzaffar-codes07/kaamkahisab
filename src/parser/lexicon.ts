// Lane B parser vocabulary: number words and the marker words the parser looks for.
// Roman spellings are a checked list, not a guess: an unknown word is never read as a number.
import { HINDI_0_TO_99, HINDI_SCALES } from "../speech-text/hindi-numbers";

/** Roman Hindi spellings for 0–99. "saath"/"sath" (60, or "with") are left out on purpose. */
const ROMAN_0_TO_99: readonly string[] = [
  "shunya sunya zero", "ek ik", "do", "teen tin", "char chaar", "paanch panch paach", "chhe chhah chheh chhey che chah chhai",
  "saat sat", "aath ath", "nau", "das dus", "gyarah gyara gyaarah", "barah bara baarah", "terah tera",
  "chaudah chauda", "pandrah pandra", "solah sola", "satrah satra", "atharah athara attharah", "unnis unees unnees",
  "bees bis", "ikkis ikkees", "bais baais", "teis teyis", "chaubis chaubees chobis", "pachchis pachis pachees pachchees",
  "chhabbis chabbis chhabees", "sattais sattaees", "atthais athais atthaees", "untis unatis", "tees tis",
  "iktis ikattis", "battis battees", "taintis tetis", "chauntis chautis", "paintis pentis", "chhattis chattis",
  "saintis sentis", "adtis artis", "untalis untaalis", "chalis chaalis chaalees", "iktalis iktaalis",
  "bayalis bayaalis", "taintalis tetalis", "chavalis chawalis chauvalis", "paintalis pentalis", "chhiyalis chiyalis",
  "saintalis sentalis", "adtalis artalis", "unchas", "pachas pachaas", "ikyavan ikyawan", "bavan baavan", "tirpan",
  "chauvan chauwan", "pachpan", "chhappan chappan", "sattavan", "atthavan", "unsath", "",
  "iksath", "basath baasath", "tirsath", "chaunsath chausath", "painsath", "chhiyasath", "sadsath", "adsath",
  "unhattar", "sattar", "ikhattar", "bahattar", "tihattar", "chauhattar", "pachhattar pachattar", "chhihattar",
  "sathattar satattar", "athattar", "unyasi unasi", "assi", "ikyasi", "bayasi", "tirasi", "chaurasi", "pachasi",
  "chhiyasi", "sattasi", "atthasi", "navasi nawasi", "nabbe", "ikyanve", "baanve banve", "tiranve", "chauranve",
  "pachanve", "chhiyanve", "sattanve", "atthanve", "ninyanve",
];

/** Devanagari spellings the 0–99 table doesn't already have. */
const DEVANAGARI_VARIANTS: Readonly<Record<string, number>> = {
  "पांच": 5, "छः": 6, "छे": 6, "छै": 6, "पन्द्रह": 15, "उन्नीस": 19, "सत्ताइस": 27, "अट्ठाइस": 28, "शून्य": 0,
  // The 91–99 "-बे" spellings are as common as "-वे".
  "इक्यानबे": 91, "बानबे": 92, "तिरानबे": 93, "चौरानबे": 94, "पचानबे": 95, "छियानबे": 96, "सत्तानबे": 97, "अट्ठानबे": 98,
  "निन्यानबे": 99,
  // Short-vowel spellings of the same words (#28): never a different word, so never a guessed value.
  "चालिस": 40, "पचीस": 25, "बाइस": 22, "तेइस": 23, "चौबिस": 24,
};

/** More Roman spellings with doubled vowels, as people actually type and say them. */
const ROMAN_VARIANTS: Readonly<Record<string, number>> = {
  ikyaasi: 81, bayaasi: 82, tiraasi: 83, chauraasi: 84, pachaasi: 85, chhiyaasi: 86, sattaasi: 87, atthaasi: 88,
  navaasi: 89, unyaasi: 79, pachaattar: 75, ninyaanve: 99, ninyanbe: 99,
};

export type NumberWord =
  | { readonly kind: "unit"; readonly value: number }          // 0–99
  | { readonly kind: "scale"; readonly value: number }         // sau, hazaar, laakh, karod
  | { readonly kind: "fraction"; readonly hundredths: number } // dedh 150, dhai 250
  | { readonly kind: "prefix"; readonly hundredths: number }   // sawa +25, saadhe +50, paune −25
  | { readonly kind: "confusable" };                          // saath/sath: 60 or "with"

/** Lower-case, NFC, nukta-consistent form used for every lookup. */
export function fold(word: string): string {
  return word.normalize("NFC").toLowerCase();
}

const numberWords = new Map<string, NumberWord>();
function addNumber(spelling: string, word: NumberWord): void {
  numberWords.set(fold(spelling), word);
}
ROMAN_0_TO_99.forEach((spellings, value) => {
  for (const s of spellings.split(" ").filter(Boolean)) addNumber(s, { kind: "unit", value });
});
HINDI_0_TO_99.forEach((s, value) => addNumber(s, { kind: "unit", value }));
for (const [s, value] of Object.entries(DEVANAGARI_VARIANTS)) addNumber(s, { kind: "unit", value });
for (const [s, value] of Object.entries(ROMAN_VARIANTS)) addNumber(s, { kind: "unit", value });
for (const [s, value] of HINDI_SCALES) addNumber(s, { kind: "scale", value });
for (const [spellings, value] of [
  ["sau सौ", 100], ["hazaar hazar hajar hajaar हजार", 1_000], ["lakh laakh lac", 100_000], ["crore karod करोड", 10_000_000],
] as const) for (const s of spellings.split(" ")) addNumber(s, { kind: "scale", value });
for (const s of ["dedh", "derh", "dedha", "डेढ़", "डेढ"]) addNumber(s, { kind: "fraction", hundredths: 150 });
for (const s of ["dhai", "dhaai", "adhai", "ढाई"]) addNumber(s, { kind: "fraction", hundredths: 250 });
for (const s of ["sawa", "sava", "सवा"]) addNumber(s, { kind: "prefix", hundredths: 25 });
for (const s of ["saadhe", "sadhe", "saade", "साढ़े", "साढे"]) addNumber(s, { kind: "prefix", hundredths: 50 });
for (const s of ["paune", "pone", "paone", "पौने"]) addNumber(s, { kind: "prefix", hundredths: -25 });
// Roman saath/sath and Devanagari साथ (Chrome writes it for सात): 7 misheard, 60, or "with".
for (const s of ["saath", "sath", "saathh", "साथ"]) addNumber(s, { kind: "confusable" });

export function numberWord(token: string): NumberWord | undefined {
  return numberWords.get(fold(token));
}

/** Marker words. Each token maps to at most one tag; anything else is a filler. */
export type Tag =
  | "PIECE" | "RUPEE" | "PAISA" | "GAVE" | "CAME" | "GOT" | "PER" | "DOZEN" | "HUNDRED" | "NAHI" | "YA"
  | "AUR" | "BATCH" | "NUMBER" | "KE" | "REJECT" | "WALE" | "RATE" | "KUCH" | "HAAN" | "SAHI" | "REHNE"
  | "DO_IMP" | "CANCEL" | "PHIR" | "SE" | "DOBARA" | "SUNAO" | "BOLO" | "REPEAT" | "KITNA" | "BAAKI"
  | "SAMJHAO" | "HISAAB" | "BALANCE" | "GALAT" | "FILLER_OK" | "INCOMING_ME" | "TOTAL";

const TAGS: readonly (readonly [Tag, string])[] = [
  ["PIECE", "piece pieces pc pcs pis peace पीस पिस नग"],
  ["RUPEE", "rupaye rupaya rupye rupay rupee rupees rupiya rs inr रुपये रुपया रुपए रुपय रूपए रूपये रूपया रु रू"],
  ["PAISA", "paise paisa pese पैसे पैसा"],
  ["GAVE", "diye diya dia de दिए दिये दिया दे"],
  ["CAME", "aaye aaya aae aye aya aai आए आये आया आई"],
  ["GOT", "mile mila mili milay paaye paye prapt मिले मिला मिली पाए"],
  ["PER", "har per prati pratti fi phi each हर प्रति फी"],
  ["DOZEN", "darjan darzan darjen dozen दर्जन दरजन"],
  ["HUNDRED", "hundred saikda saikra sainkda sainkra sainkde saikde sainkre सैकड़ा सैकडा सैकड़े सैकडे सैंकड़ा सैंकडा सैंकड़े सैंकडे"],
  ["NAHI", "nahi nahin nai nhi mat नहीं नही नहि मत"], // "mat" (don't): "cancel mat karo"
  ["YA", "ya or athva या अथवा"],
  ["AUR", "aur and और"],
  ["BATCH", "batch bach baich बैच"],
  ["NUMBER", "number no नंबर"],
  ["KE", "ke ka ki pe par के का की पे पर"],
  ["REJECT", "reject rejected rijekt rijact रिजेक्ट रिजेक्टेड"],
  ["WALE", "wale wala wali vale vala वाले वाला वाली"],
  ["RATE", "rate ret dar bhav रेट दर भाव"],
  ["KUCH", "kuch kuchh kuchch कुछ"],
  ["HAAN", "haan haa han ha haanji हाँ हां हा"],
  ["SAHI", "sahi sahee सही"],
  ["REHNE", "rehne rahne rehene रहने"],
  ["DO_IMP", "dijiye dijie दीजिए दीजिये"],
  ["CANCEL", "cancel kainsal कैंसल"],
  ["PHIR", "phir fir फिर"],
  ["SE", "se से"],
  ["DOBARA", "dobara dobaara दोबारा"],
  ["SUNAO", "sunao sunaiye sunaao सुनाओ सुनाइए सुनाइये"],
  ["BOLO", "bolo boliye bolie बोलो बोलिए बोलिये"],
  ["REPEAT", "repeat रिपीट"],
  ["KITNA", "kitna kitne kitni कितना कितने कितनी"],
  ["BAAKI", "baaki baki bacha bache bakaya बाकी बाक़ी बचा बचे बकाया"],
  ["SAMJHAO", "samjhao samjhaiye samjhaao samjha samjhaie samjho समझाओ समझाइए समझाइये समझा समझो"],
  ["GALAT", "galat ghalat गलत ग़लत"],
  ["HISAAB", "hisaab hisab हिसाब"],
  ["BALANCE", "balance बैलेंस"],
  ["FILLER_OK", "ji hai hain bilkul जी है हैं बिल्कुल बिलकुल"],
  ["INCOMING_ME", "mujhe mujhko मुझे मुझको"],
  // "कुल कितना बाकी", "सब मिलाकर कितना बाकी", "total baaki": the whole hisaab, not one batch (#66).
  ["TOTAL", "kul kool total sab milakar milaakar mila-kar कुल टोटल सब मिलाकर"],
];

const tagOf = new Map<string, Tag>();
for (const [tag, spellings] of TAGS) for (const s of spellings.split(" ")) tagOf.set(fold(s), tag);

export function tag(token: string): Tag | undefined {
  return tagOf.get(fold(token));
}
