import test from "node:test";
import assert from "node:assert/strict";
import { deckRunFile } from "../hooks/lib/deck.mjs";

test("the runFile option wins over the launch folder", () => {
  assert.equal(deckRunFile({ runFile: "/run/here.jsonl" }, "/proj"), "/run/here.jsonl");
});

test("with no option the deck watches crew-run.jsonl in the launch folder, not the working directory", () => {
  assert.equal(deckRunFile({}, "/proj"), "/proj/crew-run.jsonl");
  assert.equal(deckRunFile(undefined, "/proj/"), "/proj/crew-run.jsonl");
  assert.equal(deckRunFile({ runFile: "" }, "C:\\work\\proj\\"), "C:\\work\\proj/crew-run.jsonl");
});

test("with neither option nor launch folder it falls back to a relative name", () => {
  assert.equal(deckRunFile({}, undefined), "crew-run.jsonl");
  assert.equal(deckRunFile(undefined, ""), "crew-run.jsonl");
});
