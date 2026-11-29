import { expect, it } from "vitest";
import type { ExternalStorageChange } from "../../src/contract";
import { subscribeToExternalChanges } from "../../src/store";
import { withMemoryStorage } from "./memory-storage";

it("forwards local batch edits and clears while ignoring unrelated storage changes", () => {
  withMemoryStorage(({ browser, storage }) => {
    const changes: ExternalStorageChange[] = [];
    const unsubscribe = subscribeToExternalChanges((change) => changes.push(change));
    function dispatch(key: string | null, storageArea: unknown = storage) {
      browser.dispatchEvent(Object.assign(new Event("storage"), { key, storageArea }));
    }

    dispatch("settings");
    dispatch("kkh.batch.3", {});
    dispatch("kkh.batch.3");
    dispatch(null);
    unsubscribe();
    dispatch("kkh.batch.4");

    expect(changes).toEqual([
      { key: "kkh.batch.3", batchId: "3" },
      { key: null, batchId: null },
    ]);
  });
});
