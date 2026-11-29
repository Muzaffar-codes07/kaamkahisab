# Brief: Tuhin, language part (lane B)

Paste this whole file into your Claude and your Codex. It tells them what you own, what they must not touch, and when each piece is due.

## What you own

You build the language part. It turns what she said into fields or a question, and gives the Hindi wording for every reply. It is pure code, so it never speaks, saves, reads storage, keeps a clock or picks a batch.

- `src/parser/`: `parse(words, context)` returns one `ParseResult`.
- `src/speech-text/`: `formatReply(replyId, values)` returns the Hindi text for a reply. Muzaffar's workflow decides when to speak it and shows the same words as captions.
- `tests/parser/`: your tests, including the acceptance cases.

Edit only these three folders. Everything else belongs to Muzaffar or Vedanshu.

One exception: `tests/contract.test.ts` has a placeholder check for each of your two functions, `parser.parse` and `speech-text.formatReply`. Each check expects the function to throw "not implemented", so it fails once your code works.

- In the PR that implements a function, replace its check with one showing the function works. Don't just delete it; the end of that file shows how Muzaffar did his.
- Change only those two checks, and nothing else in that file.
- Vedanshu edits his own checks in the same file. If you both change it at once, whoever merges second pulls `main` and fixes the small conflict.

## The contract

`src/contract.ts` is frozen. It holds every type that crosses between the three parts, and your functions must match it exactly: `ParseContext`, `ParseResult`, `BatchTarget`, `ClarificationField`, `ReplyId`, `ReplyValues` and `ExplanationRow` (for the Hisaab samjhao sentence).

- Don't edit `src/contract.ts`, `package.json`, the lockfile or the tooling. If you need a change, ask Muzaffar, with the reason and the tests it affects. He makes the change and posts the new commit in the team chat; pull it before you go on.
- `parse` never chooses a batch. If she names one ("batch teen"), return it as `{ kind: "spoken", reference }` and Muzaffar's workflow resolves it. No reference and no selection means a `clarify` for `batch`, even when only one batch exists.
- Money is always whole paise: ₹6 is `600`, and "dedh rupaya" is `150`. Never round or clamp; anything unclear becomes a `clarify`.

## Setup

1. Install Node.js 24 (the repo's `.nvmrc` says 24), git, and Docker Desktop (you need it for the Mon 12:00 clean-clone test).
2. Clone the public repo: `git clone https://github.com/Muzaffar-codes07/kaamkahisab.git`. You don't need to wait for an invite.
3. In the repo folder, run:

| Command | What it does |
|---|---|
| `npm ci` | Installs the exact pinned packages |
| `npm test` | Runs every test once (vitest) |
| `npm run typecheck` | Type-checks the whole repo |
| `npm run build` | Builds the app into `dist/` |
| `npm run dev` | Starts the app at `http://localhost:5173` |

On Windows, always run tests through `npm test`. It starts vitest with the drive letter in upper case, because a lower-case `c:\` path makes every suite fail.

4. By Sun 10:30, post in the team chat that you can install, run the tests, push a branch and open a PR.

## The worked example

Everyone builds against the same numbers, exported as `WORKED_EXAMPLE` in `src/contract.ts`: 20 pieces at ₹6 is ₹120 (`12000` paise), and ₹40 (`4000`) received leaves ₹80 (`8000`). The read-back for it, from the TRD, is: "Aapne bataya: bees piece, chhe rupaye har piece, chaalis rupaye mile. Aapke hisaab se assi rupaye baaki. Sahi hai?"

## Your acceptance cases

You own the 24 language cases, P01 to P24, in `tests/fixtures/acceptance-inventory.json`. Each one shows up as a `todo` in `tests/parser/acceptance.test.ts`. Replace each todo with a real test as the code lands.

- The expected answers are frozen. Never edit the fixture or its checksum. If you think an answer is wrong, tell Muzaffar; only a decision he records changes it.
- The fixture describes meaning, not exact output shapes. Map each case onto the contract types. For example, P05's "ask for received" is `{ kind: "clarify", field: "receivedPaise", reason: "missing", fields: { pieces: 20, ratePaise: 600 } }`: the question keeps the values she already gave.

## When things are due

| By | What |
|---|---|
| Sun 12:30 | First small PR: P01 becomes fields, the P04 rate correction works, and P05's missing payment gets a question. Your Codex adds the tests to the same PR. |
| Sun 16:00 | The rest of the language part: every command (including Hisaab samjhao, replay, confirm and cancel), received versus handed over (P11, P12), Hindi number words both ways, and every read-back and question sentence. All 24 cases pass. |
| Sun 19:30 to 21:00 | Once the core flow is on `main`, run the app in Chrome on your laptop and speak your 4 test sentences (below). |
| Sun 20:00 | The Hisaab samjhao sentence ("Bees piece, chhe rupaye har piece: ek sau bees rupaye. Aapne bataya chaalis rupaye mile. Assi rupaye baaki."), built from `ExplanationRow`s, so it doesn't wait for Vedanshu's code. |
| Sun 23:00 | The per-dozen and per-hundred rate guard (P15 to P18). "Sau" as a plain number must still work (P13, P14). |

## Your 4 test sentences

These come from `docs/test-sentences.md`. Log every attempt in `docs/test-log.md` using the template there.

| ID | Say | Expected |
|---|---|---|
| P13 | Sau piece diye, chhe rupaye har piece, sau rupaye mile | 100 pieces, ₹6, ₹100 received, ₹500 remaining |
| P15 | Chaubees piece diye, tees rupaye darjan, kuch nahi mila | Asks what the rate is for; nothing saved |
| P11 | Bees piece aaye | Asks whether the pieces came in or were handed over |
| P10 | Chhe ya saat (after the app asks for the rate) | Asks six or seven; picks neither |

## Pull requests and reviews

- Work on a branch named `tuhin/<topic>` and open a PR into `main`. If Muzaffar has added you as a collaborator, push the branch to the repo; otherwise fork it on GitHub, push to your fork and open the PR from there. Nobody's agent pushes to `main`; Muzaffar merges.
- Keep PRs small and send them early. CI (install, typecheck, tests, build) must be green.
- Muzaffar's Codex reviews your PRs as they arrive. Reviews recommend; Muzaffar decides.
- Your Codex reviews each of Muzaffar's PRs within an hour of it arriving, including his workflow tests.
- Never put keys, secrets or `.env` files in the repo.
