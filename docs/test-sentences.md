# Test sentences for real-mic runs

Twelve sentences, four per person, each taken from an acceptance case in `tests/fixtures/acceptance-inventory.json`. Speak them into a real microphone in Chrome and log what the app heard. These are our own checks, not the 5-person pilot, and a typed or injected transcript doesn't count as a voice run.

Run them once the core flow is on `main` (Sun 19:30 to 21:00). Before that, Muzaffar uses the first sentence on the speech test page (`/speech-test.html`).

## Muzaffar (workflow)

| ID | Starting point | Say | Expected |
|---|---|---|---|
| P01 | New batch | Bees piece diye, chhe rupaye har piece, chaalis rupaye mile | Draft: 20 pieces, ₹6, ₹40 received, ₹80 remaining; full read-back; nothing saved yet |
| P04 | The P01 draft, read back | Chhe nahi, saat rupaye | Rate becomes ₹7 only; ₹100 remaining; earlier "haan" no longer counts; full read-back again |
| P05 | New batch | Bees piece diye, chhe rupaye har piece | Asks what was received; does not assume zero |
| P24 | Saved batch 3 selected; an unconfirmed ₹7 rate edit pending | Hisaab samjhao | Explains the saved batch: 20 × ₹6 = ₹120, −₹40, ₹80 remaining; ignores the unconfirmed ₹7 |

## Tuhin (language)

| ID | Starting point | Say | Expected |
|---|---|---|---|
| P13 | New batch | Sau piece diye, chhe rupaye har piece, sau rupaye mile | 100 pieces, ₹6, ₹100 received, ₹500 remaining; "sau" is a plain number here |
| P15 | New batch | Chaubees piece diye, tees rupaye darjan, kuch nahi mila | Asks what the rate is for (per dozen is not supported); nothing saved; not calculated as ₹30 a piece |
| P11 | New input | Bees piece aaye | Asks whether the pieces came in or were handed over; no payable batch |
| P10 | App asked for the rate | Chhe ya saat | Asks six or seven; picks neither |

## Vedanshu (money and saving)

| ID | Starting point | Say | Expected |
|---|---|---|---|
| P21 | Saved batch 3 (20, ₹6, ₹40) | Batch teen mein pachaas rupaye aur mile | Draft adds ₹50 once: ₹90 received, ₹30 remaining; needs confirmation |
| P22 | Saved batch 3 selected | Do piece reject hue | Draft rejected count 2; ₹80 remaining unchanged; needs confirmation |
| P23 | No batch selected or named | Is batch ka kitna baaki hai | Asks which batch; never picks the latest |
| P08 | Say first: "Bees piece diye, kuch nahi mila"; the app asks for the rate | Dedh rupaya | Rate ₹1.50 (150 paise); read-back: 20 × ₹1.50 = ₹30, nothing received, ₹30 remaining |

P08's setup changed on 30 Nov (#81). In Vedanshu's logged run (30 Nov 19:02:48–19:03:04) the setup was "20 पीस दिए ₹40 मिले"; ₹40 is more than 20 × ₹1.50 = ₹30, so the app asked for the received amount again. Earlier P08 rows in `test-log.md` stay as logged.

## Log template

The row below is a made-up example of the format. Copy one row per real attempt into `docs/test-log.md` (one shared file; append, never rewrite earlier rows).

| When (IST) | Commit | Device and browser | Tester | ID | What the app heard | What it did | Pass/fail | Fallback used | Notes |
|---|---|---|---|---|---|---|---|---|---|
| EXAMPLE ONLY, not a real run | abc1234 | Android phone, Chrome | Tuhin | P13 | sau piece diye chhe rupaye har piece sau rupaye mile | Draft 100 / ₹6 / ₹100, ₹500 left | pass | none | Illustrates the format; not executed |
