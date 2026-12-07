// Hook entry: stdin payload -> appended run-file lines. Never fails the session.
import { appendFileSync } from "node:fs";
import { buildLines, serialize } from "./lib/events.mjs";
import { runFile } from "./lib/runfile.mjs";

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => (raw += c));
process.stdin.on("end", () => {
  try {
    const payload = JSON.parse(raw);
    const text = serialize(buildLines(process.argv[2], payload));
    // One write, O_APPEND: concurrent hooks interleave whole records only.
    if (text) appendFileSync(runFile(), text, { flag: "a" });
  } catch {
    // malformed payload or unwritable file: drop the record, keep the session
  }
});
