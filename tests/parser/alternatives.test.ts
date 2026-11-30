// #24: the recogniser's other guesses help only when the first wasn't understood, and only when
// they all agree. Uses the real parser on the sound-alikes Chrome's hi-IN recogniser produces.
import { describe, expect, it, vi } from "vitest";
import type { ParseContext, ParseResult } from "../../src/contract";
import { parse } from "../../src/parser";
import { chooseTranscript } from "../../src/parser/alternatives";

const idle: ParseContext = { state: "IDLE", draft: {}, requestedField: null, selectedBatchId: null };
const askedRate: ParseContext = { state: "DRAFT", draft: { pieces: 20, receivedPaise: 4000 }, requestedField: "ratePaise", selectedBatchId: null };
const said = (rate: string) => `बीस पीस ${rate} रुपये हर पीस चालीस रुपये मिले`;

describe("choosing among the recogniser's guesses (#24)", () => {
  it("one guess is parsed exactly as before", () => {
    expect(chooseTranscript([said("छह")], idle, parse)).toEqual(parse(said("छह"), idle));
  });
  it("an understood first guess is kept; later guesses are not even consulted", () => {
    const spy = vi.fn(parse);
    expect(chooseTranscript([said("छह"), said("सात")], idle, spy)).toMatchObject({ kind: "draft", fields: { ratePaise: 600 } });
    expect(spy).toHaveBeenCalledOnce();
  });
  it("साथ (with) first, सात (seven) second: the rate is ₹7, to be read back", () => {
    expect(parse(said("साथ"), idle)).toMatchObject({ kind: "clarify", field: "ratePaise", reason: "ambiguous" });
    expect(chooseTranscript([said("साथ"), said("सात")], idle, parse))
      .toEqual({ kind: "draft", intent: "create", fields: { pieces: 20, ratePaise: 700, receivedPaise: 4000 }, target: null });
  });
  it("answering the rate question: साथ, then सात", () => {
    expect(chooseTranscript(["साथ", "सात"], askedRate, parse)).toMatchObject({ kind: "draft", fields: { ratePaise: 700 } });
  });
  it("guesses that disagree on a figure (सात ₹7, साठ ₹60) never pick one: the question stands", () => {
    expect(chooseTranscript([said("साथ"), said("सात"), said("साठ")], idle, parse)).toEqual(parse(said("साथ"), idle));
    expect(chooseTranscript(["साथ", "साठ", "सात"], askedRate, parse)).toMatchObject({ kind: "clarify", field: "ratePaise" });
  });
  it("guesses that agree are used, even when spelt differently", () => {
    expect(chooseTranscript([said("साथ"), said("सात"), "बीस पीस 7 रुपये हर पीस 40 रुपये मिले"], idle, parse))
      .toMatchObject({ kind: "draft", fields: { pieces: 20, ratePaise: 700, receivedPaise: 4000 } });
  });
  it("बीच (between) for बीस (twenty): the pieces come from the agreeing guess", () => {
    expect(chooseTranscript(["बीच पीस छह रुपये हर पीस चालीस रुपये मिले", said("छह")], idle, parse))
      .toMatchObject({ kind: "draft", fields: { pieces: 20, ratePaise: 600, receivedPaise: 4000 } });
  });
  it("when she said 'या' herself, no guess answers for her", () => {
    const either = "बीस पीस छह या सात रुपये हर पीस चालीस रुपये मिले";
    expect(chooseTranscript([either, said("सात")], idle, parse)).toEqual(parse(either, idle));
    expect(chooseTranscript(["छहया सात", "सात"], askedRate, parse)).toMatchObject({ kind: "clarify", field: "ratePaise" });
  });
  it("a या heard in any guess keeps the question, even when another guess is clear (review of #60)", () => {
    expect(chooseTranscript(["साथ", "छह या सात", "सात"], askedRate, parse)).toEqual(parse("साथ", askedRate));
    expect(chooseTranscript([said("साथ"), said("सात"), "बीस पीस छहया सात रुपये हर पीस चालीस रुपये मिले"], idle, parse)).toEqual(parse(said("साथ"), idle));
    // दिया ("gave") ends in या but is not "या": it does not block a clear guess.
    expect(chooseTranscript(["बीच पीस दिया छह रुपये हर पीस चालीस मिले", "बीस पीस दिया छह रुपये हर पीस चालीस मिले"], idle, parse))
      .toMatchObject({ kind: "draft", fields: { pieces: 20 } });
  });
  it("consent, cancel and replay never come from a later guess", () => {
    const confirming: ParseContext = { ...idle, state: "AWAITING_CONFIRM" };
    expect(["हाँ", "रहने दो", "दोबारा सुनाओ"].map(g => parse(g, confirming).kind)).toEqual(["confirm", "cancel", "replay"]);
    for (const guess of ["हाँ", "रहने दो", "दोबारा सुनाओ"]) {
      expect(chooseTranscript(["हम्म", guess], { ...idle, state: "AWAITING_CONFIRM" }, parse)).toEqual({ kind: "not_understood" });
    }
  });
  it("a later guess that breaks the parser is ignored; a broken first guess still fails loudly", () => {
    const flaky = (words: string, context: ParseContext): ParseResult => { if (words === "boom") throw new Error("parser bug"); return parse(words, context); };
    expect(chooseTranscript([said("साथ"), "boom", said("सात")], idle, flaky)).toMatchObject({ fields: { ratePaise: 700 } });
    expect(() => chooseTranscript(["boom", said("सात")], idle, flaky)).toThrow("parser bug");
  });
});
