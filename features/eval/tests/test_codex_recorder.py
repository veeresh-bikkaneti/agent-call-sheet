#!/usr/bin/env python3
"""
Tests for codex_recorder.py, recorder.py and the board server's follower.
Run with: python3 features/eval/tests/test_codex_recorder.py
"""

import http.client
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.parse import urlsplit

LIVE = Path(__file__).resolve().parent.parent.parent / "live-debugger"
sys.path.insert(0, str(LIVE))

from codex_recorder import EVENTS, hook_config, map_payload
from test_live_debugger import _board, _call

RECORDER = LIVE / "codex_recorder.py"
REQUIRED = ("agent", "task", "phase", "status", "artifact", "say")
TS = "2026-12-30T00:00:00Z"


def _payload(event="SubagentStop", agent_id="01a2c82b-55a9-72f0-97c3-6893d0d4ba97", **extra):
    return {"hook_event_name": event, "agent_id": agent_id, "agent_type": "default",
            "session_id": "s", "turn_id": "t1", **extra}


def _env(home):
    return dict(os.environ, HOME=str(home), USERPROFILE=str(home), PYTHONDONTWRITEBYTECODE="1")


def _record(home, stdin):
    """One hook call. It must always exit 0 and print nothing."""
    data = stdin if isinstance(stdin, bytes) else json.dumps(stdin).encode("utf-8")
    r = subprocess.run([sys.executable, str(RECORDER)], input=data, capture_output=True,
                       env=_env(home), timeout=30)
    assert (r.returncode, r.stdout, r.stderr) == (0, b"", b""), r


def _lines(home):
    text = (Path(home) / ".agent-call-sheet" / "run.jsonl").read_text(encoding="utf-8")
    return [json.loads(line) for line in text.split("\n") if line]


def test_mapping():
    start = map_payload(_payload("SubagentStart"), TS)
    told = map_payload(_payload("UserPromptSubmit", prompt="Count the packs"), TS, is_brief=True)
    stop = map_payload(_payload(last_assistant_message="Found 3."), TS)
    for line in (start, told, stop):
        assert all(isinstance(line[f], str) and line[f].strip() for f in REQUIRED), line
    assert start["agent"] == told["agent"] == stop["agent"]
    assert start["task"] == stop["task"]  # the stop releases the start's claim
    assert [start["status"], told["status"], stop["status"]] == ["running", "running", "done"]
    assert "brief not captured" in start["say"]
    assert told["say"] == "Told: Count the packs"
    assert stop["say"] == "Turn ended (success not verified). Last message: Found 3."
    other = map_payload(_payload("SubagentStart", agent_id="01a2c82b-55a9-72f0-97c3-000000000000"), TS)
    assert other["agent"] != start["agent"] and other["task"] != start["task"]

    assert "brief not captured" in map_payload(_payload("UserPromptSubmit", prompt=None), TS, True)["say"]
    assert "private" not in map_payload(_payload("UserPromptSubmit", prompt="private"), TS)["say"]
    assert "not verified" in map_payload(_payload(last_assistant_message=None, agent_type=None), TS)["say"]
    # the person's own prompt carries no agent_id and is never recorded
    assert map_payload({"hook_event_name": "UserPromptSubmit", "prompt": "secret"}, TS) is None
    assert map_payload(_payload("Stop"), TS) is None

    long = map_payload(_payload(last_assistant_message="x" * 50_000), TS)["say"]
    assert len(long) == 2000 and long.endswith("[truncated]")
    dirty = map_payload(_payload(last_assistant_message="a\x00\x1b[31m\u202e\ud800\r\nb",
                                 agent_type="x\ny"), TS)
    assert dirty["say"].endswith("Last message: a[31m\nb") and dirty["agent"].startswith("x y-")
    print("codex mapping OK")


def test_record_and_private_file():
    with tempfile.TemporaryDirectory() as home:
        for event in EVENTS:
            _record(home, _payload(event, prompt="brief", last_assistant_message="report"))
        assert [line["status"] for line in _lines(home)] == ["running", "running", "done"]
        folder = Path(home) / ".agent-call-sheet"
        if os.name != "nt":
            assert folder.stat().st_mode & 0o777 == 0o700
            assert (folder / "run.jsonl").stat().st_mode & 0o777 == 0o600
    print("recorder writes a private run file")


def test_only_the_spawn_brief_is_saved():
    with tempfile.TemporaryDirectory() as home:
        def prompt(text, **extra):
            _record(home, _payload("UserPromptSubmit", prompt=text, **extra))
            return _lines(home)[-1]["say"]

        other = "Received a further message (not saved)."
        assert prompt("typed-1") == other  # no start seen, e.g. a resumed thread
        _record(home, _payload("SubagentStart"))
        assert prompt("typed-2", turn_id="t2") == other
        assert prompt("the brief") == "Told: the brief"
        assert prompt("typed-3") == other  # steered into the same turn
        _record(home, _payload("SubagentStart", turn_id="t3"))
        _record(home, _payload(turn_id="t3"))  # ended without a brief prompt
        assert prompt("typed-4", turn_id="t3") == other
        _record(home, _payload("SubagentStart", turn_id="t4"))
        racers = []
        for i in range(8):
            proc = subprocess.Popen([sys.executable, str(RECORDER)], stdin=subprocess.PIPE, env=_env(home))
            proc.stdin.write(json.dumps(_payload("UserPromptSubmit", prompt=f"race-{i}",
                                                 turn_id="t4")).encode("utf-8"))
            racers.append(proc)
        for proc in racers:
            proc.stdin.close()
        for proc in racers:
            proc.wait(timeout=30)
        says = [line["say"] for line in _lines(home)]
        assert sum(s.startswith("Told: race-") for s in says) == 1, says
        assert not any("typed" in s for s in says), says
        assert not list((Path(home) / ".agent-call-sheet").glob("brief-*"))
    print("only the spawn brief is saved from prompts")


def test_bad_input_never_blocks():
    with tempfile.TemporaryDirectory() as home:
        for stdin in (b"", b"null", b"[1]", b"{oops", b"\xff\xfe", b"[" * 100_000,
                      b" " * (16 * 1024 * 1024 + 1)):
            _record(home, stdin)
        folder = Path(home) / ".agent-call-sheet"
        assert not (folder / "run.jsonl").exists()
        assert len((folder / "recorder.log").read_text(encoding="utf-8").splitlines()) == 7
        not_a_dir = Path(home) / "file"
        not_a_dir.write_text("x")
        started = time.monotonic()
        _record(not_a_dir, _payload())  # unwritable: nowhere even to log
        assert time.monotonic() - started < 10
    print("recorder survives bad, huge, null and unwritable input")


def test_links_refused():
    with tempfile.TemporaryDirectory() as home, tempfile.TemporaryDirectory() as elsewhere:
        target = Path(elsewhere) / "victim"
        target.write_text("keep", encoding="utf-8")
        folder = Path(home) / ".agent-call-sheet"
        folder.mkdir()
        try:
            os.symlink(target, folder / "run.jsonl")
        except OSError:
            print("NOT RUN: links refused (this account cannot create symlinks)")
            return
        _record(home, _payload())
        assert target.read_text(encoding="utf-8") == "keep"
        shutil.rmtree(folder)
        os.symlink(elsewhere, folder, target_is_directory=True)
        _record(home, _payload())
        assert os.listdir(elsewhere) == ["victim"]
    print("recorder refuses symlinks")


def test_concurrent_appends():
    with tempfile.TemporaryDirectory() as home:
        procs = []
        for i in range(24):
            proc = subprocess.Popen([sys.executable, str(RECORDER)], stdin=subprocess.PIPE, env=_env(home))
            proc.stdin.write(json.dumps(_payload(agent_id=f"a{i}",
                                                 last_assistant_message="é" * 3000)).encode("utf-8"))
            procs.append(proc)
        for proc in procs:
            proc.stdin.close()
        assert [proc.wait(timeout=30) for proc in procs] == [0] * 24
        assert len({line["agent"] for line in _lines(home)}) == 24
    print("recorder appends safely from 24 processes")


def test_hook_command():
    """The printed command works in the shell Codex uses, and a moved script exits 0."""
    handler = hook_config(sys.executable, str(RECORDER))["hooks"]["SubagentStop"][0]["hooks"][0]
    moved = hook_config(sys.executable, str(RECORDER) + ".gone")["hooks"]["SubagentStop"][0]["hooks"][0]
    if os.name == "nt":  # as Codex 0.180.0 wraps a PowerShell command
        suffix = "\nif ($?) { exit 0 }\nif ($LASTEXITCODE) { exit $LASTEXITCODE }\nexit 1"
        shell = lambda h: ["powershell", "-NoProfile", "-Command", h["commandWindows"] + suffix]
    else:
        shell = lambda h: ["/bin/sh", "-c", h["command"]]
    with tempfile.TemporaryDirectory() as home:
        for h in (handler, moved):
            r = subprocess.run(shell(h), input=json.dumps(_payload()).encode("utf-8"),
                               capture_output=True, env=_env(home), timeout=60)
            assert r.returncode == 0 and r.stdout == b"", r
        assert len(_lines(home)) == 1
    print("hook command runs through the shell")


def test_server_streams_external_appends():
    with _board(BOARD_AUTH_TOKEN="s3cret") as (base, run_file, _):
        def append(text):
            with open(run_file, "a", encoding="utf-8", newline="") as handle:
                handle.write(text)

        def nudge(name):
            assert _call(base + "/nudge", {"agent": name, "message": "m"},
                         Authorization="Bearer s3cret")[0] == 201

        def stream():
            conn = http.client.HTTPConnection(urlsplit(base).netloc, timeout=10)
            conn.request("GET", "/stream")
            return conn, conn.getresponse()

        def data(response):
            while True:
                line = response.readline()
                assert line, "stream closed"
                if line.startswith(b"data: ") and line != b"data: {}\n":
                    return json.loads(line[6:])["agent"]

        append('{"agent": "early"}\n')
        first, live = stream()
        try:
            assert data(live) == "early"
            append('{"agent": "external"}\r\n{"agent": "par')
            assert data(live) == "external"
            append('tial"}\n')
            assert data(live) == "partial"
            nudge("posted")
            assert data(live) == "posted"
            append('{"agent": "unread"}\n')
            second, late = stream()  # connects before the follower may have run
            try:
                nudge("last")
                for name in ("early", "external", "partial", "posted", "unread", "last"):
                    assert data(late) == name
                assert [data(live), data(live)] == ["unread", "last"]  # nothing twice
            finally:
                second.close()
        finally:
            first.close()
    print("board_server streams externally appended lines once")


def test_server_repairs_partial_line_and_notices_rewrites():
    with _board(BOARD_AUTH_TOKEN="s3cret") as (base, run_file, _):
        path = Path(run_file)

        def agents():
            conn = http.client.HTTPConnection(urlsplit(base).netloc, timeout=10)
            conn.request("GET", "/stream")
            return conn, conn.getresponse()

        def until_ready(response):
            seen = []
            while True:
                line = response.readline()
                if line == b"event: ready\n":
                    return seen
                if line.startswith(b"data: "):
                    seen.append(line[6:].decode().strip())

        path.write_bytes(b'{"agent": "half')
        assert _call(base + "/nudge", {"agent": "posted", "message": "m"},
                     Authorization="Bearer s3cret")[0] == 201
        assert json.loads(path.read_text(encoding="utf-8").split("\n")[1])["agent"] == "posted"

        for replacement in (b'{"agent": "larger-%d"}\n' % 1 + b"\n" * 500, b'{"agent": "same"}\n',
                            b'{"agent": "SAME"}\n'):
            conn, live = agents()
            try:
                until_ready(live)
                path.with_name("new").write_bytes(replacement)
                os.replace(path.with_name("new"), path)
                while live.readline():  # the server ends the stream
                    pass
            finally:
                conn.close()
            conn, again = agents()
            try:
                assert until_ready(again) == [replacement.split(b"\n")[0].decode()]
            finally:
                conn.close()
    print("board_server repairs a partial line and restarts streams on a rewrite")


if __name__ == "__main__":
    test_mapping()
    test_record_and_private_file()
    test_only_the_spawn_brief_is_saved()
    test_bad_input_never_blocks()
    test_links_refused()
    test_concurrent_appends()
    test_hook_command()
    test_server_streams_external_appends()
    test_server_repairs_partial_line_and_notices_rewrites()
    print("\nAll recorder tests passed!")
