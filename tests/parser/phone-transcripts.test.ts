// Words Android Chrome actually wrote in real-mic runs (docs/test-log.md), checked against the parser.
import { describe, expect, it } from "vitest";
import type { ParseContext } from "../../src/contract";
import { parse } from "../../src/parser";

const idle = (selectedBatchId: string | null = null): ParseContext =>
  ({ state: "IDLE", draft: {}, requestedField: null, selectedBatchId });

describe("parser: phone transcripts", () => {
  it.each(["हिसाब समझो", "hisaab samjho", "हिसाब समझाओ"])("%s asks for an explanation of the selected batch", text => {
    expect(parse(text, idle("2"))).toEqual({ kind: "explain", target: null });
  });
});
