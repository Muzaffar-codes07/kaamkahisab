# KaamKaHisab

A worker-held spoken wage card. A home-based garment worker says, in Hindi, how many pieces she handed over, the rate per piece and what she was paid. The app reads everything back, saves it only after she says "haan", and can explain her own calculation on demand.

**Status:** all three parts are built and joined, and the full test suite passes. The core flow has been run end to end with a real microphone on an Android phone in Chrome (see [`docs/test-log.md`](docs/test-log.md)).

## What it does

1. She holds the talk button and says the batch, for example "Bees piece diye, chhe rupaye har piece, chaalis rupaye mile".
2. The app reads the figures and the balance back in Hindi: "आपने बताया: बीस पीस, छह रुपये हर पीस, चालीस रुपये मिले। आपके हिसाब से अस्सी रुपये बाकी। सही है?"
3. She corrects any figure by voice, or says "haan, sahi hai". Nothing is saved before that.
4. Later she can pick a saved batch and ask for the remaining balance, add a payment, or say "hisaab samjhao" to hear the calculation step by step. Right after a save, that batch is already selected.

Around that core flow:

- **What she is owed, at a glance:** every batch shows its "₹ बाकी", newest first, and a **कुल बाकी** card on top adds up what is still owed across all batches.
- **Ask the total by voice:** "कुल कितना बाकी है?" (or "सब मिलाकर कितना बाकी?") answers, for example, "तीन बैच मिलाकर कुल चार सौ पंद्रह रुपये बाकी।" No batch is selected. A record that can't be read or doesn't calculate is left out and the reply says so, and a total too large to be exact is never stated.
- **Proof she can send:** a selected batch has a written statement (pieces × rate, received, remaining) with **WhatsApp पर भेजें** and **कॉपी करें**.
- **Backup she controls:** **हिसाब का बैकअप** saves every batch, with its history, to one file, and restores it on a new phone. Restore re-checks every record and never overwrites a different batch.
- **On her home screen, even offline:** the app can be installed like an app (Chrome's "Add to Home screen" / "Install app") and opens without a network, showing her saved hisaab; the keypad works offline.
- **Choosing a batch by voice:** when the app asks "कौन सा बैच?", she can say its number ("बैच दो", or just "दो") or "दूसरा" for the second batch in the list as shown. A number that matches no batch is asked again, never guessed.
- **Hear and feel when it listens:** a short tone and vibration when the mic opens, and a tone when it closes.
- **Who gave the work:** she can type the contractor's name on a saved batch (**ठेकेदार का नाम**, with names she used before suggested). The list shows it, the कुल बाकी card splits what is owed by contractor, the statement names them, and backups keep the names. A name never changes a figure.
- **A contractor's whole account in one message:** on a named batch, **"रमेश सेठ का पूरा हिसाब"** lists every batch she did for him, oldest first, with the total he still owes, ready to send on WhatsApp or copy. A batch whose figures don't check out is listed but never added, and a total too large to be exact is never stated.
- **Hindi first, English if she wants:** every label, button and status line is in Devanagari by default, the same script as the spoken replies. The **हिं / EN** switch shows the screen in English and reads back with an English voice; she still speaks in Hindi. When voice fails, she reads what to do next in plain words (for example "माइक की इजाज़त नहीं मिली…"); the technical detail is folded away for support.
- **Her week and her stock:** the home screen shows the last 7 days' earnings and payments and a weekly chart, and "इस हफ़्ते कितना कमाया?" answers by voice. **माल** keeps count of pieces that came in and went out ("बीस पीस आए" asks whether it was stock or work). Stock is kept apart from money and never adds earnings.

If a figure is missing or unclear, the app asks for that one figure and keeps the others. A typed keypad does the same job when speech isn't available; typed figures also need her read-back confirmation.

When Chrome hears a sound-alike for a number (साथ "with" for सात "seven", बीच for बीस), the app looks at Chrome's other guesses for the same audio. It uses one only when the first guess wasn't understood and every understood guess gives the same figures. It never does so when any guess heard "या", and consent ("हाँ") only ever comes from the first guess. The read-back still asks "सही है?" before anything is saved.

## How to use KaamKaHisab

Open https://tuhin-void.github.io/kaamkahisab/?demo in Chrome and allow the microphone. These screenshots are from a laptop; on a phone the same screens fit one column, with the talk button (**दबाकर बोलें**) in the bottom bar and **?** for help at the top.

**1. Say the batch.** Hold **दबाए रखें और बोलें** (or the green sphere), wait for "सुन रहे हैं…", say *"Bees piece diye, chhe rupaye har piece, chaalis rupaye mile"*, then let go.

![Home screen: hold the talk button and speak; the total owed and recent batches are on top](docs/images/how-to/1-home.jpg)

**2. Check the read-back, then confirm.** The app speaks every figure back and shows them on a draft card. Nothing is saved yet. If a figure is wrong, hold **बदलना है** and say the fix (*"Chhe nahi, saat rupaye"*), or tap the line. When it's right, say *"Haan, sahi hai"* or tap **हाँ, सही है**. **रहने दो** discards the draft.

![Read-back: the draft card with every figure, and the buttons to confirm, change or discard](docs/images/how-to/2-confirm.jpg)

**3. Come back to a batch.** In **पुराना काम**, tap a batch. **सुनें** reads it again, **समझाओ** explains the calculation (*"20 × ₹7 = ₹140, उसमें से ₹40 मिले"*), and **इसमें बोलें** lets her speak about this batch, for example *"Batch ek mein pachaas rupaye aur mile"* to add a payment. Below, she can type who gave the work and send the batch's statement on WhatsApp.

![A saved batch: hear it, have it explained, or speak a payment; the contractor's name below](docs/images/how-to/3-batch.jpg)

**4. Help and settings.** **मदद** has the language switch, the sentences she can say, and the backup file for moving to a new phone. With `?demo`, it also has the **डेमो स्विच** that make the next save fail, to show that a failed save never says "सेव हो गया".

![Help: language, backup and the demo switches](docs/images/how-to/4-help.jpg)

## Run it with Docker

You need Docker. No `.env` file and no keys are required.

```sh
docker compose up
```

The first run builds the image, and the build runs the typecheck, the tests and the production build. After pulling new code, use `docker compose up --build`. Then open:

- the app: http://localhost:8080
- the speech test page: http://localhost:8080/speech-test.html

To check that both pages are served, run `node scripts/smoke.mjs http://localhost:8080` while it's up. Stop it with `docker compose down`.

## Run it with Node

You need Node.js 24 (see `.nvmrc`).

| Command | What it does |
|---|---|
| `npm ci` | Installs the exact pinned packages |
| `npm run dev` | Starts the app at http://localhost:5173 |
| `npm test` | Runs every test once (vitest) |
| `npm run typecheck` | Type-checks the whole repo |
| `npm run build` | Builds the app into `dist/` |
| `npm run preview` | Serves the built `dist/` locally |

On Windows, run tests through `npm test`. It starts vitest with an upper-case drive letter, because a lower-case `c:\` working directory makes every suite fail.

## Live link

**https://tuhin-void.github.io/kaamkahisab/** is the app over HTTPS, so on a phone the microphone works and the app can be installed. For judges and first-time visitors, use **https://tuhin-void.github.io/kaamkahisab/?demo** (the sample hisaab). The speech test page is at `/kaamkahisab/speech-test.html`.

It is served by GitHub Pages from Tuhin's fork, `Tuhin-void/kaamkahisab`, because only a repository admin can turn Pages on here. The fork runs this repository's own manual workflow, **Deploy to GitHub Pages**. To publish the latest `main`:

```sh
gh repo sync Tuhin-void/kaamkahisab
gh workflow run pages.yml -R Tuhin-void/kaamkahisab --ref main
```

If an admin turns Pages on for this repository (**Settings → Pages → Source: GitHub Actions**), the same workflow publishes to <https://muzaffar-codes07.github.io/kaamkahisab/>.

## Demo data (for showcasing)

Six weeks of a home worker's hisaab that shows every screen: 12 batches across 3 contractors (and one with no name), payments on later days, fully paid batches, an old due, rejected pieces, a rate correction, typed and spoken entries, and stock coming in and going out. Dates are relative to the day it's loaded, so "last 7 days" and the weekly chart are never empty. Every record is built with the store's own rules and checked by its decoder.

**Anywhere the app runs (live link, Docker, dev server):** open it with `?demo` at the end, for example https://tuhin-void.github.io/kaamkahisab/?demo, and tap **"नमूना हिसाब भरें"** on an empty hisaab. Everything is marked **नमूना**, it never goes into a backup, and **"नमूना हटाएँ"** removes exactly the sample.

**On any phone or browser, as real records:** generate a backup file and restore it.

```sh
npm ci                # once
npm run demo:seed     # writes demo-data/kaamkahisab-demo-backup-YYYY-MM-DD.json
```

Copy the file to the phone (WhatsApp or USB), then open the app → **मदद** → **हिसाब का बैकअप** → **बैकअप फ़ाइल से वापस लाइए** and pick it. Run the script shortly before you show the app, so the dates are fresh. To clear the demo afterwards, clear the site's data in the browser.

## Speech and privacy

- **Hearing:** the app uses the browser's own speech recognition, set to Hindi (`hi-IN`). Chrome only allows the microphone on `localhost` or HTTPS.
- **Which browser:** use **Chrome on an Android phone** (tested). On a laptop, use **Google Chrome**. Chromium and Brave don't have Google's speech service, so recognition fails with a network error there (the app says so in Hindi and the keypad works). Google Chrome on Linux has no Hindi voice unless `speech-dispatcher` with a Hindi voice is installed, so replies show as captions only; that is the designed fallback, and she confirms from the screen.
- **Speaking:** replies are written in Devanagari and spoken with the browser's Hindi voice. If a reply can't be spoken, it stays on screen as a caption and she confirms from that.
- **Where speech is processed:** the browser may send her audio to its speech service, and spoken replies may use a network voice. So spoken figures can leave the device, even though saved records don't.
- **Saved records:** they stay in this browser's `localStorage`, one JSON value per batch, plus a separate value for each contractor name she gives. There is no account, no server and no encryption, and anyone holding the unlocked phone can see them. Clearing the browser's data deletes them, unless she has made a backup file.
- **Sharing and backup:** nothing leaves the phone unless she chooses to. "WhatsApp पर भेजें" opens her phone's share sheet, or WhatsApp, with the statement text; the backup is a file she keeps.
- **Offline:** the installed app and her records open without a network, but speech recognition is the browser's online service, so offline she uses the keypad.
- **What is not used:** no language model decides values, totals, confirmation or success. Every calculation is plain code on whole paise.

## How the code is split

| Part | Owner | Folders |
|---|---|---|
| App, speech and workflow | Muzaffar | `src/app`, `src/speech`, `src/workflow`, `tests/workflow` |
| Language (parser and Hindi replies) | Tuhin | `src/parser`, `src/speech-text`, `tests/parser` |
| Money and saving | Vedanshu | `src/money`, `src/store`, `tests/money-store` |

The parts talk only through the types in [`src/contract.ts`](src/contract.ts). Each lane's brief is in [`docs/briefs/`](docs/briefs/).

## Rules for changes

- **The contract is frozen.** Changes to `src/contract.ts`, the package files or the tooling go through Muzaffar, together with the tests they affect. Each change is announced in the team chat with its commit.
- **Pull requests only.** Work goes in through PRs, which must pass CI (install, typecheck, tests, build). Nobody pushes to `main` directly.
- **Frozen expected answers.** The 44 acceptance cases in [`tests/fixtures/acceptance-inventory.json`](tests/fixtures/acceptance-inventory.json) are checksummed. An expected answer changes only by a recorded decision, never to make code pass.
- **No secrets.** Keys, secrets and `.env` files never go in the repo.

## Testing with real speech

**On an Android phone,** with USB debugging on and the phone plugged in:

1. Run `npm run dev` on the laptop.
2. Forward the port, either with `adb reverse tcp:5173 tcp:5173` or with Chrome's port forwarding at `chrome://inspect/#devices` (5173 → localhost:5173).
3. Open http://localhost:5173 in Chrome on the phone and allow the microphone.

If the page is blank after pulling new packages, restart the dev server with `npm run dev -- --force`.

**The demo link** is the app with `?demo` at the end of the address (for example `http://localhost:8080/?demo`). It adds two things that workers never see:
- **A sample hisaab** for first-time visitors. On an empty hisaab, "नमूना हिसाब भरें" loads 3 batches and 2 contractors (₹415 owed). Every sample batch and statement is marked **नमूना**, it is never part of a backup, and "नमूना हटाएँ" removes exactly the sample, leaving any real batch.
- **The save-outcome simulations:** under **मदद → डेमो स्विच**, a save that fails before writing, or a lost acknowledgement. Neither ever shows "सेव हो गया".
- **A sentence picker** ("सिम्युलेशन — बोलने की जगह एक वाक्य चुनें") under the talk button, for trying the flow without a microphone. Each sentence goes through the real parser; it doesn't count as a voice run.

[`docs/test-sentences.md`](docs/test-sentences.md) lists 12 sentences to speak into a real microphone, four per person, each tied to an acceptance case. Every attempt is logged in [`docs/test-log.md`](docs/test-log.md). Typed or injected transcripts don't count as voice runs.

## Known limits

- **Misheard numbers:** Chrome's recogniser sometimes writes a number as a different word or number. In logged runs, "sau" (100) came out as "शॉप", and "chhe ya saat" (six or seven) as "660". The parser never turns an unknown word into a number, so it asks for that figure again. Chrome also sometimes writes बच for "batch"; the app reads it as बैच only when a batch number follows. A misheard number that is still a number can reach the draft, so the full read-back before saving is the last check, and a rate above ₹100 a piece gets an extra question in it. See [`docs/test-log.md`](docs/test-log.md).
- **Per-dozen or per-hundred rates:** these aren't converted. The app says so and asks for the rate per piece.
- **No automatic sync:** records live in the browser that saved them. Moving them is a backup file she makes and restores; a batch on the new phone with the same number as one in the file is kept, and the file's copy is skipped.
- **Speech needs a network:** Chrome's recognition is an online service. Offline, the app opens and the keypad works.
- **Contractor names are typed, not spoken:** the recogniser is unreliable with people's names, so a name is typed once per batch (earlier names are suggested).
