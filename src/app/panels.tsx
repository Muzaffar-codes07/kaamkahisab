// Lane A pure helpers shared by the screens: balances that never guess, and plain-language
// voice errors. The screens themselves are in views.tsx and voice-panel.tsx.
import type { Batch } from "../contract";
import { calculate } from "../money";
import type { Lang } from "./runtime-types";

/** What is still owed on one saved batch; null when its figures don't calculate (never guessed). */
export function remainingOf(batch: Batch): number | null {
  const result = calculate(batch);
  return result.status === "VALID" ? result.totals.remainingPaise : null;
}
/** Total still owed across the readable batches. Unreadable records are never counted. */
export function totalOwed(batches: readonly Batch[]): { readonly paise: number; readonly counted: number } | null {
  let paise = 0, counted = 0;
  for (const batch of batches) {
    const remaining = remainingOf(batch);
    if (remaining === null) continue;
    paise += remaining; counted += 1;
  }
  return counted > 0 && Number.isSafeInteger(paise) ? { paise, counted } : null;
}
/** What is owed per contractor, largest first, batches without a name last. Empty when no batch is named. */
export function owedByContractor(batches: readonly Batch[], names: Readonly<Record<string, string>>): { readonly name: string | null; readonly paise: number }[] {
  const owed = new Map<string | null, number>();
  for (const batch of batches) {
    const remaining = remainingOf(batch);
    if (remaining === null) continue;
    const name = names[batch.id] ?? null;
    owed.set(name, (owed.get(name) ?? 0) + remaining);
  }
  if (![...owed.keys()].some(name => name !== null)) return [];
  return [...owed].map(([name, paise]) => ({ name, paise }))
    .filter(group => Number.isSafeInteger(group.paise))
    .sort((a, b) => (a.name === null ? 1 : 0) - (b.name === null ? 1 : 0) || b.paise - a.paise);
}

/**
 * What she reads when voice fails: plain words with what to do next. The technical message
 * (from the browser or adapter) stays in the view for tests and is shown folded for support.
 */
export function errorText(raw: string, lang: Lang = "hi"): string {
  const L = (hi: string, en: string) => (lang === "en" ? en : hi);
  const type = L("या नीचे टाइप करके भरिए।", "or type it with the keypad.");
  if (/not-allowed|service-not-allowed/.test(raw)) return L(`माइक की इजाज़त नहीं मिली। ब्राउज़र की सेटिंग में इस साइट के लिए माइक चालू कीजिए, ${type}`, `Microphone permission was not given. Allow the mic for this site in the browser settings, ${type}`);
  if (/network/i.test(raw)) return L(`आवाज़ पहचानने के लिए इंटरनेट चाहिए। नेटवर्क देखकर फिर बोलिए, ${type}`, `Voice recognition needs the internet. Check the network and speak again, ${type}`);
  if (/audio-capture/.test(raw)) return L(`माइक नहीं मिला। माइक देखकर फिर बोलिए, ${type}`, `No microphone was found. Check it and speak again, ${type}`);
  if (/no-speech/.test(raw)) return L("कुछ सुनाई नहीं दिया। बटन दबाकर फिर से बोलिए।", "Nothing was heard. Press the button and speak again.");
  if (/aborted/.test(raw)) return L("सुनना बीच में रुक गया। बटन दबाकर फिर से बोलिए।", "Listening stopped midway. Press the button and speak again.");
  if (/language-not-supported|Speech recognition unavailable/.test(raw)) return L(`इस ब्राउज़र में बोलकर लिखना नहीं चलता। Chrome में खोलिए, ${type}`, `Voice input doesn't work in this browser. Open it in Chrome, ${type}`);
  if (/hi-IN voice|Speech synthesis unavailable|Voice list/.test(raw)) return L("इस फ़ोन में हिंदी आवाज़ नहीं मिली, इसलिए जवाब लिखकर दिखाए जा रहे हैं।", "No voice was found on this phone, so replies are shown as text.");
  if (/^Synthesis:|Speech construction/.test(raw)) return L("जवाब बोलकर नहीं सुनाया जा सका। ऊपर लिखा जवाब पढ़िए।", "The reply couldn't be read aloud. Read it above.");
  return L("कुछ गड़बड़ हुई। फिर से कोशिश कीजिए।", "Something went wrong. Please try again.");
}
