# ADR 0001: The workflow is pure transitions with injected reads

- **Status:** Accepted
- **Date:** 2026-11-29

## Context

The workflow decides when her "haan" may save, so it must be testable without a browser, a parser or a real store. The frozen contract defines `transition(model, event)` and a `WorkflowModel` too small for the deduplication, cancel and storage-change state the guards need.

## Decision

- `transition` is pure: every side effect (parse, reply, apply, lookup, stop_mic, reload_records) comes back as a `WorkflowEffect` for the app to carry out.
- An optional third argument, `deps`, supplies outside reads: `calculate`, `explain`, `readBatch`, `listBatches`, `now` and `newId`. Two-argument calls use `defaultDeps`, which wires in `src/money`, `src/store`, the clock and `crypto`.
- Lane A's extra state lives in `ControllerModel extends WorkflowModel`, inside `src/workflow`, so the contract stays untouched.

## Consequences

- The tests use honest stand-ins (`tests/workflow/fakes.ts`) and never mock other lanes' folders.
- The app must keep the `ControllerModel` that each transition returns, and run the effects itself.
- The real store must produce the same outcomes as `FakeStore`, or the tests prove less than they seem to.
