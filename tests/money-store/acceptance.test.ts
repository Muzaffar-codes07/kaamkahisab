// Lane C (Vedanshu). Arithmetic and validation cases exercise money.calculate.
// Replace each todo with a real test as the money and storage code lands.
import { describe, it } from "vitest";
import { casesFor, todoTitle } from "../fixtures/acceptance";

describe("acceptance: money and store", () => {
  for (const c of casesFor("moneyStore")) it.todo(todoTitle(c));
});
