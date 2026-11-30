// Lane A: the runtime's record actions beside the money workflow: backup and restore, contractor
// names, the demo sample, and re-reading the side records (names, sample ids, stock). Each action
// re-reads what it changed, so every screen shows the stored values, never a stale copy.
import type { SampleResult } from "../store/sample";
import type { AppActions, AppPorts, AppView } from "./runtime-types";

export interface RecordContext {
  readonly ports: AppPorts;
  readonly isDisposed: () => boolean;
  readonly update: (patch: Partial<AppView>) => void;
  readonly fail: (cause: unknown) => void;
  /** Tells the workflow that batch records changed outside it: it reloads them and re-reads the list. */
  readonly storageChanged: () => void;
}

export type RecordActions = Pick<AppActions, "exportBackup" | "importBackup" | "setContractor" | "loadSample" | "removeSample">;

export function createRecordActions(ctx: RecordContext): { readonly refreshSide: () => void; readonly actions: RecordActions } {
  const { ports, update, fail } = ctx;
  const store = ports.store;

  /** Contractor names, sample ids and stock, as stored now. */
  function refreshSide(): void {
    try { if (store.readContractors) update({ contractors: store.readContractors() }); } catch (cause) { fail(cause); }
    try { if (store.readSampleIds) update({ sampleIds: store.readSampleIds() }); } catch (cause) { fail(cause); }
    try { if (store.listStock) update({ stockRecords: store.listStock() }); } catch (cause) { fail(cause); }
  }

  /** A sample load or removal changed batches outside the workflow: re-read them as a storage change would. */
  function sampleAction(run: (() => SampleResult) | undefined): SampleResult {
    if (ctx.isDisposed() || !run) return { status: "UNAVAILABLE" };
    let result: SampleResult;
    try { result = run(); } catch (cause) { fail(cause); return { status: "UNAVAILABLE" }; }
    if (result.status === "LOADED" || result.status === "REMOVED") ctx.storageChanged();
    refreshSide();
    return result;
  }

  const actions: RecordActions = {
    exportBackup: () => {
      if (ctx.isDisposed() || !store.exportBackup) return { status: "UNAVAILABLE", reason: "Backup is not available here." };
      try { return store.exportBackup(); } catch (cause) { fail(cause); return { status: "UNAVAILABLE", reason: "The backup could not be made." }; }
    },
    importBackup: (text) => {
      const none = { added: 0, alreadyHere: 0, conflicts: 0, invalid: 0 };
      if (ctx.isDisposed() || !store.importBackup) return { status: "UNAVAILABLE", ...none, reason: "Restore is not available here." };
      try {
        const summary = store.importBackup(text);
        // New batches arrived outside the workflow: re-read them as a storage change would.
        if (summary.added > 0) ctx.storageChanged();
        refreshSide(); // names and stock may have come back even when no batch did
        return summary;
      } catch (cause) { fail(cause); return { status: "UNAVAILABLE", ...none, reason: "The backup could not be restored." }; }
    },
    setContractor: (batchId, name) => {
      if (ctx.isDisposed() || !store.setContractor) return "UNAVAILABLE";
      try { return store.setContractor(batchId, name); } catch (cause) { fail(cause); return "UNAVAILABLE"; } finally { refreshSide(); }
    },
    loadSample: () => sampleAction(store.loadSample),
    removeSample: () => sampleAction(store.removeSample),
  };
  return { refreshSide, actions };
}
