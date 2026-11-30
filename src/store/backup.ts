// Lane C backup: every readable saved batch, with its full history, to one JSON file and back.
// Restore re-verifies each record exactly like a normal read and never overwrites a different one.
import type { Batch } from "../contract";
import { cleanContractorName, readContractors, setContractor } from "./contractors";
import { decodeBatch, isId } from "./records";
import { readSampleIds } from "./sample";
import { SHOWCASE_OP_PREFIX } from "./showcase";
import { listStock, restoreStock } from "./stock";

const batchPrefix = "kkh.batch.";
const FORMAT = "kaamkahisab-backup";
const MAX_FILE_CHARS = 5_000_000; // browser storage itself holds about this much
const MAX_BATCHES = 10_000;

export type BackupResult =
  | { readonly status: "OK"; readonly json: string; readonly count: number; readonly skipped: number }
  | { readonly status: "UNAVAILABLE"; readonly reason: string };

export interface RestoreSummary {
  readonly status: "RESTORED" | "INVALID" | "UNAVAILABLE";
  /** Batches written and read back. */
  readonly added: number;
  /** The same batch, identical, was already here. */
  readonly alreadyHere: number;
  /** A different batch with the same number is here: kept, the file's copy skipped. */
  readonly conflicts: number;
  /** Records in the file that failed verification, or could not be written. */
  readonly invalid: number;
  /** Contractor names restored, only for batches that are now the same here and had no name yet. */
  readonly names?: number;
  /** Stock records restored (each operation once). */
  readonly stock?: number;
  readonly reason?: string;
}

function browserStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rejected(reason: string): RestoreSummary {
  return { status: "INVALID", added: 0, alreadyHere: 0, conflicts: 0, invalid: 0, reason };
}

/** Readable batches only: an unreadable record is left out and counted, never "repaired". */
export function exportBackup(now: Date = new Date()): BackupResult {
  const storage = browserStorage();
  if (!storage) return { status: "UNAVAILABLE", reason: "Browser storage is unavailable." };
  const batches: Batch[] = [];
  const sample = new Set(readSampleIds()); // the demo's sample batches are never her backup
  let skipped = 0;
  try {
    for (let index = 0, length = storage.length; index < length; index += 1) {
      const key = storage.key(index);
      if (!key?.startsWith(batchPrefix)) continue;
      const id = key.slice(batchPrefix.length);
      if (sample.has(id)) continue;
      try {
        const raw = storage.getItem(key);
        const batch = raw === null || !isId(id) ? null : decodeBatch(JSON.parse(raw), id);
        if (batch) batches.push(batch);
        else skipped += 1;
      } catch {
        skipped += 1;
      }
    }
  } catch {
    return { status: "UNAVAILABLE", reason: "Browser storage keys could not be read." };
  }
  batches.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  // Optional in version 1: a file without it restores exactly as before.
  const names = readContractors(), contractors: Record<string, string> = {};
  for (const batch of batches) if (names[batch.id]) contractors[batch.id] = names[batch.id]!;
  // Stock (pieces that came in) goes along, optional in version 1 like the names.
  const stock = sample.size ? listStock().filter((r) => !r.opId.startsWith(SHOWCASE_OP_PREFIX)) : listStock();
  const json = JSON.stringify({ format: FORMAT, version: 1, exportedAt: now.toISOString(), batches,
    ...(Object.keys(contractors).length ? { contractors } : {}), ...(stock.length ? { stock } : {}) });
  return { status: "OK", json, count: batches.length, skipped };
}

function sameRecord(existingRaw: string, id: string, serialized: string): boolean {
  try {
    const existing = decodeBatch(JSON.parse(existingRaw), id);
    return existing !== null && JSON.stringify(existing) === serialized;
  } catch {
    return false;
  }
}

export function importBackup(text: string): RestoreSummary {
  if (typeof text !== "string" || text.length === 0 || text.length > MAX_FILE_CHARS) {
    return rejected("The file is empty, too large, or not text.");
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return rejected("The file is not a KaamKaHisab backup.");
  }
  if (!isObject(data) || data.format !== FORMAT || data.version !== 1 || !Array.isArray(data.batches)) {
    return rejected("The file is not a KaamKaHisab backup.");
  }
  if (data.batches.length > MAX_BATCHES) return rejected("The backup has too many batches.");
  const storage = browserStorage();
  if (!storage) return { status: "UNAVAILABLE", added: 0, alreadyHere: 0, conflicts: 0, invalid: 0, reason: "Browser storage is unavailable." };

  let added = 0, alreadyHere = 0, conflicts = 0, invalid = 0;
  const sameHere = new Set<string>(); // added now, or already here identical: the file's name belongs to them
  for (const value of data.batches) {
    const id = isObject(value) ? value.id : undefined;
    const batch = isId(id) ? decodeBatch(value, id) : null;
    if (!batch || !isId(id)) { invalid += 1; continue; }
    const key = batchPrefix + id;
    const serialized = JSON.stringify(batch);
    try {
      const existing = storage.getItem(key);
      if (existing !== null) {
        if (sameRecord(existing, id, serialized)) { alreadyHere += 1; sameHere.add(id); }
        else conflicts += 1;
        continue;
      }
      storage.setItem(key, serialized);
      if (storage.getItem(key) === serialized) { added += 1; sameHere.add(id); }
      else invalid += 1;
    } catch {
      invalid += 1; // e.g. storage full: what was written so far stays, each one verified
    }
  }
  const names = restoreNames(data.contractors, sameHere);
  const stock = restoreStock(data.stock);
  return { status: "RESTORED", added, alreadyHere, conflicts, invalid, ...(names ? { names } : {}), ...(stock ? { stock } : {}) };
}

/** A name from the file is used only for a batch that is the same here and has no name yet. */
function restoreNames(value: unknown, sameHere: ReadonlySet<string>): number {
  if (!isObject(value)) return 0;
  const here = readContractors();
  let restored = 0;
  for (const [id, name] of Object.entries(value)) {
    if (!sameHere.has(id) || here[id] || !cleanContractorName(name)) continue;
    if (setContractor(id, name as string) === "SAVED") restored += 1;
  }
  return restored;
}
