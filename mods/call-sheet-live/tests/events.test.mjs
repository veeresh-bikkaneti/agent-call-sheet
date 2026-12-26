import test from "node:test";
import assert from "node:assert/strict";
import { buildLines, closeOpen, serialize } from "../hooks/lib/events.mjs";
import { redact } from "../hooks/lib/redact.mjs";

const NOW = new Date("2026-01-01T00:00:00Z");
const SEAT = { agent_type: "reviewer", agent_id: "abcd1234ef" };
const one = (event, payload, extra) => buildLines(event, payload, extra, NOW)[0];

test("a seat's lines carry the task it was given", () => {
  const l = one("SubagentStart", SEAT, { title: "Review the login page" });
  assert.deepEqual([l.agent, l.task, l.status, l.title], ["reviewer-abcd1234", "reviewer-abcd1234", "running", "Review the login page"]);
});

test("message text stays out unless the person turned it on", () => {
  const stop = { ...SEAT, last_assistant_message: "PRIVATE all\nclear" };
  const launch = { tool_name: "Agent", tool_input: { description: "Review", prompt: "PRIVATE brief", subagent_type: "reviewer" } };
  const fail = { ...SEAT, tool_name: "Bash", tool_input: { command: "PRIVATE" }, error: "PRIVATE error" };
  for (const [e, p] of [["SubagentStop", stop], ["PreToolUse", launch], ["PostToolUseFailure", fail]]) {
    assert.doesNotMatch(serialize(buildLines(e, p)), /PRIVATE/, e);
  }
  assert.equal(one("SubagentStop", stop).say, "finished");
  assert.equal(one("SubagentStop", stop, { messages: true }).say, "PRIVATE all clear");
  assert.match(one("PreToolUse", launch, { messages: true }).say, /PRIVATE brief/);
  assert.match(one("PostToolUseFailure", fail, { messages: true }).say, /PRIVATE error/);
});

test("commands are never stored, with message text on or off", () => {
  const p = { tool_name: "Bash", tool_input: { command: "echo SECRET" } };
  for (const messages of [false, true]) for (const e of ["PostToolUse", "PostToolUseFailure", "PermissionRequest"]) {
    assert.doesNotMatch(serialize(buildLines(e, p, { messages })), /SECRET/);
  }
});

test("failures and permission waits are told apart from steps", () => {
  const p = { ...SEAT, tool_name: "Edit", tool_input: { file_path: "/w/src/a.md" }, cwd: "/w" };
  assert.deepEqual([one("PostToolUse", p).phase, one("PostToolUse", p).say], ["STEP", "Edit src/a.md"]);
  assert.deepEqual([one("PostToolUseFailure", p).phase, one("PostToolUseFailure", p).say], ["FAILED", "Edit src/a.md failed"]);
  const wait = one("PermissionRequest", p);
  assert.deepEqual([wait.status, wait.waiting_on, wait.say], ["waiting", "you", "needs your permission: Edit src/a.md"]);
});

test("the Agent result ties a seat to its task, at launch and at the end", () => {
  const p = { tool_name: "Agent", tool_input: { description: "Count files", subagent_type: "Explore" } };
  const launched = one("PostToolUse", { ...p, tool_response: { status: "async_launched", agentId: "ff00112233" } });
  assert.deepEqual([launched.agent, launched.waiting_on, launched.seat, launched.seat_title], ["main", "Explore-ff001122", "Explore-ff001122", "Count files"]);
  const ended = one("PostToolUse", { ...p, tool_response: { status: "completed", agentId: "ff00112233" } });
  assert.deepEqual([ended.waiting_on, ended.say], ["", "has the result from Explore-ff001122"]);
  assert.deepEqual(buildLines("PostToolUse", { ...p, tool_response: {} }), []);
});

test("tokens are reported as the contract's cost fields", () => {
  const l = one("SubagentStop", SEAT, { tokens: 23817 });
  assert.deepEqual([l.cost, l.cost_unit], [23817, "tokens"]);
  assert.equal("cost" in one("SubagentStop", SEAT, { tokens: NaN }), false);
});

test("untyped subagent events are internal helpers, not seats", () => {
  for (const [e, p] of [["SubagentStop", { agent_id: "a1", agent_type: "" }], ["SubagentStop", { agent_id: "a1" }], ["SubagentStart", { agent_id: "a1", agent_type: " " }]]) {
    assert.deepEqual(buildLines(e, p), []);
  }
});

test("malformed or unknown input yields no lines", () => {
  for (const p of [null, undefined, "x", 5, [], {}, { tool_name: "Agent", tool_input: "x", tool_response: 3 }]) assert.deepEqual(buildLines("PostToolUse", p), []);
  assert.deepEqual(buildLines("Nope", {}), []);
});

test("hostile text stays one JSON object per line, without control or direction characters", () => {
  const nasty = "x\n{\"y\":1}\r\n\u009b31m\u202egnp\u200b".repeat(20);
  const text = serialize(buildLines("SubagentStop", { agent_type: "a\nb", agent_id: "1", last_assistant_message: nasty }, { messages: true, title: nasty }));
  assert.equal(text.split("\n").length, 2);
  assert.doesNotMatch(JSON.stringify(JSON.parse(text)), /\\n|\\u|[\u0080-\u009f\u200b-\u200f\u202a-\u202e]/);
});

test("every line fills the board client's required fields with non-empty strings", () => {
  const evs = [["SubagentStart", SEAT], ["SubagentStop", SEAT], ["PostToolUse", { tool_name: "Bash" }], ["PostToolUseFailure", { tool_name: "Bash" }],
    ["PermissionRequest", { tool_name: "Bash" }], ["PreToolUse", { tool_name: "Agent" }], ["Stop", {}]];
  for (const [e, p] of evs) {
    const lines = buildLines(e, p);
    assert.equal(lines.length, 1, e);
    for (const l of lines) for (const f of ["agent", "task", "phase", "status", "artifact"]) assert.ok(typeof l[f] === "string" && l[f] !== "", `${e}.${f}`);
  }
});

test("parallel seats of one type never hold the same task, and every claim is released", () => {
  const a = { agent_type: "Explore", agent_id: "aaaaaaaa1" };
  const b = { agent_type: "Explore", agent_id: "bbbbbbbb1" };
  const step = { tool_name: "Read", tool_input: { file_path: "/x" } };
  const claims = new Map();
  for (const [e, p] of [["SubagentStart", a], ["SubagentStart", b], ["PostToolUse", { ...step, ...a }], ["PostToolUse", { ...step, ...b }], ["PostToolUse", step], ["SubagentStop", a], ["SubagentStop", b], ["Stop", {}]]) {
    for (const l of buildLines(e, p)) {
      const held = claims.get(l.task) ?? new Set();
      if (l.status === "running") held.add(l.agent); else held.delete(l.agent);
      claims.set(l.task, held);
      assert.ok(held.size <= 1, `${l.task} is held by ${[...held]}`);
    }
  }
  assert.deepEqual([...claims].filter(([, h]) => h.size), []);
});

test("closeOpen ends only what was left open", () => {
  const text = serialize([...buildLines("SubagentStart", SEAT, { title: "T" }), ...buildLines("SubagentStart", { agent_type: "b", agent_id: "2" }), ...buildLines("SubagentStop", { agent_type: "b", agent_id: "2" })]);
  const closed = closeOpen(text + "not json\n", NOW);
  assert.deepEqual(closed.map((l) => [l.agent, l.status, l.title]), [["reviewer-abcd1234", "blocked", "T"]]);
  assert.deepEqual(closeOpen(text + serialize(closed)), []);
});

test("an approved call ends the wait", () => {
  const l = one("ToolRun", { ...SEAT, tool_name: "Bash" });
  assert.deepEqual([l.agent, l.phase, l.status, l.say, l.waiting_on], ["reviewer-abcd1234", "RESUMED", "running", "running Bash", ""]);
});

test("the less tidy credential forms are masked too", () => {
  // Made-up values, assembled here so secret scanners do not read the source as a leak.
  const v = ["not", "a", "real", "value"].join("-");
  const cases = [
    `SECRET_KEY=${v}`, `PRIVATE_KEY=${v}`, `DB_PASS=${v}`, `login --password ${v} now`, `curl -u admin:${v} http://x`,
    `Authorization: token ${v}`, "ya29" + `.${v}`, "SG" + `.${v}.${v}`, "whsec" + "_not_a_real_value",
    "https://hooks.slack.com/services/" + v, `AccountKey=${v};x`, `redis://:${v}@host`,
  ].map((text) => [text, v.slice(0, 5)]);
  cases[8][1] = "real_value";
  for (const [text, secret] of cases) assert.ok(!redact(text).includes(secret), text.slice(0, 12));
  for (const plain of ["git push -u origin main", "docker run -it img", "Fix the keyboard: handler", "bypass: none"]) assert.equal(redact(plain), plain);
});

test("masking leaves ordinary text alone and catches curl and JSON forms", () => {
  for (const plain of ["max_tokens: 4096", "token_count: 500", "input_tokens=1200", "tokenizer = load()", "secretary: Bob",
    "bypass_passed: 3", "docker run -u root:root img", "git push -u origin:main", "sort -u a:b"]) assert.equal(redact(plain), plain);
  const v = ["not", "a", "real", "value"].join("-");
  for (const text of [`curl -u "alice:${v}"`, `curl -ualice:${v}`, `curl --user alice:${v}`, `curl -s -u alice:12345-${v}`,
    `"Authorization": "token ${v}"`, `AWS_SECRET_ACCESS_KEY=${v}`, `SECRET_KEY_BASE=${v}`]) assert.ok(!redact(text).includes(v), text.slice(0, 14));
});

test("credential names are masked however they are written", () => {
  // Made-up value, assembled so scanners do not read it as a leak.
  const v = ["zz", "not", "real"].join("-");
  for (const text of [`DB_PASSWORD_PROD=${v}`, `TOKEN_PROD=${v}`, `PASSWORD1=${v}`, `secretKey: ${v}`, `client_secrets=${v}`,
    `API_TOKENS=${v}`, `password_hash=${v}`, `PGPASSWORD=${v}`, `authToken: "${v}"`, `SECRETKEY=${v}`, `apiKeyProd=${v}`,
    `max_tokens=5&token=${v}`, `curl \\\n -u alice:${v} http://x`, `curl -su alice:${v}`, `curl -u alice:"${v}"`,
    `curl "http://x?a=1&b=2" -u alice:${v}`]) assert.ok(!redact(text).includes(v), text.slice(0, 16));
  assert.equal(redact("DB_PASS=12345"), "DB_PASS=[redacted]");
  for (const plain of ["tokens: 500", "API_TOKEN_LIMIT=100", "PASS: 7 pages", "pass: 3"]) assert.equal(redact(plain), plain);
});

test("run-together and stacked names are masked, and other commands are left alone", () => {
  const v = ["48", "21", "39", "77"].join("");
  for (const text of [`SSH_PASSPHRASE=${v}`, `db_passcode: ${v}`, `passkey=${v}`, `_pass=${v}`, `PASSWORDFILE=${v}`, `passwordHash=${v}`,
    `passwordvalue=${v}`, `input_password=${v}`, `bypass: password: ${v}`, `pass: token: ${v}`, `compass: DB_PASSWORD = ${v}`, `tokens: secret: ${v}`])
    assert.ok(!redact(text).includes(v), text.slice(0, 18));
  for (const plain of ["curl -s x | docker run -u 1000:1000 img", "max_tokens=None", "token_type: bearer", "tokenizer = load()"]) assert.equal(redact(plain), plain);
});

test("encoded values, odd spellings and curl with quoted data stay masked", () => {
  const v = ["c2Vj", "cmV0", "dmFs", "dWU="].join("");
  for (const text of [`password: ${v}`, `API_KEY=${v}`, `db_passwort=${v}`, `db_passValue=${v}`, `token_type=${v}`, `API_TOKEN_LIMIT=${v}`,
    `curl -d "{\\"a\\":\\"x;y\\"}" -u bob:${v} x`, `curl -d 'one\ntwo' -u bob:${v} x`, `curl -d 'it'\\''s' -u bob:${v} x`, `curl http://x?a=1&b=2 -u bob:${v}`])
    assert.ok(!redact(text).includes(v), text.slice(0, 20));
});

test("no input makes masking slow or overflow", () => {
  for (const unit of ["pass=", "pass:", "compass=", "pass-", "token-", "token=", "a-", "curl ", "curl -u ", "\\\n", "eyJ-", "//a:", " -x", "u", "curl -uu"]) {
    const started = Date.now();
    redact("curl -" + unit.repeat(Math.ceil(20000 / unit.length)));
    assert.ok(Date.now() - started < 1000, JSON.stringify(unit));
  }
});

test("common credential shapes are masked, ordinary text is not", () => {
  const fake = [["sk", "ant-api03-abcdefgh12345678"].join("-"), "ghp" + "_abcdefghijklmnop1234", "AKIA" + "ABCDEFGHIJKLMNOP", "Bearer abcdefgh.12345678",
    "password: hunter2hunter2", 'API_KEY="abc def"', "postgres://u:pa55word@db/x", "-----BEGIN PRIVATE KEY-----\nabc"];
  const inner = ["ant-api03", "ghp_", "AKIA", "abcdefgh.1", "hunter2", "abc def", "pa55word", "abc"];
  fake.forEach((f, i) => assert.ok(!redact(`x ${f}`).includes(inner[i]), f.slice(0, 6)));
  for (const plain of ["Read src/token.ts and task-list.md", "The password form works", "https://example.com/a?b=1"]) assert.equal(redact(plain), plain);
});
