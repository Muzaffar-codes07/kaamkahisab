# Test log

Shared log of real-mic test-sentence runs. Append one row per attempt; never rewrite earlier rows. Template and sentences: [test-sentences.md](test-sentences.md).

| When (IST) | Commit | Device and browser | Tester | ID | What the app heard | What it did | Pass/fail | Fallback used | Notes |
|---|---|---|---|---|---|---|---|---|---|
| 29 Nov 12:25 | 80a7c2e | V2045, Android 10, Chrome 158 (speech-test page, USB localhost) | Muzaffar | P01 | (no recognition attempt) | Diagnostic only: hi-IN voice listed (Hindi India, local); playback stopped by tester | not run | none | First run; tester held talk while speech was playing, which the page ignores |
| 29 Nov 12:28:57 | 80a7c2e | V2045, Android 10, Chrome 158 (speech-test page, USB localhost) | Muzaffar | P01 | (none) | Ended without final text | fail | none | Tap too short; released before listening started |
| 29 Nov 12:28:59 | 80a7c2e | V2045, Android 10, Chrome 158 (speech-test page, USB localhost) | Muzaffar | P01 | (none) | Ended without final text | fail | none | Tap too short |
| 29 Nov 12:29:02 | 80a7c2e | V2045, Android 10, Chrome 158 (speech-test page, USB localhost) | Muzaffar | P01 | 20 पीस दिए ₹6 हर पीस ₹40 मिले | Final text only, no interim | pass | none | Numbers come as digits with ₹; words in Devanagari; no punctuation |
| 29 Nov 12:29:13 | 80a7c2e | V2045, Android 10, Chrome 158 (speech-test page, USB localhost) | Muzaffar | P01 | 20 पीस दिए ₹6 हर पीस ₹40 मिले | Final text only, no interim | pass | none | Same text as previous attempt |
| 29 Nov 12:29:21 | 80a7c2e | V2045, Android 10, Chrome 158 (speech-test page, USB localhost) | Muzaffar | P01 | 20 पीस दिए ₹6 हर पीस ₹40 मिले | Final text only, no interim | pass | none | Same text as previous attempt |
| 29 Nov 12:29:28 | 80a7c2e | V2045, Android 10, Chrome 158 (speech-test page, USB localhost) | Muzaffar | P01 | 20 पीस दिए ₹6 हर पीस | Final text, received amount missing | partial | none | Released before the last phrase; the app must then ask what was received (P05) |
| 29 Nov 12:29:51 | 80a7c2e | V2045, Android 10, Chrome 158 (speech-test page, USB localhost) | Muzaffar | P01 | (none) | Ended without final text | fail | none | Quick taps (attempts 7–10, under 1 s apart) |
| 29 Nov 12:29:53 | 80a7c2e | V2045, Android 10, Chrome 158 (speech-test page, USB localhost) | Muzaffar | P01 | (none) | Ended without final text | fail | none | Quick tap |
| 29 Nov 12:29:54 | 80a7c2e | V2045, Android 10, Chrome 158 (speech-test page, USB localhost) | Muzaffar | P01 | (none) | Ended without final text | fail | none | Quick tap |
| 29 Nov 12:29:54 | 80a7c2e | V2045, Android 10, Chrome 158 (speech-test page, USB localhost) | Muzaffar | P01 | (none) | Ended without final text | fail | none | Quick tap |
| 29 Nov 12:30:49 | 80a7c2e | V2045, Android 10, Chrome 158 (speech-test page, USB localhost) | Muzaffar | P01 | 20 पीस दिए ₹6 हर पीस ₹40 मिले 20 पीस दिए ₹6 हर पीस ₹40 मिले 20 पीस दिए ₹6 हर पीस ₹40 मिले | One hold produced the sentence three times | check | none | To confirm: said three times in one hold, or Android repeating finals |
| 29 Nov 12:31 | 80a7c2e | V2045, Android 10, Chrome 158 (speech-test page, USB localhost) | Muzaffar | voice | (synthesis) बीस पीस दिए, छह रुपये हर पीस, चालीस रुपये मिले। | Spoken by local Hindi India voice; tester judged it understandable | pass | none | Status stayed on "Speaking test sentence" until Stop was tapped; checking whether Chrome skipped the end event |
| 29 Nov 12:40 | 80a7c2e | V2045, Android 10, Chrome 158 (speech-test page, USB localhost) | Muzaffar | P01 | (follow-up to the 12:30:49 attempt) | Tester confirms the sentence was said three times in that one hold | pass | none | Resolves the "check" row: no repeated finals from Android |
| 29 Nov 12:40 | 80a7c2e | V2045, Android 10, Chrome 158 (speech-test page, USB localhost) | Muzaffar | voice | (follow-up to the 12:31 voice row) | Status changes to "Playback ended" on its own when speech finishes; Stop shows "Playback cancelled" | pass | none | The screenshot was taken mid-speech; the end event does fire on this phone |
