import type { Batch, FrozenChange } from "../contract";
import { calculate } from "../money";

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
    typeof value.expectedRevision === "number" && Number.isSafeInteger(value.expectedRevision) &&
    value.expectedRevision >= 1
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

export function decodeBatch(value: unknown, id: string): Batch | null {
  if (
    !isObject(value) || value.id !== id || value.schemaVersion !== 1 || value.revision !== 1 ||
    !isTimestamp(value.createdAt) || !Array.isArray(value.history) || value.history.length !== 1 ||
    !Array.isArray(value.appliedOpIds) || value.appliedOpIds.length !== 1
  ) return null;

  const entry: unknown = value.history[0];
  if (
    !isObject(entry) || entry.kind !== "create" || entry.before !== null || !isTimestamp(entry.time) ||
    !isOperation(entry.change) || entry.change.kind !== "create"
  ) return null;

  const { change } = entry;
  if (
    change.batchId !== id || change.opId !== entry.opId || change.opId !== value.appliedOpIds[0] ||
    change.payload.createdAt !== value.createdAt
  ) return null;

  const result = calculate(change.payload);
  if (result.status === "INVALID" || !matchesFields(entry.after, result.values) || !matchesFields(value, result.values)) {
    return null;
  }
  return value as unknown as Batch;
}
