// Lane C: who gave the work. A name she types for a saved batch, kept beside the batch
// (kkh.contractor.<id>), never inside it: the batch record, its history and the frozen contract
// are unchanged, and a name never touches a figure. Names are not watched for changes from other
// tabs (the external-change listener reads batch keys only).
import { isId } from "./records";

const prefix = "kkh.contractor.";
const batchPrefix = "kkh.batch.";
export const MAX_CONTRACTOR_NAME = 40;

/** Batch id → contractor name. Built without a prototype, so any id is a plain key. */
export type Contractors = Readonly<Record<string, string>>;
export type SetContractorResult = "SAVED" | "CLEARED" | "NO_BATCH" | "UNAVAILABLE";

function browserStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

/** Trimmed, single-spaced, without control or text-direction characters, at most 40 characters. */
export function cleanContractorName(value: unknown): string {
  if (typeof value !== "string") return "";
  const plain = value.replace(/[\u0000-\u001F\u007F-\u009F‎‏‪-‮⁦-⁩]/g, " ").replace(/\s+/g, " ").trim();
  return [...plain].slice(0, MAX_CONTRACTOR_NAME).join("").trim();
}

export function emptyContractors(): Record<string, string> {
  return Object.create(null) as Record<string, string>;
}

/** Every saved name. Unreadable storage gives no names, never an error. */
export function readContractors(): Contractors {
  const names = emptyContractors();
  const storage = browserStorage();
  if (!storage) return names;
  try {
    for (let index = 0, length = storage.length; index < length; index += 1) {
      const key = storage.key(index);
      if (!key?.startsWith(prefix)) continue;
      const id = key.slice(prefix.length), name = cleanContractorName(storage.getItem(key));
      if (isId(id) && name) names[id] = name;
    }
  } catch { /* no names rather than a broken screen */ }
  return names;
}

/** Names a saved batch; an empty name removes it. Read back after writing, like every store write. */
export function setContractor(batchId: string, name: string): SetContractorResult {
  const storage = browserStorage();
  if (!storage) return "UNAVAILABLE";
  try {
    if (!isId(batchId) || storage.getItem(batchPrefix + batchId) === null) return "NO_BATCH";
    const key = prefix + batchId, clean = cleanContractorName(name);
    if (!clean) {
      storage.removeItem(key);
      return storage.getItem(key) === null ? "CLEARED" : "UNAVAILABLE";
    }
    storage.setItem(key, clean);
    return storage.getItem(key) === clean ? "SAVED" : "UNAVAILABLE";
  } catch {
    return "UNAVAILABLE";
  }
}
