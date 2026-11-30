# Spoken handover check

Design proposal for the 13 December finale if shortlisted. It covers PRD §7 P1 and its acceptance cases. [Issue #35](https://github.com/Muzaffar-codes07/kaamkahisab/issues/35)

## What the check records

After a worker saves her batch, she can invite the handover agent to report how many pieces she handed over in that same batch. The two counts remain attributed to the person who reported them. The wage card still calculates its balance from the worker’s saved figures. An agent count is a separate declaration and cannot change pieces, rejects, rate, payment, or balance.

The first version compares the number of pieces handed over in the selected batch. An agent’s answer about pieces accepted, pieces rejected, work received for a future order, rate, or payment has a different meaning. Ask for the handed-over count again, or let the worker finish with her account only. If the utterance includes a different batch number, ask which batch it belongs to and require the worker to select the intended batch explicitly.

## Conversation

1. **The worker opens a saved batch and chooses to add an agent count.** Show the batch number and her saved count. Explain that giving a count is optional and that browser speech recognition may process the audio remotely. Start the separate hold-to-talk turn only after the agent agrees to give the count.
2. **Prompt for the handed-over count for that batch.** Accept an explicit whole, nonnegative, safe integer, including an explicit zero. Give a short clarification if the count is missing, ambiguous, or about a different field. A cancellation or recording failure leaves the worker’s account available. If the agent explicitly declines, the worker can record that outcome without a reason.
3. **Read back the result.** Read and show the worker count first, then the agent count or neutral decline. A correction replaces the unconfirmed count and requires a new full read-back. Keep the microphone off while speaking, as in the current flow. Use the same information in captions when speech output is unavailable.
4. **The worker saves the check.** After the full read-back, she uses a separate on-screen confirmation for this check. A shared microphone does not identify the speaker, so a spoken “haan” during the agent turn does not save the check. The existing save verification and uncertain-save lookup apply. After refresh or when reopening the batch, the result remains visible and the worker can replay it.

| Display state | When it applies | Read-back and display |
|---|---|---|
| My account only | The batch has no confirmed comparable agent count. | Show the worker’s count. If she saved an explicit decline, add “Agent declined to give a count.” |
| Different declarations | Both counts refer to this handover and differ. | Read both counts in the same order and keep both visible, with worker and agent labels. |
| Same recorded values | Both counts refer to this handover and are equal. | Keep both labeled values visible. Say that both people reported the same number of pieces. |

## Contract and persistence proposal

- Add a handover result to the saved batch. It contains either an agent-declared handed-over count or an explicit decline. Leave it absent where there is no recorded result. Use the existing saved worker count and batch ID for comparison. Derive the display state at read time. For the first version, accept one confirmed agent count per batch. An earlier decline remains in history if the agent later agrees to give a count.
- Freeze the result as a separate operation after worker confirmation. Use the batch ID, expected revision and operation ID with a single batch write. Extend history replay to check the handover result as well as the unchanged wage values. Reusing the same frozen operation is idempotent. A changed batch revision requires reload and renewed confirmation.
- Propose a new record schema version for batches with a handover result. Current-format batches still open as “My account only”. New backups preserve both declarations and their history. A backup containing a new-format batch declares its format version so older readers reject it as a whole. Current backups still restore, and a conflicting batch on restore stays intact.
- Use the existing browser speech flow. Save only the structured count or decline in the worker’s browser with the operation timestamp. The worker’s shared wage statement continues to report her saved figures. The handover details are available inside the batch and its backup.

Muzaffar owns the consent flow and contract coordination. Tuhin reviews which Hindi answers name the comparable count and writes the neutral replies. Vedanshu owns store validation, history and backup compatibility. Agree the schema and reply changes together before implementation. [Current contract](../src/contract.ts) · [Record validation](../src/store/records.ts) · [Backup and restore](../src/store/backup.ts)

## Acceptance cases

Use a saved batch with 20 pieces handed over at ₹6, ₹40 received, and ₹80 remaining, unless the case specifies otherwise.

| Case | Action | Expected result |
|---|---|---|
| No invitation | Open the saved batch and leave the agent check unopened. | “My account only” with 20 pieces. The app starts no agent listening turn and creates no handover entry. |
| Permission withheld | Open the invitation and skip before the agent agrees. | “My account only”. The microphone stays off and the existing batch remains available. There is no decline entry. |
| Explicit decline | The agent declines. The worker reviews and saves the neutral note. Refresh. | “My account only” and “Agent declined to give a count.” The saved batch has no agent count. |
| Consent after a decline | Reopen a batch with a recorded decline. The agent agrees, reports 20, and the worker confirms. | “Same recorded values” with two labeled counts of 20. The earlier decline remains in history. |
| Missing count | The agent agrees, but the microphone captures no count. | Ask again or let the worker finish with her account only. No zero or decline is recorded. |
| Ambiguous count | The agent says “eighteen or twenty.” | Ask for one count. The worker cannot save a comparison from this answer. |
| Invalid count | The agent reports a fraction, a negative count, or a number outside the safe integer range. | Ask for a valid whole-piece count. The batch and its history stay intact. |
| Explicit zero | The agent says that zero pieces were handed over for this batch and the worker confirms after read-back. | “Different declarations” with both 20 and 0, clearly attributed. The worker’s balance stays ₹80. |
| Different meaning | The agent reports “18 accepted” or “2 rejected,” with no handed-over count. | Ask for the number handed over. The app shows no match or mismatch from that answer. |
| Equal counts | The agent reports 20 pieces for the same handover. The worker confirms after read-back. | “Same recorded values” with both counts visible and labeled. The balance stays ₹80. |
| Different counts | With a real mic, the agent says “अठारह पीस दिए” for the same handover and the worker confirms. Refresh and replay. | “Different declarations”. Replay reads the worker’s 20, then the agent’s 18. Both remain visible. The batch still shows ₹80 remaining. |
| Reopen a confirmed check | Open a batch with a saved agent count and return to the handover check. | Show the confirmed declaration and offer replay. The first version has no second capture for that batch. |
| Wrong batch | Start the check on batch 3. The agent names batch 4. | Ask which batch and wait for explicit worker selection and a read-back tied to that batch. Neither batch receives a result from the ambiguous turn. |
| Correction and consent | The agent corrects 18 to 19 during the draft. A “haan” arrives before the revised read-back finishes. | Save remains unavailable until the revised read-back completes and the worker confirms with the on-screen control. The saved comparison uses 19. |
| Stale revision | Another tab saves a payment after the worker reviews the check. | The stale check conflicts. Reload the batch and require fresh worker confirmation. The payment remains saved and the agent count does not affect the balance. |
| Save outcomes | Force a failure before writing, then simulate a lost acknowledgement on a separate attempt. | The first attempt creates no check and shows a failed save. The second resolves through lookup with the original operation ID and exactly one handover history entry. |
| Legacy and backup round-trip | Open a current-format batch or restore a current-format backup with no handover result. Then back up and restore a new batch with different declarations. | The older batch shows “My account only”. The new batch restores both declared counts and its history. A different batch with the same ID is kept during restore. |
