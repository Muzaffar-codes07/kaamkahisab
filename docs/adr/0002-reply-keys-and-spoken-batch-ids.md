# ADR 0002: Fixed reply value keys and speakable batch IDs

- **Status:** Accepted
- **Date:** 2026-11-29

## Context

The contract types reply values as a loose record and spoken batch references as a free-form string. Lane A fills in the values and resolves the references; lane B formats the replies and parses her speech. Without a shared convention, the two lanes would drift apart silently.

## Decision

- `REPLY_VALUE_KEYS` in `src/workflow/index.ts` lists each reply's value keys, with money in paise. A read-back with no `kind` is a new batch; amendments add `kind` and `batchId`, and payments also add `deltaPaise`. Tests fail on any key not on the list.
- Batch IDs are sequential numbers ("1", "2", "3"), so they can be spoken.
- The parser returns spoken references as digits ("batch teen" → `"3"`). The workflow accepts one only if it matches exactly one record, counting unreadable ones.

## Consequences

- Lane B must follow these keys and the digit form.
- A new reply value means updating `REPLY_VALUE_KEYS` together with lane B.
- If storage can't be read, a new batch gets a random ID, which can't be spoken.
