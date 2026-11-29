// Lane B (Tuhin). Replace each todo with a real test as the parser lands.
import { describe, it } from "vitest";
import { casesFor, todoTitle } from "../fixtures/acceptance";

describe("acceptance: parser", () => {
  for (const c of casesFor("parser")) it.todo(todoTitle(c));
});
