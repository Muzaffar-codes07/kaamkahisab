// Stand-ins for lanes B/C used by lane A tests. They implement the TRD rules honestly
// (exact paise arithmetic, a real in-memory record store); none is tuned to a test's answer.
import type {
  Batch, BatchId, BatchValues, CalculationResult, DraftValues, ExplanationRow, FrozenChange,
  HistoryEntry, ListBatchesResult, LookupResult, ReadBatchResult, ApplyResult, ValidationIssue,
  WorkflowEffect, WorkflowEvent, WorkflowModel,
} from "../../src/contract";
import { REPLY_VALUE_KEYS, asControllerModel, createWorkflow, transition, type ControllerModel, type WorkflowDeps } from "../../src/workflow";

const COUNT_FIELDS = ["pieces", "rejectedCount"] as const;
const MONEY_FIELDS = ["ratePaise", "receivedPaise"] as const;

/** TRD §2 arithmetic and validation on whole paise. */
export function fakeCalculate(d: DraftValues): CalculationResult {
  const issues: ValidationIssue[] = [];
  for (const f of [...COUNT_FIELDS, ...MONEY_FIELDS, "source"] as const) {
    if (d[f] === undefined) issues.push({ code: "missing_field", field: f });
  }
  if (issues.length) return { status: "INVALID", issues };
  const v = d as BatchValues;
  if (v.source !== "voice" && v.source !== "typed") issues.push({ code: "invalid_source", field: "source" });
  for (const f of COUNT_FIELDS) {
    if (!Number.isInteger(v[f])) issues.push({ code: "fractional_count", field: f });
    else if (!Number.isSafeInteger(v[f])) issues.push({ code: "unsafe_integer", field: f });
    else if (v[f] < 0) issues.push({ code: "negative_count", field: f });
  }
  for (const f of MONEY_FIELDS) {
    if (!Number.isInteger(v[f])) issues.push({ code: "money_precision", field: f });
    else if (!Number.isSafeInteger(v[f])) issues.push({ code: "unsafe_integer", field: f });
  }
  if (issues.length) return { status: "INVALID", issues };
  if (v.ratePaise <= 0) issues.push({ code: "nonpositive_rate", field: "ratePaise" });
  if (v.receivedPaise < 0) issues.push({ code: "negative_receipt", field: "receivedPaise" });
  if (v.rejectedCount > v.pieces) issues.push({ code: "rejected_above_count", field: "rejectedCount" });
  const grossPaise = v.pieces * v.ratePaise;
  if (!Number.isSafeInteger(grossPaise)) issues.push({ code: "unsafe_product", field: "grossPaise" });
  else if (v.receivedPaise > grossPaise) issues.push({ code: "receipt_above_gross", field: "receivedPaise" });
  if (issues.length) return { status: "INVALID", issues };
  const values: BatchValues = {
    pieces: v.pieces, rejectedCount: v.rejectedCount, ratePaise: v.ratePaise,
    receivedPaise: v.receivedPaise, source: v.source,
  };
  return { status: "VALID", values, totals: { grossPaise, remainingPaise: grossPaise - v.receivedPaise } };
}

export function fakeExplain(b: Batch): readonly ExplanationRow[] {
  const grossPaise = b.pieces * b.ratePaise;
  return [
    { kind: "gross", pieces: b.pieces, ratePaise: b.ratePaise, grossPaise },
    { kind: "received", receivedPaise: b.receivedPaise },
    { kind: "remaining", remainingPaise: grossPaise - b.receivedPaise },
    { kind: "rejected", rejectedCount: b.rejectedCount },
  ];
}

/** In-memory store following TRD §5: one JSON string per batch, op-ID idempotency, read-back. */
export class FakeStore {
  readonly records = new Map<string, string>();
  writes = 0;
  /** Reads fail until the key is removed (simulates inaccessible storage). */
  failReads = new Set<BatchId>();

  key(id: BatchId): string {
    return `kkh.batch.${id}`;
  }

  seed(batch: Batch): void {
    this.records.set(this.key(batch.id), JSON.stringify(batch));
  }

  corrupt(id: BatchId): void {
    this.records.set(this.key(id), "{not json");
  }

  readBatch = (id: BatchId): ReadBatchResult => {
    if (this.failReads.has(id)) return { status: "UNREADABLE", record: { key: this.key(id), batchId: id, reason: "read failed" } };
    const raw = this.records.get(this.key(id));
    if (raw === undefined) return { status: "ABSENT" };
    try {
      const batch = JSON.parse(raw) as Batch;
      if (batch.id !== id || batch.schemaVersion !== 1 || !Number.isSafeInteger(batch.revision) || batch.revision < 1
        || !Array.isArray(batch.history) || !Array.isArray(batch.appliedOpIds) || fakeCalculate(batch).status !== "VALID") throw new Error("invalid schema");
      return { status: "FOUND", batch };
    } catch {
      return { status: "UNREADABLE", record: { key: this.key(id), batchId: id, reason: "invalid JSON" } };
    }
  };

  listBatches = (): ListBatchesResult => {
    const batches: Batch[] = [];
    const unreadable: { key: string; batchId: string | null; reason: string }[] = [];
    for (const [key] of this.records) {
      const id = key.slice("kkh.batch.".length);
      const read = this.readBatch(id);
      if (read.status === "FOUND") batches.push(read.batch);
      else if (read.status === "UNREADABLE") unreadable.push(read.record);
    }
    return { status: "READABLE", batches, unreadable };
  };

  apply = (change: FrozenChange, simulate: "none" | "fail_before_write" | "ack_lost_after_write" = "none"): ApplyResult => {
    if (simulate === "fail_before_write") return { status: "KNOWN_FAILED", reason: "simulated" };
    const current = this.readBatch(change.batchId);
    if (current.status === "UNREADABLE") return { status: "KNOWN_FAILED", reason: "unreadable" };
    if (current.status === "FOUND" && current.batch.appliedOpIds.includes(change.opId)) {
      const entry = current.batch.history.find((h) => h.opId === change.opId);
      return entry && JSON.stringify(entry.change) === JSON.stringify(change)
        ? { status: "VERIFIED", batch: current.batch }
        : { status: "CONFLICT", reason: "op ID reused" };
    }
    const before = current.status === "FOUND" ? current.batch : null;
    if (change.kind === "create" ? before !== null : before?.revision !== change.expectedRevision) {
      return { status: "CONFLICT", reason: "stale revision" };
    }
    const next = this.next(before, change);
    const validated = fakeCalculate(next);
    if (validated.status === "INVALID") return validated;
    this.records.set(this.key(change.batchId), JSON.stringify(next));
    this.writes += 1;
    if (simulate === "ack_lost_after_write") return { status: "UNVERIFIED", reason: "simulated" };
    const check = this.readBatch(change.batchId);
    return check.status === "FOUND" && check.batch.appliedOpIds.includes(change.opId)
      ? { status: "VERIFIED", batch: check.batch }
      : { status: "UNVERIFIED", reason: "verification read failed" };
  };

  lookup = (change: FrozenChange): LookupResult => {
    const current = this.readBatch(change.batchId);
    if (current.status === "UNREADABLE") return { status: "UNREADABLE", reason: current.record.reason };
    if (current.status === "ABSENT") return change.kind === "create" ? { status: "ABSENT" } : { status: "CONFLICT", reason: "target missing" };
    const entry = current.batch.history.find((h) => h.opId === change.opId);
    if (!entry) return change.kind === "create" || current.batch.revision !== change.expectedRevision
      ? { status: "CONFLICT", reason: "base changed" } : { status: "ABSENT" };
    return JSON.stringify(entry.change) === JSON.stringify(change)
      ? { status: "FOUND", batch: current.batch, entry }
      : { status: "CONFLICT", reason: "op ID reused" };
  };

  private next(before: Batch | null, change: FrozenChange): Batch {
    const time = "2026-11-29T10:00:00.000Z";
    const values: BatchValues = (() => {
      switch (change.kind) {
        case "create": {
          const { createdAt: _c, ...v } = change.payload;
          return v;
        }
        case "correct_rate": return { ...strip(before!), ratePaise: change.payload.ratePaise, source: change.payload.source };
        case "add_payment": return { ...strip(before!), receivedPaise: before!.receivedPaise + change.payload.deltaPaise, source: change.payload.source };
        case "set_rejected": return { ...strip(before!), rejectedCount: change.payload.rejectedCount, source: change.payload.source };
      }
    })();
    const entry: HistoryEntry = { opId: change.opId, kind: change.kind, time, before: before ? strip(before) : null, after: values, change };
    return {
      ...values, id: change.batchId,
      createdAt: change.kind === "create" ? change.payload.createdAt : before!.createdAt,
      appliedOpIds: [...(before?.appliedOpIds ?? []), change.opId],
      history: [...(before?.history ?? []), entry],
      schemaVersion: 1, revision: (before?.revision ?? 0) + 1,
    };
  }
}

function strip(b: Batch): BatchValues {
  return { pieces: b.pieces, rejectedCount: b.rejectedCount, ratePaise: b.ratePaise, receivedPaise: b.receivedPaise, source: b.source };
}

export function savedBatch(id: BatchId, values: BatchValues, revision = 1): Batch {
  return {
    ...values, id, createdAt: "2026-11-28T09:00:00.000Z", appliedOpIds: [`seed-${id}`],
    history: [], schemaVersion: 1, revision,
  };
}

/** Deterministic deps over a FakeStore: ids op-1, op-2…; a fixed clock. */
export function fakeDeps(store = new FakeStore()): WorkflowDeps & { store: FakeStore } {
  let n = 0;
  return {
    store,
    calculate: fakeCalculate,
    explain: fakeExplain,
    readBatch: store.readBatch,
    listBatches: store.listBatches,
    now: () => "2026-11-29T10:00:00.000Z",
    newId: () => `op-${++n}`,
  };
}

/** Feeds events through transition and collects every effect. */
export class Harness {
  model: ControllerModel;
  readonly effects: WorkflowEffect[] = [];
  constructor(readonly deps: WorkflowDeps = fakeDeps(), model: WorkflowModel = createWorkflow()) {
    this.model = asControllerModel(model);
  }

  send(...events: WorkflowEvent[]): WorkflowEffect[] {
    const out: WorkflowEffect[] = [];
    for (const e of events) {
      const t = transition(this.model, e, this.deps);
      this.model = t.model;
      for (const fx of t.effects) {
        // Every reply carries only the documented value keys lane B formats.
        if (fx.type !== "reply") continue;
        const extra = Object.keys(fx.reply.values).filter((k) => !REPLY_VALUE_KEYS[fx.reply.replyId].includes(k));
        if (extra.length) throw new Error(`${fx.reply.replyId} carries undocumented keys: ${extra.join(", ")}`);
      }
      out.push(...t.effects);
    }
    this.effects.push(...out);
    return out;
  }

  /** Effects of one kind from everything sent so far. */
  all<T extends WorkflowEffect["type"]>(type: T): (WorkflowEffect & { type: T })[] {
    return this.effects.filter((e): e is WorkflowEffect & { type: T } => e.type === type);
  }
}

export const P01 = { pieces: 20, ratePaise: 600, receivedPaise: 4000 } as const;
