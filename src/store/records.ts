import type { Batch, BatchValues, CalculationResult, FrozenChange } from "../contract";
import { calculate } from "../money";
import { numberIssue } from "../money/validation";

export function isId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
}

export function isOperation(value: unknown): value is FrozenChange {
  if (!isObject(value) || !isId(value.opId) || !isId(value.batchId) || !isObject(value.payload)) {
    return false;
  }
  if (value.kind === "create") {
    return value.expectedRevision === null && isTimestamp(value.payload.createdAt);
  }
  return (
    (value.kind === "correct_rate" || value.kind === "add_payment" || value.kind === "set_rejected") &&
    typeof value.expectedRevision === "number" && Number.isSafeInteger(value.expectedRevision)
  );
}

function matchesFields(actual: unknown, expected: object): boolean {
  return isObject(actual) && Object.entries(expected).every(([key, value]) => (
    Object.hasOwn(actual, key) && actual[key] === value
  ));
}

export function sameOperation(a: FrozenChange, b: FrozenChange): boolean {
  return (
    a.opId === b.opId && a.batchId === b.batchId && a.kind === b.kind &&
    a.expectedRevision === b.expectedRevision &&
    Object.keys(a.payload).length === Object.keys(b.payload).length &&
    matchesFields(a.payload, b.payload)
  );
}

export function batchValues({ pieces, rejectedCount, ratePaise, receivedPaise, source }: BatchValues): BatchValues {
  return { pieces, rejectedCount, ratePaise, receivedPaise, source };
}

export function calculateChange(change: FrozenChange, before: BatchValues | null): CalculationResult {
  if (change.kind === "create") return calculate(change.payload);
  if (before === null) throw new Error("An update requires a saved batch");

  const { source } = change.payload;
  switch (change.kind) {
    case "correct_rate":
      return calculate({ ...before, ratePaise: change.payload.ratePaise, source });
    case "set_rejected":
      return calculate({ ...before, rejectedCount: change.payload.rejectedCount, source });
    case "add_payment": {
      const { deltaPaise } = change.payload;
      const code = numberIssue("receivedPaise", deltaPaise);
      if (code) return { status: "INVALID", issues: [{ code, field: "receivedPaise" }] };
      return calculate({ ...before, receivedPaise: before.receivedPaise + deltaPaise, source });
    }
  }
}

export function nextBatch(change: FrozenChange, before: Batch | null, after: BatchValues): Batch {
  const time = change.kind === "create" ? change.payload.createdAt : new Date().toISOString();
  return {
    ...after,
    id: change.batchId,
    schemaVersion: 1,
    createdAt: before?.createdAt ?? time,
    revision: (before?.revision ?? 0) + 1,
    appliedOpIds: [...(before?.appliedOpIds ?? []), change.opId],
    history: [
      ...(before?.history ?? []),
      {
        opId: change.opId,
        kind: change.kind,
        time,
        before: before ? batchValues(before) : null,
        after,
        change,
      },
    ],
  };
}

export function decodeBatch(value: unknown, id: string): Batch | null {
  if (
    !isObject(value) || value.id !== id || value.schemaVersion !== 1 || !isTimestamp(value.createdAt) ||
    !Array.isArray(value.history) || !Array.isArray(value.appliedOpIds) ||
    value.history.length === 0 || value.revision !== value.history.length ||
    value.appliedOpIds.length !== value.history.length
  ) return null;

  // Replay the stored changes to verify the history behind each applied ID.
  const seen = new Set<string>();
  let previous: BatchValues | null = null;
  for (const [index, entry] of value.history.entries()) {
    if (!isObject(entry) || !isTimestamp(entry.time) || !isOperation(entry.change)) return null;
    const { change } = entry;
    if (
      change.batchId !== id || change.opId !== entry.opId || change.opId !== value.appliedOpIds[index] ||
      change.kind !== entry.kind || change.expectedRevision !== (index === 0 ? null : index) ||
      seen.has(change.opId)
    ) return null;

    if (change.kind === "create" && change.payload.createdAt !== value.createdAt) {
      return null;
    }
    if (previous === null ? entry.before !== null : !matchesFields(entry.before, previous)) return null;

    const result = calculateChange(change, previous);
    if (result.status === "INVALID" || !matchesFields(entry.after, result.values)) return null;
    previous = result.values;
    seen.add(change.opId);
  }

  if (!previous || !matchesFields(value, previous)) return null;
  return value as unknown as Batch;
}
