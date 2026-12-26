// Archive crew-run.jsonl to crew-run-archive/ (rename, nothing is deleted).
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { runFile } from "./lib/runfile.mjs";

const file = runFile();
if (!existsSync(file)) {
  console.log("No crew-run.jsonl to archive; run is already clean.");
} else {
  const dir = join(dirname(file), "crew-run-archive");
  mkdirSync(dir, { recursive: true });
  const dest = join(dir, `crew-run.${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`);
  renameSync(file, dest);
  console.log(`Archived to ${dest}`);
}
