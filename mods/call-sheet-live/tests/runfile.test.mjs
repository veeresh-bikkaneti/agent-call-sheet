import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { OPTION_ENV, runFile } from "../hooks/lib/runfile.mjs";

const withEnv = (vars, fn) => {
  const keep = {};
  for (const k of Object.keys(vars)) keep[k] = process.env[k];
  for (const [k, v] of Object.entries(vars)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  try { return fn(); } finally {
    for (const [k, v] of Object.entries(keep)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
};

test("the runFile plugin option, as the engine hands it to a hook, wins", () => {
  assert.equal(OPTION_ENV, "CLAUDE_PLUGIN_OPTION_RUNFILE");
  const got = withEnv({ [OPTION_ENV]: "/run/here.jsonl", CLAUDE_PROJECT_DIR: "/proj" }, runFile);
  assert.equal(got, "/run/here.jsonl");
});

test("with no option the run file is crew-run.jsonl in the project folder", () => {
  assert.equal(withEnv({ [OPTION_ENV]: undefined, CLAUDE_PROJECT_DIR: "/proj" }, runFile), join("/proj", "crew-run.jsonl"));
  assert.equal(withEnv({ [OPTION_ENV]: "", CLAUDE_PROJECT_DIR: "/proj" }, runFile), join("/proj", "crew-run.jsonl"));
});

test("the old CALL_SHEET_RUN_FILE variable no longer redirects the hooks", () => {
  // The deck could never read it, so honouring it on the hook side alone split the two.
  const got = withEnv({ [OPTION_ENV]: undefined, CALL_SHEET_RUN_FILE: "/old/way.jsonl", CLAUDE_PROJECT_DIR: "/proj" }, runFile);
  assert.equal(got, join("/proj", "crew-run.jsonl"));
});
