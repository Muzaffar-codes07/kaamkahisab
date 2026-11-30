# Demo script (Round 2)

One take of 175 seconds on the live demo link, filmed on an Android phone. Every screen result promised below is backed by a passing row in [`test-log.md`](test-log.md), except the failed-save shot, which only the automated tests cover.

**Link:** https://tuhin-void.github.io/kaamkahisab/?demo

**Label** (title card at the start and in the upload's title): `Recorded backup · 30 Nov 2026 · commit c3b86a4`

The live link is built from 86295d0, which has the same app code as c3b86a4 (they differ only in README.md).

## Before you record

1. Use Chrome on the phone, not Brave. Turn Chrome's page translation off (a run with it on showed translated text; test log, 29 Nov 22:10:06).
2. Start from an empty hisaab: open the link in a new Incognito tab, or clear the site's data for tuhin-void.github.io. Don't tap "नमूना हिसाब भरें", so the batch you save is बैच एक.
3. Allow the microphone. Turn the volume up so the spoken replies are on the recording.
4. Start the phone's screen recorder with sound. A quiet room helps.
5. Hold the talk button ("दबाकर बोलिए"), wait for "सुन रहे हैं…", speak, then let go. A press that's too short shows a "hold longer" hint (test log, 29 Nov 23:39:16).

## Shots

| # | Seconds | Do and say | The screen must show | Evidence |
|---|---:|---|---|---|
| 1 | 10 | Show the label card, then the app's home screen. | The app, empty, with the talk button. | (setup) |
| 2 | 15 | Hold the button and say: **"Bees piece diye, chhe rupaye har piece, chaalis rupaye mile."** | "आपने कहा" shows the heard text, for example "20 पीस दिए ₹6 हर पीस ₹40 मिले". | Test log 29 Nov 22:52 (P01) |
| 3 | 20 | Let the read-back play. | It speaks and shows: "आपने बताया: बीस पीस, छह रुपये हर पीस, चालीस रुपये मिले। आपके हिसाब से अस्सी रुपये बाकी। सही है?" The card says "अभी सेव नहीं हुआ" with 20, ₹6, ₹40, ₹80. Nothing is saved yet. | 29 Nov 22:52 (P01) for the figures; the exact wording is the README's |
| 4 | 20 | While it waits for "haan", say: **"Chhe nahi, saat rupaye."** | Only the rate changes, to ₹7, and the whole batch is read back again with ₹100 remaining. | 29 Nov 22:56 (P04) |
| 5 | 15 | Say: **"Haan, sahi hai."** | "सेव हो गया। बैच एक: एक सौ रुपये बाकी।" The batch appears in the list. | 29 Nov 22:57 (the same reply for बैच दो) |
| 6 | 25 | Reload the page. Tap batch 1 in the list if it isn't selected. Say: **"Kitna baaki hai?"** | The saved batch survived the reload: "बैच एक: … एक सौ रुपये बाकी।" | 29 Nov 23:00 |
| 7 | 40 | Open **"Demo simulations"** at the bottom and choose **"Simulation: save fails before writing"**. With batch 1 selected, say: **"Batch ek mein pachaas rupaye aur mile."** When the read-back asks, say **"Haan."** | "सेव नहीं हुआ। आपका हिसाब अभी सिर्फ़ स्क्रीन पर है।" There's no "सेव हो गया", and batch 1 still shows ₹40 received. Then choose **"Off"** and reload. | Automated tests only: W04 in `tests/workflow/acceptance.test.ts`. The payment read-back itself is backed by 30 Nov 18:57:43 and 19:10 (the same sentence for batch 3). |
| 8 | 20 | Tap batch 1 and say: **"Hisaab samjhao."** | It explains the saved batch aloud and in rows: 20 × ₹7 = ₹140, ₹40 received, ₹100 remaining, 0 rejected. The failed ₹50 isn't there. | 29 Nov 23:08 and 23:37 (P24) |
| 9 | 10 | Show the label card again. Stop recording. | (end) | (setup) |

Total: 175 seconds.

## If something is misheard

- **A wrong figure in a read-back:** say **"Rehne do."** The app answers "कुछ सेव नहीं हुआ।" and saves nothing (test log, 29 Nov 23:05 and 23:43:20). Then start again from shot 2.
- **"Batch" heard as "बच":** Chrome sometimes writes बच for बैच, and the app says it didn't understand (30 Nov 18:56:51 to 18:57:21, and 20:21). Say it again more slowly, stressing "batch".
- **No reply at all:** the press was probably too short. Hold the button until "सुन रहे हैं…" appears.

Keep failed attempts out of the final take; the test log already records them honestly.
