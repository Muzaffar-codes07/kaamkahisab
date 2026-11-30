# Phone reply listening checklist (#29)

Prepared from main ee02e6e on 30 Nov 2026. **Listening pass done on 30 Nov 2026 by Vedanshu for the 27 rows in Round 2 scope, and a caption check of the same 27 on the live app (see below); the other 70 rows are not in Round 2 scope and stay blank.** These are synthetic wording examples, not real-microphone attempts and not evidence for #19.

Dynamic replies have infinitely many numeric combinations. This inventory covers every formatReply ID, its distinct sentence/clarification branches, missing-figure fallbacks, and each rupees wording form in src/speech-text/index.ts using concrete example figures. Numbers and captions below are generated from the source. Repeated source text used by several branches may occur more than once. Character counts count Unicode code points, including spaces and punctuation; they are not audio durations.

Listen on the Android phone with its hi-IN voice and app speech rate (0.9). Record date/time IST, device/browser, voice name, tested commit, playback method and row keys in the owner report. For each row leave the verdict empty until the owner reports **ok**, **long**, or **unnatural**. If audio is unavailable, record that as a blocker in the report and leave the verdict empty. A written review is not a listening verdict. Agreed = yes conservatively protects the whole reply containing an agreed fragment; it does not authorize editing that text.

Use the listed app route when available. Cancel unconfirmed edits between scenarios and restore the specified saved batch. Several error/defensive branches have **no reliable direct phone UI path**. For those, hear the exact text using the same phone hi-IN TTS (for example a temporary diagnostic controlled from developer tools); record that playback method. The existing /speech-test.html speaks only its fixed P01 sentence and cannot play these rows as-is. No arbitrary-text player is claimed to exist in the deployed app. If this playback cannot be arranged, these rows remain pending and #29 cannot yet close.

| Key | Call (reply ID, values / paise) | Exact text to hear | Phone route | Characters | Agreed | Verdict |
|---|---|---|---|---:|---|---|
| intro | `["intro",{}]` | नमस्ते। बटन दबाकर बोलिए: कितने पीस दिए, हर पीस कितने रुपये का, और कितने रुपये मिले। | Never spoken. Since #78 it is shown as the caption when the app opens with no saved batches (see Findings after the listening pass). | 83 | no | ok |
| replay_offer | `["replay_offer",{}]` | फिर से सुनना हो तो 'फिर से सुनाओ' बोलिए। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 40 | no |  |
| incoming_or_handed_over | `["incoming_or_handed_over",{}]` | ये पीस आपने वापस दिए, या आपको मिले? | Say: Bees piece aaye. | 35 | yes | ok |
| incoming_not_supported | `["incoming_not_supported",{}]` | अभी सिर्फ़ आपके दिए हुए पीस का हिसाब लिखा जाता है। आए हुए पीस से कोई बैच नहीं बना। | After the incoming question, say the pieces came to you. | 82 | no | ok |
| not_understood | `["not_understood",{}]` | माफ़ कीजिए, समझ नहीं आया। फिर से बोलिए। | Say an unrelated phrase; observe the actual reply. | 39 | no | unnatural |
| cancelled | `["cancelled",{}]` | कुछ सेव नहीं हुआ। | During an unconfirmed draft say: Rehne do. | 17 | yes | unnatural |
| voice_unavailable | `["voice_unavailable",{}]` | आवाज़ नहीं पकड़ी गई, नंबर बटन से लिखिए। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 39 | yes |  |
| tts_unavailable | `["tts_unavailable",{}]` | बोलकर सुनाने वाली आवाज़ नहीं मिली। जवाब स्क्रीन पर पढ़िए। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 57 | no |  |
| save_failed | `["save_failed",{}]` | सेव नहीं हुआ। आपका हिसाब अभी सिर्फ़ स्क्रीन पर है। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 50 | yes |  |
| unverified.numeric | `["unverified",{"batchId":"3"}]` | पक्का नहीं। बैच तीन में बदलाव सेव हुआ या नहीं, अभी जाँच रहे हैं। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 64 | yes |  |
| unverified.fallback | `["unverified",{}]` | पक्का नहीं। यह बैच में बदलाव सेव हुआ या नहीं, अभी जाँच रहे हैं। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 63 | yes |  |
| conflict | `["conflict",{"batchId":"3"}]` | बैच तीन इस बीच बदल गया, इसलिए यह बदलाव सेव नहीं हुआ। देखकर फिर से बोलिए। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 72 | no |  |
| clarify.pieces.missing | `["clarify_field",{"field":"pieces","reason":"missing"}]` | कितने पीस दिए? | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 14 | no |  |
| clarify.pieces.ambiguous | `["clarify_field",{"field":"pieces","reason":"ambiguous"}]` | पीस की गिनती साफ़ नहीं सुनाई दी। कितने पीस दिए, एक संख्या बोलिए। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 64 | no |  |
| clarify.pieces.invalid | `["clarify_field",{"field":"pieces","reason":"invalid"}]` | पीस पूरे होने चाहिए। कितने पीस दिए, फिर से बोलिए। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 49 | no |  |
| clarify.ratePaise.missing | `["clarify_field",{"field":"ratePaise","reason":"missing"}]` | हर पीस कितने रुपये का है? | New batch: Bees piece diye, chaalis rupaye mile. | 25 | yes | ok |
| clarify.ratePaise.ambiguous | `["clarify_field",{"field":"ratePaise","reason":"ambiguous"}]` | रेट साफ़ नहीं सुनाई दिया। हर पीस का एक रेट बोलिए। | At the rate question say: Chhe ya saat. | 49 | no | ok |
| clarify.ratePaise.invalid | `["clarify_field",{"field":"ratePaise","reason":"invalid"}]` | यह रेट सही नहीं लगा। हर पीस का रेट रुपये और पैसे में फिर से बोलिए। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 66 | no |  |
| clarify.receivedPaise.missing | `["clarify_field",{"field":"receivedPaise","reason":"missing"}]` | कुछ पैसे मिले? नहीं तो 'कुछ नहीं' बोलिए। | New batch: Bees piece diye, chhe rupaye har piece. | 40 | yes | ok |
| clarify.receivedPaise.ambiguous | `["clarify_field",{"field":"receivedPaise","reason":"ambiguous"}]` | मिली रकम साफ़ नहीं सुनाई दी। कितने रुपये मिले, एक रकम बोलिए। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 60 | no |  |
| clarify.receivedPaise.invalid | `["clarify_field",{"field":"receivedPaise","reason":"invalid"}]` | मिली रकम सही नहीं लगी। फिर से बोलिए, कितने रुपये मिले। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 54 | no | ok |
| clarify.rejectedCount.missing | `["clarify_field",{"field":"rejectedCount","reason":"missing"}]` | कितने पीस रिजेक्ट हुए? | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 22 | no |  |
| clarify.rejectedCount.ambiguous | `["clarify_field",{"field":"rejectedCount","reason":"ambiguous"}]` | रिजेक्ट पीस की गिनती साफ़ नहीं सुनाई दी। एक संख्या बोलिए। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 57 | no |  |
| clarify.rejectedCount.invalid | `["clarify_field",{"field":"rejectedCount","reason":"invalid"}]` | रिजेक्ट पीस पूरे होने चाहिए और कुल पीस से ज़्यादा नहीं। फिर से बोलिए। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 69 | no |  |
| clarify.batch.missing | `["clarify_field",{"field":"batch","reason":"missing"}]` | कौन सा बैच? स्क्रीन पर चुनिए, बैच नंबर बोलिए जैसे दो, या सूची में दूसरा कहिए। पूरी बात भी फिर से बोल सकती हैं। | Clear batch selection; say: Is batch ka kitna baaki hai (P23). | 110 | no | ok |
| clarify.batch.ambiguous | `["clarify_field",{"field":"batch","reason":"ambiguous"}]` | यह नंबर एक से ज़्यादा बैच से मिलता है। स्क्रीन पर बैच चुनिए। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 60 | no |  |
| clarify.batch.invalid | `["clarify_field",{"field":"batch","reason":"invalid"}]` | इस नंबर का कोई बैच नहीं मिला। स्क्रीन पर बैच चुनिए, या सही नंबर के साथ फिर से बोलिए। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 84 | no |  |
| clarify.correction_field | `["clarify_field",{"field":"correction_field"}]` | क्या बदलना है: पीस, रेट या मिले पैसे? | During read-back say a correction with no clear field. | 37 | no | ok |
| clarify.fallback | `["clarify_field",{"field":"unknown"}]` | माफ़ कीजिए, एक बात फिर से बोलिए। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 32 | no |  |
| basis.dozen | `["unsupported_rate_basis",{"basis":"dozen"}]` | दर्जन के हिसाब से रेट अभी नहीं लिखा जाता। एक पीस का रेट बोलिए। | New batch: Chaubees piece diye, tees rupaye darjan, kuch nahi mila. | 62 | no | ok |
| basis.per_100 | `["unsupported_rate_basis",{"basis":"per_100"}]` | सौ पीस के हिसाब से रेट अभी नहीं लिखा जाता। एक पीस का रेट बोलिए। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 63 | no |  |
| basis.unknown | `["unsupported_rate_basis",{"basis":"unknown"}]` | यह रेट कितने पीस का है, समझ नहीं आया। एक पीस का रेट बोलिए। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 58 | no |  |
| readback.create | `["readback",{"batchId":"3","pieces":20,"ratePaise":600,"receivedPaise":4000,"remainingPaise":8000}]` | आपने बताया: बीस पीस, छह रुपये हर पीस, चालीस रुपये मिले। आपके हिसाब से अस्सी रुपये बाकी। सही है? | New batch: Bees piece diye, chhe rupaye har piece, chaalis rupaye mile. Do not confirm. | 95 | yes | ok |
| readback.create.empty | `["readback",{}]` | आपने बताया: । बाकी रकम अभी पक्की नहीं बता सकते। सही है? | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 55 | yes |  |
| readback.create.zero | `["readback",{"batchId":"3","pieces":20,"ratePaise":600,"receivedPaise":0,"remainingPaise":12000}]` | आपने बताया: बीस पीस, छह रुपये हर पीस, कुछ नहीं मिला। आपके हिसाब से एक सौ बीस रुपये बाकी। सही है? | New batch: Bees piece diye, chhe rupaye har piece, kuch nahi mila. | 96 | yes | ok |
| readback.create.high_rate | `["readback",{"batchId":"3","pieces":20,"ratePaise":10100,"receivedPaise":4000,"remainingPaise":198000}]` | आपने बताया: बीस पीस, एक सौ एक रुपये हर पीस, चालीस रुपये मिले। आपके हिसाब से एक हज़ार नौ सौ अस्सी रुपये बाकी। हर पीस का रेट सौ रुपये से ज़्यादा है। सही है? | New batch: Bees piece diye, ek sau ek rupaye har piece, chaalis rupaye mile. | 154 | yes | ok |
| readback.create.rejected | `["readback",{"batchId":"3","pieces":20,"ratePaise":600,"receivedPaise":4000,"remainingPaise":8000,"rejectedCount":2}]` | आपने बताया: बीस पीस, छह रुपये हर पीस, चालीस रुपये मिले। दो पीस रिजेक्ट दर्ज हैं, इनसे पैसे नहीं कटे। आपके हिसाब से अस्सी रुपये बाकी। सही है? | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 140 | yes |  |
| readback.correct_rate | `["readback",{"batchId":"3","pieces":20,"ratePaise":700,"receivedPaise":4000,"remainingPaise":10000,"kind":"correct_rate"}]` | बैच तीन का नया रेट: सात रुपये हर पीस। बीस पीस, चालीस रुपये मिले। अब एक सौ रुपये बाकी। सही है? | Saved batch 3: Batch teen ka rate saat rupaye. Do not confirm. | 93 | no | unnatural |
| readback.correct_rate.missing | `["readback",{"kind":"correct_rate"}]` | यह बैच का रेट बदलना है। बाकी रकम अभी पक्की नहीं बता सकते। सही है? | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 65 | no |  |
| readback.add_payment | `["readback",{"batchId":"3","pieces":20,"ratePaise":600,"receivedPaise":9000,"remainingPaise":3000,"kind":"add_payment","deltaPaise":5000}]` | बैच तीन में पचास रुपये और मिले। कुल नब्बे रुपये मिले। अब तीस रुपये बाकी। सही है? | P21: Batch teen mein pachaas rupaye aur mile. Do not confirm. | 80 | no | unnatural |
| readback.add_payment.zero | `["readback",{"batchId":"3","pieces":20,"ratePaise":600,"receivedPaise":0,"remainingPaise":12000,"kind":"add_payment","deltaPaise":0}]` | बैच तीन में शून्य रुपये और मिले। कुल कुछ नहीं मिला। अब एक सौ बीस रुपये बाकी। सही है? | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 84 | no |  |
| readback.add_payment.missing | `["readback",{"kind":"add_payment"}]` | बाकी रकम अभी पक्की नहीं बता सकते। सही है? | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 41 | no |  |
| readback.set_rejected.2 | `["readback",{"batchId":"3","pieces":20,"ratePaise":600,"receivedPaise":4000,"remainingPaise":8000,"kind":"set_rejected","rejectedCount":2}]` | बैच तीन में दो पीस रिजेक्ट। इनसे पैसे नहीं कटेंगे। अब भी अस्सी रुपये बाकी। सही है? | Select saved batch 3; say: Do piece reject hue (P22). Do not confirm. | 82 | no | ok |
| readback.set_rejected.0 | `["readback",{"batchId":"3","pieces":20,"ratePaise":600,"receivedPaise":4000,"remainingPaise":8000,"kind":"set_rejected","rejectedCount":0}]` | बैच तीन में कोई पीस रिजेक्ट नहीं। इनसे पैसे नहीं कटेंगे। अब भी अस्सी रुपये बाकी। सही है? | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 88 | no |  |
| readback.set_rejected.missing | `["readback",{"batchId":"3","pieces":20,"ratePaise":600,"receivedPaise":4000,"remainingPaise":8000,"kind":"set_rejected"}]` | बैच तीन में रिजेक्ट पीस बदलने हैं। इनसे पैसे नहीं कटेंगे। अब भी अस्सी रुपये बाकी। सही है? | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 89 | no |  |
| saved.remaining | `["saved",{"batchId":"3","pieces":20,"ratePaise":600,"receivedPaise":4000,"remainingPaise":8000}]` | सेव हो गया। बैच तीन: अस्सी रुपये बाकी। | Confirm a correct draft only when you intend to save it. | 38 | yes | ok |
| saved.zero | `["saved",{"batchId":"3","remainingPaise":0}]` | सेव हो गया। बैच तीन: कुछ बाकी नहीं। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 35 | yes |  |
| saved.missing | `["saved",{}]` | सेव हो गया। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 11 | yes |  |
| balance.full | `["query_balance",{"batchId":"3","pieces":20,"ratePaise":600,"receivedPaise":4000,"remainingPaise":8000}]` | बैच तीन: बीस पीस, छह रुपये हर पीस, चालीस रुपये मिले। अस्सी रुपये बाकी। | Select saved batch 3 (20 / INR6 / INR40), ask: Kitna baaki hai. | 70 | no | ok |
| balance.rejected | `["query_balance",{"batchId":"3","pieces":20,"ratePaise":600,"receivedPaise":4000,"remainingPaise":8000,"rejectedCount":2}]` | बैच तीन: बीस पीस, छह रुपये हर पीस, चालीस रुपये मिले। दो पीस रिजेक्ट दर्ज हैं, इनसे पैसे नहीं कटे। अस्सी रुपये बाकी। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 115 | no |  |
| balance.zero | `["query_balance",{"batchId":"3","pieces":20,"ratePaise":600,"receivedPaise":4000,"remainingPaise":0}]` | बैच तीन: बीस पीस, छह रुपये हर पीस, चालीस रुपये मिले। कुछ बाकी नहीं। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 67 | no |  |
| balance.missing | `["query_balance",{}]` | यह बैच। बाकी रकम अभी पक्की नहीं बता सकते। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 41 | no |  |
| total.unreadable | `["total_owed",{"status":"unreadable"}]` | हिसाब पढ़ा नहीं जा सका, इसलिए कुल बाकी अभी नहीं बता सकते। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 57 | no |  |
| total.too_large | `["total_owed",{"status":"too_large"}]` | कुल रकम इतनी बड़ी है कि पक्का जोड़ नहीं बता सकते। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 49 | no |  |
| total.unknown | `["total_owed",{"status":"unknown"}]` | कुल बाकी अभी पक्का नहीं बता सकते। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 33 | no |  |
| total.empty | `["total_owed",{"status":"ok","batchCount":0,"totalPaise":0}]` | अभी कोई बैच सेव नहीं है। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 24 | no |  |
| total.none_included | `["total_owed",{"status":"ok","batchCount":0,"totalPaise":0,"skippedCount":1}]` | कोई बैच जोड़ा नहीं जा सका। एक रिकॉर्ड जोड़ा नहीं जा सका, वह इसमें नहीं है। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 74 | no |  |
| total.one | `["total_owed",{"status":"ok","batchCount":1,"totalPaise":8000}]` | एक बैच मिलाकर कुल अस्सी रुपये बाकी। | With matching saved batches, say: Kul kitna baaki hai. | 35 | no | ok |
| total.many | `["total_owed",{"status":"ok","batchCount":3,"totalPaise":24000}]` | तीन बैच मिलाकर कुल दो सौ चालीस रुपये बाकी। | With matching saved batches, say: Kul kitna baaki hai. | 42 | no | ok |
| total.zero | `["total_owed",{"status":"ok","batchCount":3,"totalPaise":0}]` | तीन बैच मिलाकर कुछ बाकी नहीं। | With matching saved batches, say: Kul kitna baaki hai. | 29 | no | ok |
| total.skip_one | `["total_owed",{"status":"ok","batchCount":3,"totalPaise":24000,"skippedCount":1}]` | तीन बैच मिलाकर कुल दो सौ चालीस रुपये बाकी। एक रिकॉर्ड जोड़ा नहीं जा सका, वह इसमें नहीं है। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 90 | no |  |
| total.skip_many | `["total_owed",{"status":"ok","batchCount":3,"totalPaise":24000,"skippedCount":2}]` | तीन बैच मिलाकर कुल दो सौ चालीस रुपये बाकी। दो रिकॉर्ड जोड़े नहीं जा सके, वे इसमें नहीं हैं। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 91 | no |  |
| gross.full | `["explain_gross",{"pieces":20,"ratePaise":600,"grossPaise":12000}]` | बीस पीस, छह रुपये हर पीस: एक सौ बीस रुपये। | Select saved batch 3; Hisaab samjhao (first sentence). | 42 | yes | ok |
| gross.no_head | `["explain_gross",{"grossPaise":12000}]` | कुल एक सौ बीस रुपये। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 20 | yes |  |
| gross.no_total | `["explain_gross",{"pieces":20,"ratePaise":600}]` | बीस पीस, छह रुपये हर पीस। कुल रकम पक्की नहीं। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 45 | yes |  |
| gross.empty | `["explain_gross",{}]` | कुल रकम पक्की नहीं। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 19 | yes |  |
| received.4000 | `["explain_received",{"receivedPaise":4000}]` | आपने बताया चालीस रुपये मिले। | Select saved batch 3; Hisaab samjhao (received sentence). | 28 | no | ok |
| received.0 | `["explain_received",{"receivedPaise":0}]` | आपने बताया कुछ नहीं मिला। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 25 | no |  |
| received.100 | `["explain_received",{"receivedPaise":100}]` | आपने बताया एक रुपया मिला। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 25 | no |  |
| received.125 | `["explain_received",{"receivedPaise":125}]` | आपने बताया सवा रुपया मिला। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 26 | no |  |
| received.1 | `["explain_received",{"receivedPaise":1}]` | आपने बताया एक पैसा मिला। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 24 | no |  |
| received.missing | `["explain_received",{}]` | मिली रकम पक्की नहीं। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 20 | no |  |
| remaining.8000 | `["explain_remaining",{"remainingPaise":8000}]` | अस्सी रुपये बाकी। | Select saved batch 3; Hisaab samjhao (remaining sentence). | 17 | no | ok |
| remaining.0 | `["explain_remaining",{"remainingPaise":0}]` | कुछ बाकी नहीं। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 14 | no |  |
| remaining.missing | `["explain_remaining",{}]` | बाकी रकम अभी पक्की नहीं बता सकते। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 33 | no |  |
| rejected.some | `["rejected_count",{"rejectedCount":2}]` | दो पीस रिजेक्ट दर्ज हैं, इनसे पैसे नहीं कटे। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 44 | no |  |
| rejected.none | `["rejected_count",{}]` | कोई पीस रिजेक्ट दर्ज नहीं। | Explain a saved batch with no rejected pieces. | 26 | no | ok |
| record.missing | `["unreadable_record",{"batchId":"3","status":"missing"}]` | बैच तीन नहीं मिला। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 18 | no |  |
| record.unreadable | `["unreadable_record",{"batchId":"3","status":"unreadable"}]` | बैच तीन पढ़ा नहीं जा सका, इसलिए उसका हिसाब नहीं बता सकते। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 57 | no |  |
| default | `["__unknown__",{}]` | माफ़ कीजिए, समझ नहीं आया। फिर से बोलिए। | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 39 | no |  |
| money.0 | `["rupees",0]` | शून्य रुपये | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 11 | no |  |
| money.100 | `["rupees",100]` | एक रुपया | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 8 | no |  |
| money.600 | `["rupees",600]` | छह रुपये | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 8 | no |  |
| money.150 | `["rupees",150]` | डेढ़ रुपये | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 10 | no |  |
| money.250 | `["rupees",250]` | ढाई रुपये | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 9 | no |  |
| money.350 | `["rupees",350]` | साढ़े तीन रुपये | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 15 | no |  |
| money.125 | `["rupees",125]` | सवा रुपया | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 9 | no |  |
| money.225 | `["rupees",225]` | सवा दो रुपये | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 12 | no |  |
| money.175 | `["rupees",175]` | पौने दो रुपये | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 13 | no |  |
| money.75 | `["rupees",75]` | पचहत्तर पैसे | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 12 | no |  |
| money.25 | `["rupees",25]` | पच्चीस पैसे | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 11 | no |  |
| money.1 | `["rupees",1]` | एक पैसा | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 7 | no |  |
| money.101 | `["rupees",101]` | एक रुपये एक पैसा | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 16 | no |  |
| money.102 | `["rupees",102]` | एक रुपये दो पैसे | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 16 | no |  |
| money.9975 | `["rupees",9975]` | निन्यानवे रुपये पचहत्तर पैसे | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 28 | no |  |
| money.-1 | `["rupees",-1]` | -1 पैसे | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 7 | no |  |
| money.1.5 | `["rupees",1.5]` | 1.5 पैसे | Playback: no reliable direct phone UI path; hear this exact row via hi-IN TTS. | 8 | no |  |

## Listening pass (30 Nov 2026)

- **Who and where:** Vedanshu marked the 27 rows on the phone-check page; the owner relayed the report. Its header shows Windows Chrome, "Microsoft Kalpana - Hindi (India)", rate 0.9, 30 Nov 20:35 IST, which is the browser the page ran in. Which device and voice the audio was heard on was not recorded.
- **Scope:** 27 rows, the 26 with an app route plus `clarify.receivedPaise.invalid` (reached by P08's setup; see the 19:02:56 row in [`test-log.md`](test-log.md)). The owner chose this scope ("go with b"). `intro` was in it because the checklist gave it an app route, which turned out to be wrong at the time (see Findings after the listening pass); its "ok" judges the text as played on the page.
- **Result:** 27 marks: 23 ok and 4 unnatural, 0 long. The 4 unnatural marks are not judgements of those replies' text: each note says the reply could not be reached in the app, so the mark records that attempt and not how the reply sounds.

The four "unnatural" marks describe what the app did when the reply was tried by speaking, not the reply's wording, so none is reworded. Each is logged as a finding:

| Key | Note in the verdict report (verbatim) | What it shows |
|---|---|---|
| `not_understood` | it asked kitne pees diye | Recognition and parsing, not wording. The owner's screenshots show the app asking for the piece count after a correction with no read-back open (test log, 30 Nov 19:53) |
| `cancelled` | i said 6 nahi 7 rupae i pasted the output and attached the img | Recognition, not wording. Chrome wrote "छे नहीं साथ रुपए" (साथ for saat); with no read-back open the app asked for the piece count (test log, 30 Nov 19:53) |
| `readback.correct_rate` | Doesnt read out this reply at all , i dont think its identifying it attaching this img as well | Parsing in context, not wording. "बैच तीन का रेट ₹7" got the piece-count question (test log, 30 Nov 20:19). On its own, with no draft open, the parser reads it as a rate change on batch 3; the app's state at the time isn't visible. Separately, "…रेट सात रुपये कर दो" asks for the piece count because दो is read as a possible number (fixed after the pass by #79; see [`misheard.md`](misheard.md)) |
| `readback.add_payment` | it aint identifying "batch" if batch comes then teen comes out as team in hindi  im attaching the img | Recognition, not wording. Chrome wrote बच for बैच, so the app said it didn't understand (test log, 30 Nov 20:21; also Vedanshu's 18:56–18:57 rows). Since #80, बच followed by a batch number is read as बैच ([`misheard.md`](misheard.md)) |

## Caption check on the live app (Vedanshu, 30 Nov 20:32–20:55 IST)

Vedanshu spoke to the live app (built from 86295d0) on a CPH2661, Android 16, Chrome 158, and captured every on-screen caption and app state over USB debugging. The raw capture is [`evidence/2026-11-30-vedanshu-live-replies.jsonl`](evidence/2026-11-30-vedanshu-live-replies.jsonl). It records captions, not audio, so it shows what the app says, not how it sounds.

**26 of 27 replies appeared, with the exact checklist text.** `intro` never appeared. `readback.correct_rate` and `readback.add_payment` both appeared (the payment after selecting batch 3 and saying "Pachaas rupaye aur mile"), so the four not-reached notes above are about recognition on those attempts, not replies the app can't give. The 19:02:59 IST entry in the earlier real-mic capture ([`evidence/2026-11-30-vedanshu-real-mic.jsonl`](evidence/2026-11-30-vedanshu-real-mic.jsonl)) also shows the P08 sequence: डेढ़ रुपया, then "मिली रकम सही नहीं लगी", then the ₹1.50 / ₹1.50 read-back.

| Key | First seen (IST) |
|---|---|
| `intro` | never appeared |
| `incoming_or_handed_over` | 20:36:28 |
| `incoming_not_supported` | 20:36:38 |
| `not_understood` | 20:37:10 |
| `cancelled` | 20:38:00 |
| `clarify.ratePaise.missing` | 20:37:22 |
| `clarify.ratePaise.ambiguous` | 20:37:30 |
| `clarify.receivedPaise.missing` | 20:38:45 |
| `clarify.receivedPaise.invalid` | 20:39:48 |
| `clarify.batch.missing` | 20:41:02 |
| `clarify.correction_field` | 20:41:40 |
| `basis.dozen` | 20:40:37 |
| `readback.create` | 20:41:22 |
| `readback.create.zero` | 20:39:01 |
| `readback.create.high_rate` | 20:42:20 |
| `readback.correct_rate` | 20:45:58 |
| `readback.add_payment` | 20:49:26 |
| `readback.set_rejected.2` | 20:46:23 |
| `saved.remaining` | 20:44:41 |
| `balance.full` | 20:45:45 |
| `total.one` | 20:43:36 |
| `total.many` | 20:44:48 |
| `total.zero` | 20:54:45 |
| `gross.full` | 20:45:10 |
| `received.4000` | 20:45:10 |
| `remaining.8000` | 20:45:10 |
| `rejected.none` | 20:45:10 |

## Findings after the listening pass

- **Fixed (#78): `intro` was never shown.** At the time of the caption check, nothing in `src/app` or `src/workflow` emitted an `intro` reply. Now, when the app opens with no saved batches, the intro is shown as the caption and is not spoken; her first press of the talk button clears it. This is not on the live link (built from 86295d0).
- **Fixed (#79): "…रेट सात रुपये कर दो" asked for the piece count.** "कर दो" is now read as "do it", not 2. See [`misheard.md`](misheard.md).

## Not in Round 2 scope

These 70 rows are outside the Round 2 scope the owner chose ("go with b"), so their verdicts stay blank. The checklist gave them no app route, but that doesn't mean none can be reached: `clarify.pieces.ambiguous` appeared in the owner's 19:53 and 20:19 runs. The rows: `replay_offer`, `voice_unavailable`, `tts_unavailable`, `save_failed`, `unverified.numeric`, `unverified.fallback`, `conflict`, `clarify.pieces.missing`, `clarify.pieces.ambiguous`, `clarify.pieces.invalid`, `clarify.ratePaise.invalid`, `clarify.receivedPaise.ambiguous`, `clarify.rejectedCount.missing`, `clarify.rejectedCount.ambiguous`, `clarify.rejectedCount.invalid`, `clarify.batch.ambiguous`, `clarify.batch.invalid`, `clarify.fallback`, `basis.per_100`, `basis.unknown`, `readback.create.empty`, `readback.create.rejected`, `readback.correct_rate.missing`, `readback.add_payment.zero`, `readback.add_payment.missing`, `readback.set_rejected.0`, `readback.set_rejected.missing`, `saved.zero`, `saved.missing`, `balance.rejected`, `balance.zero`, `balance.missing`, `total.unreadable`, `total.too_large`, `total.unknown`, `total.empty`, `total.none_included`, `total.skip_one`, `total.skip_many`, `gross.no_head`, `gross.no_total`, `gross.empty`, `received.0`, `received.100`, `received.125`, `received.1`, `received.missing`, `remaining.0`, `remaining.missing`, `rejected.some`, `record.missing`, `record.unreadable`, `default`, `money.0`, `money.100`, `money.600`, `money.150`, `money.250`, `money.350`, `money.125`, `money.225`, `money.175`, `money.75`, `money.25`, `money.1`, `money.101`, `money.102`, `money.9975`, `money.-1`, `money.1.5`.

## Reproduce the inventory

From the repo root in PowerShell, run the fenced JavaScript below through the installed Node and TypeScript only (no dependency install). This checks exact generated text and lengths, unique keys, all reply IDs, all 15 field/reason questions, valid filled verdicts, and the sample/row count. This is a wording inventory check; the owner's actual hearing of every row must be verified separately.

Command to execute this document's verification block:

~~~powershell
$doc = Get-Content -LiteralPath docs/reply-listening.md -Raw
$code = [regex]::Match($doc, '(?s)<!-- verify-listening-start -->\s*~~~javascript\r?\n(.*?)\r?\n~~~').Groups[1].Value
if (-not $code) { throw 'Missing verification block' }
$code | node --input-type=module
if ($LASTEXITCODE -ne 0) { throw 'Listening inventory check failed' }
~~~

<!-- verify-listening-start -->
~~~javascript
import fs from 'node:fs';
import ts from 'typescript';
function load(file, dependency = () => { throw Error('Unexpected import'); }) {
  const exports = {};
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('require','exports',js)(dependency,exports);
  return exports;
}
const numbers = load('src/speech-text/hindi-numbers.ts');
const api = load('src/speech-text/index.ts', name => { if(name === './hindi-numbers') return numbers; throw Error(name); });
const doc = fs.readFileSync('docs/reply-listening.md','utf8');
const rows = doc.split(/\r?\n/).filter(line => /^\| [a-z]/.test(line)).map(line => line.split('|').slice(1,-1).map(s => s.trim()));
const seen = new Set();
for (const [key,call,text,,length,,verdict] of rows) {
  if(seen.has(key)) throw Error('Duplicate key '+key); seen.add(key);
  const [id,values] = JSON.parse(call.slice(1,-1));
  const actual = id === 'rupees' ? api.rupees(values) : api.formatReply(id,values);
  if(actual !== text || Array.from(actual).length !== Number(length)) throw Error('Text/length mismatch '+key);
  if(verdict && !/^(ok|long|unnatural)$/.test(verdict)) throw Error('Invalid verdict '+key);
}
const source = fs.readFileSync('src/speech-text/index.ts','utf8').split('export function formatReply')[1];
const ids = [...source.matchAll(/case "([a-z_]+)":/g)].map(m => m[1]);
const calls = rows.map(r => JSON.parse(r[1].slice(1,-1))[0]);
for(const id of [...ids,'__unknown__']) if(!calls.includes(id)) throw Error('Missing reply ID '+id);
for(const field of ['pieces','ratePaise','receivedPaise','rejectedCount','batch']) for(const reason of ['missing','ambiguous','invalid']) if(!seen.has('clarify.'+field+'.'+reason)) throw Error('Missing question variant');
const filled = rows.filter(r => r[6]).length;
console.log(rows.length+' checklist rows = '+rows.length+' reproduced reply/money samples; '+ids.length+' reply IDs + default covered; '+filled+'/'+rows.length+' owner verdicts recorded.');
~~~
<!-- verify-listening-end -->
