// Lane A (Muzaffar). Replace each todo with a real test as the workflow lands.
import { describe, it } from "vitest";
import { casesFor, todoTitle } from "../fixtures/acceptance";

describe("acceptance: workflow", () => {
  for (const c of casesFor("workflow")) it.todo(todoTitle(c));
});
