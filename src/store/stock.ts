// Lane C stock (माल): pieces that came in to her, kept apart from money. A stock record never
// changes a batch, a figure or a total; it only counts pieces in, so the Stock screen can show
// what she has left after the batches she handed over. One JSON value per record, read back
// after writing like every store write. An operation id makes a repeated save a no-op.
const prefix = "kkh.stock.";
const MAX_PIECES = 1_000_000;

export interface StockRecord {
  readonly id: string;
  readonly opId: string;
  readonly pieces: number;
  readonly source: "voice" | "typed";
  readonly createdAt: string;
}
export type AddStockResult =
  | { readonly status: "SAVED"; readonly record: StockRecord }
  | { readonly status: "INVALID" | "UNAVAILABLE"; readonly reason: string };

function browserStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

function decode(raw: string | null, id: string): StockRecord | null {
  try {
    const v: unknown = JSON.parse(raw ?? "null");
    if (typeof v !== "object" || v === null) return null;
    const r = v as Record<string, unknown>;
    const ok = r.id === id && typeof r.opId === "string" && r.opId !== "" && Number.isSafeInteger(r.pieces)
      && (r.pieces as number) > 0 && (r.pieces as number) <= MAX_PIECES && (r.source === "voice" || r.source === "typed")
      && typeof r.createdAt === "string" && Number.isFinite(Date.parse(r.createdAt));
    return ok ? { id, opId: r.opId as string, pieces: r.pieces as number, source: r.source as StockRecord["source"], createdAt: r.createdAt as string } : null;
  } catch {
    return null;
  }
}

/** Every readable stock record, oldest first. Unreadable ones are left out, never repaired. */
export function listStock(): readonly StockRecord[] {
  const storage = browserStorage();
  if (!storage) return [];
  const out: StockRecord[] = [];
  try {
    for (let i = 0, n = storage.length; i < n; i += 1) {
      const key = storage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const record = decode(storage.getItem(key), key.slice(prefix.length));
      if (record) out.push(record);
    }
  } catch { /* no stock rather than a broken screen */ }
  return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id, undefined, { numeric: true }));
}

/** Saves pieces that came in. The same opId twice saves once. */
export function addStock(pieces: number, source: "voice" | "typed", opId: string, now: Date = new Date()): AddStockResult {
  if (!Number.isSafeInteger(pieces) || pieces <= 0 || pieces > MAX_PIECES) return { status: "INVALID", reason: "Pieces must be a whole number above zero." };
  if (typeof opId !== "string" || opId.trim() === "") return { status: "INVALID", reason: "An operation id is required." };
  const storage = browserStorage();
  if (!storage) return { status: "UNAVAILABLE", reason: "Browser storage is unavailable." };
  try {
    const existing = listStock();
    const same = existing.find((r) => r.opId === opId);
    if (same) return same.pieces === pieces ? { status: "SAVED", record: same } : { status: "INVALID", reason: "This operation was saved with other pieces." };
    // The next id counts every stock key, readable or not, so a corrupt record is never overwritten.
    let max = 0;
    for (let i = 0, n = storage.length; i < n; i += 1) { const key = storage.key(i); if (key?.startsWith(prefix)) max = Math.max(max, Number(key.slice(prefix.length)) || 0); }
    const id = String(max + 1);
    const record: StockRecord = { id, opId, pieces, source, createdAt: now.toISOString() };
    const serialized = JSON.stringify(record);
    storage.setItem(prefix + id, serialized);
    return storage.getItem(prefix + id) === serialized ? { status: "SAVED", record } : { status: "UNAVAILABLE", reason: "The record could not be read back." };
  } catch {
    return { status: "UNAVAILABLE", reason: "Browser storage could not be written." };
  }
}

/** Restores stock records from a backup: each valid record whose operation is not here yet is
 * written with its own date (never twice, never over another record). Returns how many came back. */
export function restoreStock(values: unknown): number {
  const storage = browserStorage();
  if (!storage || !Array.isArray(values)) return 0;
  let restored = 0;
  try {
    const here = new Set(listStock().map((r) => r.opId));
    for (const value of values.slice(0, 10_000)) {
      if (typeof value !== "object" || value === null) continue;
      const v = value as Record<string, unknown>;
      const record = decode(JSON.stringify({ ...v, id: "0" }), "0");
      if (!record || here.has(record.opId)) continue;
      let max = 0;
      for (let i = 0, n = storage.length; i < n; i += 1) { const key = storage.key(i); if (key?.startsWith(prefix)) max = Math.max(max, Number(key.slice(prefix.length)) || 0); }
      const id = String(max + 1), serialized = JSON.stringify({ ...record, id });
      storage.setItem(prefix + id, serialized);
      if (storage.getItem(prefix + id) === serialized) { restored += 1; here.add(record.opId); }
    }
  } catch { /* what was written so far stays, each one read back */ }
  return restored;
}
