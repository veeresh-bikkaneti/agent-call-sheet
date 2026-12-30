// The log file's I/O. What goes into a line is decided in lib/crew.mjs.
import { record } from "./lib/crew.mjs";

// One write at a time, and each session keeps its own file: read what is there before
// the first write, so a resume adds to the log instead of replacing it.
export function note($, state, fields) {
  state.writing = state.writing.then(async () => {
    const id = await $.session.id();
    state.dir ??= `${(await $.process.hookEnv()).CLAUDE_PLUGIN_DATA}/runs`;
    const path = `${state.dir}/${id}.jsonl`;
    if (state.id !== id) {
      // A file that is there but cannot be read must not be written over: fail, and try again next time.
      const old = (await $.fs.exists(path)) ? String(await $.fs.read(path)) : "";
      state.log = old.split("\n").filter(Boolean).map((l) => l + "\n");
      state.id = id;
    }
    state.log.push(record(fields, await $.clock.now()));
    if (state.log.length > 2000) state.log.shift();
    await $.fs.write(path, state.log.join(""));
  }).catch(() => {}); // no log is better than a failed session
  return state.writing;
}
