# KaamKaHisab

A worker-held spoken wage card. A home-based garment worker says, in Hindi, how many pieces she handed over, the rate per piece and what she was paid. The app reads everything back, saves it only after she says "haan", and can explain her own calculation on demand.

**Status:** the foundation is in place: the shared contract, the 44 designed acceptance cases, a speech test page and a Docker start. The parser, money and saving, and workflow parts are being built now; until they land, the main page is a placeholder.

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

## Speech and privacy

- **Hearing:** the app uses the browser's own speech recognition, set to Hindi (`hi-IN`). Chrome only allows the microphone on `localhost` or HTTPS. To test on an Android phone, use Chrome's USB port forwarding (`chrome://inspect`) so the phone opens the laptop's `localhost`.
- **Where speech is processed:** the browser may send her audio to its speech service, and spoken replies may use a network voice. So spoken figures can leave the device, even though saved records don't.
- **Saved records:** they stay in this browser's `localStorage`, one JSON value per batch. There is no account, no backup and no encryption, and anyone holding the unlocked phone can see them. Clearing the browser's data deletes them.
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

[`docs/test-sentences.md`](docs/test-sentences.md) lists 12 sentences to speak into a real microphone, four per person, each tied to an acceptance case. Every attempt is logged in [`docs/test-log.md`](docs/test-log.md). Typed or injected transcripts don't count as voice runs.
