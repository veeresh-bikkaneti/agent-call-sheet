#!/usr/bin/env python3
"""Integration: call-sheet-live hooks -> crew-run.jsonl -> board_server contract.
Run with: python3 features/eval/tests/test_call_sheet_live.py
"""
import json, os, subprocess, sys, tempfile, threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "features" / "live-debugger"))
from board_server import validate_event, fold_state  # noqa: E402

REC = ROOT / "mods" / "call-sheet-live" / "hooks" / "record.mjs"
RESET = ROOT / "mods" / "call-sheet-live" / "hooks" / "reset.mjs"


def hook(run, event, payload, raw=None):
    env = dict(os.environ, CLAUDE_PLUGIN_OPTION_RUNFILE=str(run))
    data = raw if raw is not None else json.dumps(payload)
    return subprocess.run(["node", str(REC), event], input=data, text=True, env=env).returncode


def lines(run):
    return [json.loads(l) for l in Path(run).read_text().splitlines()]


def test_multi_subagent_run_is_board_valid():
    with tempfile.TemporaryDirectory() as d:
        run = Path(d) / "crew-run.jsonl"
        threads = []
        for i in range(8):  # concurrent hooks must not interleave partial lines
            p = {"agent_type": "builder" if i % 2 else "reviewer", "agent_id": f"id{i:02d}xx"}
            threads.append(threading.Thread(target=hook, args=(run, "SubagentStart", p)))
        for t in threads: t.start()
        for t in threads: t.join()
        hook(run, "SubagentStop", {"agent_type": "builder", "agent_id": "id01xx", "last_assistant_message": "done"})
        hook(run, "PostToolUse", {"tool_name": "Edit", "tool_input": {"file_path": "a.md"}})
        hook(run, "Stop", {})
        rows = lines(run)
        assert len(rows) == 8 * 2 + 2 + 1 + 1
        for r in rows:
            # board.html drops a line whose required fields are empty strings
            assert all(isinstance(r[f], str) and r[f] for f in ("agent", "task", "phase", "status", "artifact")), r
            stored, err = validate_event(dict(r))
            assert err is None, (err, r)
        state = fold_state(run, 300)
        assert state["skipped_lines"] == 0
        assert "builder-id01xx" in state["agents"] and "main" in state["agents"]
        assert state["agents"]["builder-id01xx"]["last_line"]["say"] == "done"
        assert state["agents"]["main"]["last_line"]["status"] == "done"


def test_malformed_input_never_fails_or_writes():
    with tempfile.TemporaryDirectory() as d:
        run = Path(d) / "crew-run.jsonl"
        for raw in ("", "not json", "[1]", "null", "{"):
            assert hook(run, "SubagentStart", None, raw=raw) == 0
        assert hook(run, "Unknown", {"a": 1}) == 0
        assert not run.exists()


def test_reset_archives_without_deleting():
    with tempfile.TemporaryDirectory() as d:
        run = Path(d) / "crew-run.jsonl"
        hook(run, "Stop", {})
        env = dict(os.environ, CLAUDE_PLUGIN_OPTION_RUNFILE=str(run))
        subprocess.run(["node", str(RESET)], env=env, check=True, capture_output=True)
        assert not run.exists()
        arch = list((Path(d) / "crew-run-archive").glob("crew-run.*.jsonl"))
        assert len(arch) == 1 and len(arch[0].read_text().splitlines()) == 1


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn(); print(f"PASS {name}")
