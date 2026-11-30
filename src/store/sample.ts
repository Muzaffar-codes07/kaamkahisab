// Lane C sample hisaab for the demo link (?demo): three clearly marked sample batches with two
// contractors, so a first-time visitor sees what the app does without speaking. Loaded only on
// an explicit tap and only into an empty hisaab, written through the normal verified store
// writes, removed in one tap, and never included in a backup. The ids are kept under kkh.sample.
import type { ApplyResult, BatchValues, FrozenChange } from "../contract";
import { setContractor } from "./contractors";

const SAMPLE_KEY = "kkh.sample";
const batchPrefix = "kkh.batch.";
const contractorPrefix = "kkh.contractor.";
const HOUR = 3_600_000;

export type SampleResult =
  | { readonly status: "LOADED" | "REMOVED"; readonly count: number }
  | { readonly status: "ALREADY" | "NOT_EMPTY" | "NONE" | "UNAVAILABLE" };

/** रमेश सेठ owes ₹80 + ₹210, सलमा बी ₹125 (2 rejected pieces): ₹415 in all. */
const SAMPLES: readonly { readonly values: BatchValues; readonly contractor: string; readonly hoursAgo: number }[] = [
  { values: { pieces: 20, rejectedCount: 0, ratePaise: 600, receivedPaise: 4000, source: "typed" }, contractor: "रमेश सेठ", hoursAgo: 50 },
  { values: { pieces: 50, rejectedCount: 2, ratePaise: 450, receivedPaise: 10000, source: "typed" }, contractor: "सलमा बी", hoursAgo: 26 },
  { values: { pieces: 30, rejectedCount: 0, ratePaise: 700, receivedPaise: 0, source: "typed" }, contractor: "रमेश सेठ", hoursAgo: 3 },
];

function browserStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

function batchKeys(storage: Storage): string[] {
  const keys: string[] = [];
  for (let index = 0, length = storage.length; index < length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith(batchPrefix)) keys.push(key);
  }
  return keys;
}

/** The ids of the sample batches now saved; [] when there is no sample or it can't be read. */
export function readSampleIds(): readonly string[] {
  const storage = browserStorage();
  if (!storage) return [];
  try {
    const value: unknown = JSON.parse(storage.getItem(SAMPLE_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && /^\d+$/.test(id)) : [];
  } catch {
    return [];
  }
}

function removeIds(storage: Storage, ids: readonly string[]): void {
  for (const id of ids) { storage.removeItem(batchPrefix + id); storage.removeItem(contractorPrefix + id); }
}

/** Loads the sample into an empty hisaab only: a real batch is never mixed with sample ones.
 * `write` is the store's verified apply (passed in by src/store/index.ts, avoiding an import cycle). */
export function loadSampleWith(write: (change: FrozenChange) => ApplyResult, now: Date = new Date()): SampleResult {
  const storage = browserStorage();
  if (!storage) return { status: "UNAVAILABLE" };
  try {
    if (readSampleIds().length) return { status: "ALREADY" };
    if (batchKeys(storage).length) return { status: "NOT_EMPTY" };
    const ids: string[] = [];
    for (const [index, sample] of SAMPLES.entries()) {
      const batchId = String(index + 1), createdAt = new Date(now.getTime() - sample.hoursAgo * HOUR).toISOString();
      const change: FrozenChange = { kind: "create", batchId, opId: `sample-${batchId}-${now.getTime()}`, expectedRevision: null, payload: { ...sample.values, createdAt } };
      if (write(change).status !== "VERIFIED") { removeIds(storage, ids); return { status: "UNAVAILABLE" }; }
      ids.push(batchId);
      setContractor(batchId, sample.contractor);
    }
    storage.setItem(SAMPLE_KEY, JSON.stringify(ids));
    return { status: "LOADED", count: ids.length };
  } catch {
    return { status: "UNAVAILABLE" };
  }
}

/** Removes exactly the sample batches and their names; real batches are never touched. */
export function removeSample(): SampleResult {
  const storage = browserStorage();
  if (!storage) return { status: "UNAVAILABLE" };
  const ids = readSampleIds();
  if (!ids.length) return { status: "NONE" };
  try {
    removeIds(storage, ids);
    storage.removeItem(SAMPLE_KEY);
    return { status: "REMOVED", count: ids.length };
  } catch {
    return { status: "UNAVAILABLE" };
  }
}
