# Brief: Vedanshu, money and saving (lane C)

Paste this whole file into your Codex. It tells it what you own, what it must not touch, and when each piece is due.

## What you own

You build the money and saving part: exact paise maths and checks, saving each batch in the browser, reading it back before it counts, and reporting what really happened.

- `src/money/`: `calculate(draft)` returns totals or the reasons a draft is invalid, and `explain(batch)` returns the Hisaab samjhao rows for a saved batch.
- `src/store/`: `apply(change, options?)`, `lookup(change)`, `readBatch(id)`, `listBatches()` and `subscribeToExternalChanges(listener)`.
- `tests/money-store/`: your tests, including the acceptance cases.

Edit only these three folders. Everything else belongs to Muzaffar or Tuhin.

One exception: `tests/contract.test.ts` has 9 placeholder checks for your functions. They cover `money.calculate`, `money.explain`, the three `store.apply` checks, `store.lookup`, `store.readBatch`, `store.listBatches` and `store.subscribeToExternalChanges`. Each check expects the function to throw "not implemented", so it fails once your code works.

- In the PR that implements a function, replace its check with one showing the function works. Don't just delete it; the end of that file shows how Muzaffar did his.
- Functions you haven't implemented yet keep their checks.
- Change only those 9 checks, and nothing else in that file.
- Tuhin edits his own checks in the same file. If you both change it at once, whoever merges second pulls `main` and fixes the small conflict.

## The contract

`src/contract.ts` is frozen. It holds every type that crosses between the three parts, and your functions must match it exactly: `Batch`, `BatchValues`, `DraftValues`, `FrozenChange`, `HistoryEntry`, `CalculationResult`, `ValidationCode`, `ExplanationRow`, `ApplyResult`, `ApplyOptions`, `SaveSimulation`, `LookupResult`, `ReadBatchResult`, `ListBatchesResult` and `ExternalStorageChange`.

- Don't edit `src/contract.ts`, `package.json`, the lockfile or the tooling. If you need a change, ask Muzaffar, with the reason and the tests it affects. He makes the change and posts the new commit in the team chat; pull it before you go on.
- Read the comments in `src/contract.ts`, because they are the rules:
  - a retry keeps every field;
  - the same op ID with a different payload is `CONFLICT`;
  - `ABSENT` needs a conclusive valid read;
  - a failed or corrupt read is `UNREADABLE`.

## How saving works (TRD §5)

- **Storage:** one JSON value per batch at the key `kkh.batch.<id>`, written with a single `setItem`.
- **Already applied:** before writing, read and validate the current record. If its `appliedOpIds` already has this op ID with matching history, return `VERIFIED` without applying it again.
- **Conflict:** a stale `expectedRevision`, or a reused op ID with different data, is `CONFLICT`. Never overwrite a newer record.
- **Write, then verify:** write the changed fields, `revision`, `history` and `appliedOpIds` together. Read the record back and check them before returning `VERIFIED`.
- **Failure outcomes:** a failure known before the write is `KNOWN_FAILED`. An error after a write that may have landed, or a lost acknowledgement, is `UNVERIFIED`.
- **Demo switches:** they come in through `options.simulate`.
  - `"fail_before_write"` writes nothing and gives `KNOWN_FAILED`.
  - `"ack_lost_after_write"` writes once and then returns `UNVERIFIED`.
  - `lookup` is never simulated.
- **Unreadable records:** report a record that can't be read as unreadable. Never delete it, reset it or guess a balance for it.
- **Money rules:** money is whole paise and must stay a safe integer. Received can't exceed the total, and there are no half pieces. Never round, clamp or invent a zero.

Testing tip: localStorage isn't in the test environment by default. One way round this is to write the store against a small `Storage`-like interface, use an in-memory fake in tests, and use the real `window.localStorage` in the app.

## Setup

1. Install Node.js 24 (the repo's `.nvmrc` says 24) and git.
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

Everyone builds against the same numbers, exported as `WORKED_EXAMPLE` in `src/contract.ts`: 20 pieces at ₹6 (`600` paise) is ₹120 (`12000`), and ₹40 (`4000`) received leaves ₹80 (`8000`). Rejected pieces are recorded but never reduce the money.

## Your acceptance cases

You own the 12 money cases in `tests/fixtures/acceptance-inventory.json`: arithmetic A01 to A04 and validation A05 to A12. Each one shows up as a `todo` in `tests/money-store/acceptance.test.ts`. Replace each todo with a real test as the code lands. The save-failure cases (W03 to W05 and W08) are Muzaffar's workflow tests, but they rely on your store behaving as described above.

- The expected answers are frozen. Never edit the fixture or its checksum. If you think an answer is wrong, tell Muzaffar; only a decision he records changes it.
- A12's `missing_receipt` maps to the contract's `missing_field` on `receivedPaise`.

## When things are due

| By | What |
|---|---|
| Sun 12:30 | First small PR: exact paise maths (20 × ₹6 = ₹120; ₹120 − ₹40 = ₹80), the checks (received can't exceed the total; no half pieces), and a simple save and read in memory, with tests. |
| Sun 16:00 | Real saving in the browser: op IDs, read-back before `VERIFIED`, the three outcomes, lookup before any retry, the two simulation switches, and unreadable records shown, not wiped. All 12 money cases and the failure tests pass. |
| Sun 19:30 to 21:00 | Once the core flow is on `main`, run the app in Chrome on your laptop and speak your 4 test sentences (below). |
| Sun 20:00 | `explain(batch)`: the Hisaab samjhao rows from a saved batch (pieces × rate, minus received, equals remaining). Tuhin turns them into the spoken sentence, and Muzaffar shows them on screen. |

Your deck tasks are in the team plan: draft v1 by Sun 23:00, a draft to Muzaffar's Codex by Mon 10:00, and the finished PDF by Mon 16:30 for its 17:00 check.

## Your 4 test sentences

These come from `docs/test-sentences.md`. Log every attempt in `docs/test-log.md` using the template there.

| ID | Say | Expected |
|---|---|---|
| P21 | Batch teen mein pachaas rupaye aur mile (saved batch 3) | Adds ₹50 once: ₹90 received, ₹30 remaining; needs confirmation |
| P22 | Do piece reject hue (batch 3 selected) | Rejected count 2; ₹80 remaining unchanged |
| P23 | Is batch ka kitna baaki hai (nothing selected) | Asks which batch |
| P08 | Dedh rupaya (after the app asks for the rate) | Rate ₹1.50 |

## Pull requests and reviews

- Work on a branch named `vedanshu/<topic>` and open a PR into `main`. If Muzaffar has added you as a collaborator, push the branch to the repo; otherwise fork it on GitHub, push to your fork and open the PR from there. Nobody's agent pushes to `main`; Muzaffar merges.
- Keep PRs small and send them early. CI (install, typecheck, tests, build) must be green.
- Muzaffar's Codex reviews your PRs as they arrive. Reviews recommend; Muzaffar decides.
- Never put keys, secrets or `.env` files in the repo.
