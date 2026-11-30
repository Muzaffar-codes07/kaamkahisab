# Demo script (Round 2)

One take of 175 seconds on the live demo link, filmed on an Android phone, for the final UI (PR #84).

**Link:** https://tuhin-void.github.io/kaamkahisab/?demo

**Label** (title card at the start and in the upload's title): `Recorded backup · 30 Nov 2026 · commit f39fa21`

**Before filming, the live link must be redeployed from f39fa21 or later.** Until then it serves the older 86295d0 build, whose screens don't match this script.

**What backs each shot.** Every screen below was walked through on f39fa21 in desktop Chrome with the `?demo` sentence picker, which sends each sentence through the real parser (30 Nov, local `docker compose up`). The spoken sentences themselves were heard correctly on a real microphone with the earlier UI ([`test-log.md`](test-log.md): 29 Nov 22:52, 22:56, 22:57, 23:00, 23:08, 23:37; 30 Nov 18:57:43). The parser and the spoken replies are the same in both UIs. The failed save is also covered by automated tests (W04 in `tests/workflow/acceptance.test.ts`). The new UI has not yet had a real-mic run on a phone, so do one dry run before the take.

## Before you record

1. Use Chrome on the phone, not Brave. Turn Chrome's page translation off (a run with it on showed translated text; test log, 29 Nov 22:10:06).
2. Use a phone and browser that hold only test data. Before filming, check that "हाल का काम" says "अभी कोई काम नहीं लिखा।". If it lists batches, clear the site's data for tuhin-void.github.io in Chrome's settings and check again. Don't tap "नमूना हिसाब भरें", so the batch you save is बैच 1.
3. Keep the language on **हिं** (top bar).
4. Do one short press of the mic button and allow the microphone when Chrome asks. Turn the volume up so the spoken replies are on the recording.
5. Start the phone's screen recorder with sound. A quiet room helps.
6. To speak: hold the mic button ("दबाकर बोलें" in the bottom bar, or the green sphere), wait for "सुन रहे हैं…", speak, then let go.

## Shots

| # | Seconds | Do and say | The screen must show |
|---|---:|---|---|
| 1 | 10 | Show the label card, then the app's home screen. | "शुभ …!", "आज कौनसा काम दिया?", the green sphere and the mic button. |
| 2 | 15 | Hold and say: **"Bees piece diye, chhe rupaye har piece, chaalis rupaye mile."** | "पढ़कर सुना रहे हैं" and a "नया काम · ड्राफ्ट" card: 20 पीस, ₹6, कुल कमाई ₹120, मिले ₹40. |
| 3 | 20 | Let the read-back play. | It speaks "आपने बताया: बीस पीस, छह रुपये हर पीस, चालीस रुपये मिले। …" and the card shows बाकी ₹80. Then "सही है?" with "हाँ, सही है", "बदलना है" and "रहने दो". Nothing is saved yet. |
| 4 | 20 | Hold and say: **"Chhe nahi, saat rupaye."** | Only the rate changes: ₹7, कुल कमाई ₹140, बाकी ₹100. It reads the whole batch back again. |
| 5 | 15 | Hold and say: **"Haan, sahi hai."** Then tap **"ठीक है"**. | "सेव हो गया · बैच 1 · ₹100 बाकी", and the card says "✓ सेव हो गया". |
| 6 | 20 | Reload the page. Tap **काम** in the bottom bar, then **बैच 1**. Hold and say: **"Kitna baaki hai?"** Tap **"ठीक है"**. | बैच 1 is still there after the reload (20 पीस, ₹100 बाकी). The answer: "बैच 1: ₹100 बाकी · यह रहा पूरा हिसाब". |
| 7 | 45 | Tap **?** (मदद और सेटिंग), and under **"डेमो स्विच"** turn on **"सेव फ़ेल — लिखने से पहले"**. Go back to **काम → बैच 1**. Hold and say: **"Batch ek mein pachaas rupaye aur mile."** After the read-back, hold and say **"Haan."** Then tap **"रहने दो"**. Turn the switch off again, and open **काम → बैच 1**. | "सेव नहीं हुआ", and the card says "× सेव नहीं हुआ". There is no "सेव हो गया". After "रहने दो": "कुछ सेव नहीं हुआ · ड्राफ्ट छोड़ दिया". बैच 1 still shows मिले ₹40 and बाकी ₹100. |
| 8 | 20 | On बैच 1, hold and say: **"Hisaab samjhao."** (Or tap **"समझाओ"**.) | "हिसाब समझिए · 20 × ₹7 = ₹140, उसमें से ₹40 मिले", with the card showing ₹100 बाकी. The failed ₹50 isn't there. |
| 9 | 10 | Show the label card again. Stop recording. | (end) |

Total: 175 seconds.

## If something goes wrong

This is one continuous take. If anything goes wrong, stop, discard the whole take, clear the test data (step 2 above), and start again from shot 1. Restarting part-way would change the batch number after a save.

- **A wrong figure in a read-back:** tap or say **"रहने दो"** ("Rehne do"). The app shows "कुछ सेव नहीं हुआ" and saves nothing (test log, 29 Nov 23:05 and 23:43:20). Then restart the take.
- **"Batch" heard as "बच":** say "batch" clearly. Since PR #83, बच followed by a number is read as बैच, but a clean take is better.
- **"कुछ सुनाई नहीं दिया":** hold the button until "सुन रहे हैं…" shows, then speak.
- **In shot 7, don't reload while "सेव नहीं हुआ" is showing.** The screen says not to; use "रहने दो".
