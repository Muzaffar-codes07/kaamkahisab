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
 * The one-line cause and next step when voice fails, shown under the red title (the title itself
 * says what didn't work). The technical message stays in the view for support and tests.
 */
export function errorText(raw: string, lang: Lang = "hi"): string {
  const L = (hi: string, en: string) => (lang === "en" ? en : hi);
  if (/not-allowed|service-not-allowed/.test(raw)) return L("माइक की इजाज़त नहीं मिली — ब्राउज़र में चालू कीजिए", "Microphone not allowed — turn it on in the browser");
  if (/network/i.test(raw)) return L("इंटरनेट चाहिए — नेटवर्क देखकर फिर बोलिए", "Needs the internet — check the network and speak again");
  if (/audio-capture/.test(raw)) return L("माइक नहीं मिला — माइक देखकर फिर बोलिए", "No microphone found — check it and speak again");
  if (/no-speech/.test(raw)) return L("कुछ सुनाई नहीं दिया — फिर से बोलिए", "Nothing was heard — speak again");
  if (/aborted/.test(raw)) return L("सुनना बीच में रुक गया — फिर से बोलिए", "Listening stopped — speak again");
  if (/language-not-supported|Speech recognition unavailable/.test(raw)) return L("इस ब्राउज़र में आवाज़ नहीं चलती — Chrome में खोलिए", "Voice doesn't work in this browser — open it in Chrome");
  if (/hi-IN voice|Speech synthesis unavailable|Voice list/.test(raw)) return L("हिंदी आवाज़ नहीं मिली — जवाब लिखकर दिखेंगे", "No voice to read aloud — replies are shown as text");
  if (/^Synthesis:|Speech construction/.test(raw)) return L("जवाब बोला नहीं जा सका — ऊपर पढ़िए", "The reply couldn't be read aloud — read it above");
  return L("कुछ गड़बड़ हुई — फिर से कोशिश कीजिए", "Something went wrong — try again");
}
