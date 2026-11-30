// Lane C showcase data: six weeks of a home worker's hisaab that exercises every screen, built
// with the store's own record rules (calculateChange + nextBatch) and checked by its decoder.
// Dates are relative to `now`, so "last 7 days", the weekly chart and due ages always have data.
// Used by the demo link's sample (?demo) and by `npm run demo:seed` (a restorable backup file).
import type { Batch, BatchValues, FrozenChange, Source } from "../contract";
import type { StockRecord } from "./stock";
import { batchValues, calculateChange, decodeBatch, nextBatch } from "./records";

export const SHOWCASE_OP_PREFIX = "showcase-";

interface Step {
  readonly daysAgo: number;
  readonly kind: "add_payment" | "set_rejected" | "correct_rate";
  readonly value: number; // paise for payments and rates, pieces for rejects
}
interface Spec {
  readonly daysAgo: number;
  readonly pieces: number;
  readonly ratePaise: number;
  readonly receivedPaise: number;
  readonly rejectedCount?: number;
  readonly source?: Source;
  readonly contractor?: string;
  readonly later?: readonly Step[];
}

const RAMESH = "रमेश सेठ", SALMA = "सलमा बी", ANWAR = "अनवर भाई";

/**
 * Twelve batches, oldest first. What each one shows:
 * 1 fully paid later · 2 typed, part paid · 3 an old due (amber age) with rejects · 4 paid in two parts ·
 * 5 paid · 6 a rate correction in its history · 7 part paid · 8 rejects added later · 9 a ₹4.50 rate ·
 * 10 the worked example, no contractor ("बिना नाम") · 11 nothing received yet · 12 today, spoken.
 */
const SPECS: readonly Spec[] = [
  { daysAgo: 40, pieces: 40, ratePaise: 500, receivedPaise: 0, contractor: RAMESH, later: [{ daysAgo: 33, kind: "add_payment", value: 20000 }] },
  { daysAgo: 35, pieces: 25, ratePaise: 800, receivedPaise: 5000, source: "typed", contractor: SALMA, later: [{ daysAgo: 28, kind: "add_payment", value: 10000 }] },
  { daysAgo: 30, pieces: 30, ratePaise: 600, receivedPaise: 0, rejectedCount: 2, contractor: RAMESH, later: [{ daysAgo: 25, kind: "add_payment", value: 10000 }] },
  { daysAgo: 26, pieces: 50, ratePaise: 400, receivedPaise: 8000, contractor: ANWAR, later: [{ daysAgo: 20, kind: "add_payment", value: 12000 }] },
  { daysAgo: 21, pieces: 20, ratePaise: 700, receivedPaise: 0, contractor: SALMA, later: [{ daysAgo: 14, kind: "add_payment", value: 14000 }] },
  { daysAgo: 18, pieces: 35, ratePaise: 550, receivedPaise: 10000, contractor: RAMESH, later: [{ daysAgo: 17, kind: "correct_rate", value: 600 }] },
  { daysAgo: 14, pieces: 12, ratePaise: 800, receivedPaise: 0, source: "typed", contractor: ANWAR, later: [{ daysAgo: 10, kind: "add_payment", value: 5000 }] },
  { daysAgo: 10, pieces: 30, ratePaise: 500, receivedPaise: 5000, contractor: SALMA, later: [{ daysAgo: 8, kind: "set_rejected", value: 1 }] },
  { daysAgo: 6, pieces: 45, ratePaise: 450, receivedPaise: 10000, contractor: RAMESH, later: [{ daysAgo: 3, kind: "add_payment", value: 5000 }] },
  { daysAgo: 4, pieces: 20, ratePaise: 600, receivedPaise: 4000 },
  { daysAgo: 2, pieces: 60, ratePaise: 350, receivedPaise: 0, contractor: ANWAR },
  { daysAgo: 0, pieces: 15, ratePaise: 1000, receivedPaise: 5000, contractor: SALMA },
];
/** Stock that came in (pieces, days ago); about 108 pieces are left after the batches handed over. */
const STOCK: readonly (readonly [number, number])[] = [[120, 38], [150, 22], [100, 9], [80, 1]];

/** A time on the day `daysAgo` before `now`, at a working hour, never after `now`. */
function at(now: Date, daysAgo: number, hour: number): string {
  const d = new Date(now.getTime() - daysAgo * 86_400_000);
  d.setHours(hour, 15 + (daysAgo % 40), 0, 0);
  return (d.getTime() > now.getTime() ? now : d).toISOString();
}

function build(id: string, spec: Spec, now: Date): Batch {
  const source = spec.source ?? "voice";
  const create: FrozenChange = {
    kind: "create", batchId: id, opId: `${SHOWCASE_OP_PREFIX}${id}-1`, expectedRevision: null,
    payload: { pieces: spec.pieces, rejectedCount: spec.rejectedCount ?? 0, ratePaise: spec.ratePaise, receivedPaise: spec.receivedPaise, source, createdAt: at(now, spec.daysAgo, 10) },
  };
  let values = must(calculateChange(create, null), id);
  let batch = nextBatch(create, null, values);
  for (const [i, step] of (spec.later ?? []).entries()) {
    const base = { batchId: id, opId: `${SHOWCASE_OP_PREFIX}${id}-${i + 2}`, expectedRevision: batch.revision } as const;
    const change: FrozenChange = step.kind === "add_payment" ? { ...base, kind: "add_payment", payload: { deltaPaise: step.value, source } }
      : step.kind === "set_rejected" ? { ...base, kind: "set_rejected", payload: { rejectedCount: step.value, source } }
      : { ...base, kind: "correct_rate", payload: { ratePaise: step.value, source } };
    values = must(calculateChange(change, batchValues(batch)), id);
    batch = nextBatch(change, batch, values);
    // nextBatch stamps an amendment with the current time; the showcase dates it on its own day.
    const history = [...batch.history];
    history[history.length - 1] = { ...history[history.length - 1]!, time: at(now, step.daysAgo, 17) };
    batch = { ...batch, history };
  }
  // The store's own decoder must accept every record exactly as it will be saved.
  if (!decodeBatch(JSON.parse(JSON.stringify(batch)), id)) throw new Error(`showcase batch ${id} is not a valid record`);
  return batch;
}

function must(result: ReturnType<typeof calculateChange>, id: string): BatchValues {
  if (result.status !== "VALID") throw new Error(`showcase batch ${id} does not calculate`);
  return result.values;
}

export interface Showcase {
  readonly batches: readonly Batch[];
  readonly contractors: Readonly<Record<string, string>>;
  readonly stock: readonly StockRecord[];
}

/** The whole showcase for a given moment (batch ids "1"–"12", stock ids "1"–"4"). */
export function buildShowcase(now: Date = new Date()): Showcase {
  const batches: Batch[] = [], contractors: Record<string, string> = {};
  SPECS.forEach((spec, i) => {
    const id = String(i + 1);
    batches.push(build(id, spec, now));
    if (spec.contractor) contractors[id] = spec.contractor;
  });
  const stock = STOCK.map(([pieces, daysAgo], i): StockRecord => ({
    id: String(i + 1), opId: `${SHOWCASE_OP_PREFIX}stock-${i + 1}`, pieces, source: i % 2 ? "voice" : "typed", createdAt: at(now, daysAgo, 9),
  }));
  return { batches, contractors, stock };
}

/** The showcase as a KaamKaHisab backup file (restore it from हिसाब का बैकअप → वापस लाइए). */
export function buildShowcaseBackup(now: Date = new Date()): string {
  const { batches, contractors, stock } = buildShowcase(now);
  return JSON.stringify({ format: "kaamkahisab-backup", version: 1, exportedAt: now.toISOString(), batches, contractors, stock }, null, 2);
}
