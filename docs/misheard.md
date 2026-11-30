# Misheard words from real-mic runs

Every mis-hearing logged in [`test-log.md`](test-log.md) up to 30 Nov, and what the parser does with it (issue #28).

The rule: only a **spelling variant of the same word** is added (चालिस for चालीस). A **different word** is never mapped to a number, because that would invent money. It stays unknown, so the app asks again (it fails closed).

| Logged (IST) | Said | Chrome wrote | Kind | What the app does now | Pinned by |
|---|---|---|---|---|---|
| 29 Nov 23:40:19, 23:42:38 | aath rupaye har piece | आठ **रूपए** हर पीस | Spelling variant | Reads रूपए as rupees: the rate becomes ₹8, never 8 pieces (PR #41). A number before "हर पीस" is never a piece count (PR #42) | `tests/parser/phone-transcripts.test.ts`, `tests/parser/review-regressions.test.ts` |
| 29 Nov 23:41:19, 22:13:48 | har piece | **हरपीज**, **हर्पीज** | Spelling variant (run together) | Read as "हर पीस" (PR #42) | `tests/parser/review-regressions.test.ts` |
| 29 Nov 23:40:19 | saat ya aath | **साथिया** आठ … | Two words fused | Split back into साथ + या, so the app asks which rate (PR #48) | `tests/parser/review-regressions.test.ts` |
| 29 Nov 23:41:19, 23:42:38 | saat (7) | **साथ** ("with") | Different word | **Not mapped.** साथ could be 7, 60 or "with", so the app asks; it never picks a value (PR #42) | `tests/parser/review-regressions.test.ts` |
| 29 Nov 22:13:48 | sau (100) | **शॉप** ("shop") | Different word | **Not mapped.** The app asks for the piece count and keeps the rate and amount it heard | `tests/parser/phone-transcripts.test.ts` |
| 29 Nov 22:15:04 | chhe ya saat | **660** | A different number | **Not mappable**: it is a valid number. The read-back says ₹660 a piece and, because that is above ₹100, asks an extra question before she can confirm (PR #50) | `tests/parser/readback-rate-sanity.test.ts` |
| 29 Nov 22:10:06 | (P13 sentence) | Showpiece lamps | Not a mis-hearing | Chrome's page translation was on and translated the heard text. Nothing to map; turn translation off when testing | (none) |

Spelling variants found by running expected recogniser output through the parser, not from a logged run, are in PR #64: चालिस 40, पचीस 25, बाइस 22, तेइस 23, चौबिस 24.

When a new run logs a mis-hearing, add a row here and one regression test.
