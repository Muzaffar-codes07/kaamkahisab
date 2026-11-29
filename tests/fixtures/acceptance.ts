// Loads the frozen acceptance inventory (44 designed cases, no executed results).
// Expected answers change only by a decision Muzaffar records, never to make code pass.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface AcceptanceCase {
  readonly id: string;
  readonly area: "parser" | "validation" | "workflow" | "arithmetic";
  readonly context?: string;
  readonly utterance?: string;
  readonly expected: unknown;
}

export const fixturePath = resolve(import.meta.dirname, "acceptance-inventory.json");
export const checksumPath = resolve(import.meta.dirname, "acceptance-inventory.json.sha256");

const inventory = JSON.parse(readFileSync(fixturePath, "utf8")) as { readonly cases: readonly AcceptanceCase[] };
export const cases = inventory.cases;

/** Which lane owns each area's cases. Every area must appear exactly once. */
export const laneAreas = {
  parser: ["parser"],
  moneyStore: ["arithmetic", "validation"],
  workflow: ["workflow"],
} as const satisfies Record<string, readonly AcceptanceCase["area"][]>;

export function casesFor(lane: keyof typeof laneAreas): readonly AcceptanceCase[] {
  const areas: readonly string[] = laneAreas[lane];
  return cases.filter((c) => areas.includes(c.area));
}

export function todoTitle(c: AcceptanceCase): string {
  const input = c.utterance ? ` "${c.utterance}"` : "";
  const context = c.context ? ` [${c.context}]` : "";
  return `${c.id}${input}${context}`;
}
