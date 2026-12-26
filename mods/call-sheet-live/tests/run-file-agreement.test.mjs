import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { OPTION_ENV, runFile } from "../hooks/lib/runfile.mjs";
import { deckRunFile } from "../hooks/lib/deck.mjs";

// The hooks write the run file and the deck reads it. They resolve the path in two places
// (a hook process and the hooks module), and they have drifted before: once on an env var only
// the hooks read, once on a Bash `cd` that moved only the deck. This fails if they disagree again.
const hookPath = (env) => {
  const keep = {};
  for (const k of [OPTION_ENV, "CLAUDE_PROJECT_DIR"]) keep[k] = process.env[k];
  for (const [k, v] of Object.entries(env)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  try { return resolve(runFile()); } finally {
    for (const [k, v] of Object.entries(keep)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
};

const LAUNCH = resolve("/work/proj");
const OPTION = resolve("/elsewhere/run.jsonl");

for (const [name, option] of [["option unset", undefined], ["option empty", ""], ["option set", OPTION]]) {
  test(`hooks and deck resolve the same file: ${name}`, () => {
    const hooks = hookPath({ [OPTION_ENV]: option, CLAUDE_PROJECT_DIR: LAUNCH });
    const deck = resolve(deckRunFile(option === undefined ? {} : { runFile: option }, LAUNCH));
    assert.equal(deck, hooks);
  });
}
