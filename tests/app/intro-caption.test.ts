// Lane A app runtime: the opening intro (#78). Each test names its rule.
import { describe, expect, it } from "vitest";
import type { ListBatchesResult } from "../../src/contract";
import { fakeFormat, heard, makeRuntime, notImplemented } from "./fakes";

const READABLE_EMPTY: ListBatchesResult = { status: "READABLE", batches: [], unreadable: [] };
const ONE_BATCH = { status: "READABLE", batches: [{} as never], unreadable: [] } as ListBatchesResult;
const store = (listBatches: () => ListBatchesResult) => ({
  apply: notImplemented, lookup: notImplemented, listBatches, subscribeToExternalChanges: () => () => {},
});

describe("app runtime: intro on an empty start (#78)", () => {
  it("opening with no batches shows the intro as the caption and speaks nothing", async () => {
    const { runtime, speech } = makeRuntime({ store: store(() => READABLE_EMPTY) });
    await runtime.idle();
    expect(runtime.view().captions).toEqual([
      { replyId: "intro", values: {}, text: fakeFormat("intro", {}), developerFallback: false },
    ]);
    expect(speech.spoken).toEqual([]);
  });

  it("opening with a saved batch shows no intro", async () => {
    const { runtime, speech } = makeRuntime({ store: store(() => ONE_BATCH) });
    await runtime.idle();
    expect(runtime.view().captions).toEqual([]);
    expect(speech.spoken).toEqual([]);
  });

  it("an unreadable store shows no intro", async () => {
    const { runtime } = makeRuntime({ store: store(() => ({ status: "UNREADABLE", reason: "test" })) });
    await runtime.idle();
    expect(runtime.view().captions).toEqual([]);
  });

  it("speech-text not ready: no intro, no developer caption, nothing spoken", async () => {
    const { runtime, speech } = makeRuntime({ store: store(() => READABLE_EMPTY), formatReply: notImplemented });
    await runtime.idle();
    expect(runtime.view().captions).toEqual([]);
    expect(speech.spoken).toEqual([]);
  });

  it("pressing the talk button clears the intro before anything is heard", async () => {
    const { runtime, speech } = makeRuntime();
    expect(runtime.view().captions.map(c => c.replyId)).toEqual(["intro"]);
    runtime.actions.pressTalk();
    expect(runtime.view().captions).toEqual([]);
    await runtime.idle();
    expect(speech.spoken).toEqual([]);
  });

  it("the first turn replaces the intro with its own reply", async () => {
    const { runtime } = makeRuntime();
    expect(runtime.view().captions.map(c => c.replyId)).toEqual(["intro"]);
    runtime.dispatch(heard("bees piece diye chhe rupaye chaalis mile"));
    await runtime.idle();
    expect(runtime.view().captions.map(c => c.replyId)).toEqual(["readback"]);
  });
});
