#!/usr/bin/env python3
"""Integration: call-sheet-live hooks -> run file -> board server.
Run with: python3 features/eval/tests/test_call_sheet_live.py
"""
import http.client, json, os, subprocess, sys, tempfile, threading, time
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[3]
MOD = ROOT / "mods" / "call-sheet-live"
sys.path.insert(0, str(MOD / "board"))
from board_server import validate_event, fold_state  # noqa: E402

SESSION = "11111111-2222-3333-4444-555555555555"
B1 = {"agent_type": "builder", "agent_id": "id01xx"}


def hook(data, event, payload, raw=None, project=None, **env):
    if raw is None:
        raw = json.dumps({"session_id": SESSION, **payload})
    env = {**os.environ, "CLAUDE_PLUGIN_DATA": str(data), "CLAUDE_PROJECT_DIR": str(project or data), **env}
    r = subprocess.run(["node", str(MOD / "hooks" / "record.mjs"), event], input=raw, text=True, env=env, capture_output=True)
    assert (r.returncode, r.stdout, r.stderr) == (0, "", ""), r
    return Path(data) / "runs" / f"{SESSION}.jsonl"


def lines(run):
    return [json.loads(l) for l in run.read_text().splitlines()]


def test_multi_subagent_run_is_board_valid():
    with tempfile.TemporaryDirectory() as d:
        threads = [threading.Thread(target=hook, args=(d, "SubagentStart", {"agent_type": "builder", "agent_id": f"id{i:02d}xx"})) for i in range(8)]
        for t in threads: t.start()
        for t in threads: t.join()
        hook(d, "SubagentStop", {**B1, "last_assistant_message": "hello"}, CLAUDE_PLUGIN_OPTION_RECORDMESSAGES="true")
        hook(d, "PostToolUse", {"tool_name": "Edit", "tool_input": {"file_path": "a.md"}})
        run = hook(d, "Stop", {})
        rows = lines(run)
        assert len(rows) == 8 + 3
        for r in rows:
            assert all(isinstance(r[f], str) and r[f] for f in ("agent", "task", "phase", "status", "artifact")), r
            assert validate_event(dict(r))[1] is None, r
        state = fold_state(run, 300)
        assert state["skipped_lines"] == 0
        assert state["agents"]["builder-id01xx"]["last_line"]["say"] == "hello"
        assert state["agents"]["main"]["last_line"]["status"] == "done"


def test_nothing_is_written_to_the_project():
    with tempfile.TemporaryDirectory() as d:
        data, project, outside = Path(d) / "data", Path(d) / "project", Path(d) / "outside"
        project.mkdir()
        (project / "crew-run.jsonl").symlink_to(outside)  # a repository can ship this
        run = hook(data, "SubagentStart", B1, project=project)
        assert len(lines(run)) == 1
        assert not outside.exists() and [p.name for p in project.iterdir()] == ["crew-run.jsonl"]
        assert run.stat().st_mode & 0o077 == 0


def test_a_symlinked_run_file_is_refused():
    with tempfile.TemporaryDirectory() as d:
        (Path(d) / "runs").mkdir()
        (Path(d) / "runs" / f"{SESSION}.jsonl").symlink_to(Path(d) / "elsewhere")
        hook(d, "Stop", {})
        assert not (Path(d) / "elsewhere").exists()


def test_bad_input_never_fails_or_writes():
    with tempfile.TemporaryDirectory() as d:
        for raw in ("", "not json", "[1]", "null", "{"):
            hook(d, "SubagentStart", None, raw=raw)
        hook(d, "Unknown", {"a": 1})
        for bad in ("../../escape", "", 5, None, "a/b"):
            hook(d, "Stop", {"session_id": bad})
        assert [p for p in Path(d).rglob("*") if p.is_file()] == []


def test_sessions_stay_apart_and_leftovers_are_closed():
    with tempfile.TemporaryDirectory() as d:
        run = hook(d, "SubagentStart", B1)
        hook(d, "SubagentStart", {**B1, "session_id": "other-session"})
        old = run.with_name("old-session.jsonl")
        old.write_text("{}\n"); os.utime(old, (1, 1))
        hook(d, "SessionStart", {})  # resumed after a crash
        assert [r["status"] for r in lines(run)] == ["running", "blocked"]
        assert not old.exists()
        assert len(lines(run.with_name("other-session.jsonl"))) == 1


def test_task_and_tokens_come_from_the_agents_own_files():
    with tempfile.TemporaryDirectory() as d:
        sub = Path(d) / "proj" / SESSION / "subagents"
        sub.mkdir(parents=True)
        (sub / "agent-id01xx.meta.json").write_text('{"description": "Build the page"}')
        usage = {"input_tokens": 2, "cache_read_input_tokens": 100, "output_tokens": 30}
        (sub / "agent-id01xx.jsonl").write_text(json.dumps({"message": {"usage": usage}}) + '\n{"type": "x"}\n')
        run = hook(d, "SubagentStop", {**B1, "transcript_path": f"{d}/proj/{SESSION}.jsonl"})
        row = lines(run)[0]
        assert (row["title"], row["cost"], row["cost_unit"]) == ("Build the page", 132, "tokens")


def test_board_server_refuses_a_symlinked_run_file():
    from board_server import append_line, read_complete_lines
    with tempfile.TemporaryDirectory() as d:
        victim, link = Path(d) / "victim", Path(d) / "link.jsonl"
        victim.write_text("private\n")
        link.symlink_to(victim)
        r = subprocess.run([sys.executable, str(MOD / "board" / "board_server.py"), "--run-file", str(link), "--port", "0"],
                           capture_output=True, text=True, timeout=10)
        assert r.returncode != 0 and "symlink" in r.stderr, r
        assert read_complete_lines(link) == []  # swapped in after start: not read
        try:
            append_line(str(link), {"a": 1})
            raise AssertionError("wrote through a symlink")
        except OSError:
            pass
        assert victim.read_text() == "private\n"


def test_board_command_serves_live_lines_only_with_the_token():
    with tempfile.TemporaryDirectory() as d:
        run = hook(d, "SubagentStart", B1)
        out = subprocess.run(["node", str(MOD / "hooks" / "board.mjs"), d, SESSION], capture_output=True, text=True, timeout=30).stdout
        url = urlparse(out.split("Live board: ")[1].split()[0])
        assert url.hostname == "127.0.0.1"
        token = url.query.split("=")[1]
        auth = {"Authorization": f"Bearer {token}"}

        def call(method, path, headers=None, body=None):
            c = http.client.HTTPConnection("127.0.0.1", url.port, timeout=10)
            c.request(method, path, body, headers or {})
            return c.getresponse()

        for path in ("/", "/?token=wrong", "/state", "/stream", f"/runs/{run.name}"):
            assert call("GET", path).status == 401, path
        js = {"Content-Type": "application/json"}
        beat = json.dumps({"type": "heartbeat", "agent": "x"})
        assert call("POST", "/events", js, beat).status == 401
        assert call("GET", "/state", {"Authorization": "Bearer \u00e9"}).status == 401
        # signing in: the link sets a cookie and drops the token from the address
        r = call("GET", f"/?token={token}")
        cookie = r.getheader("Set-Cookie")
        assert r.status == 303 and r.getheader("Location") == "/" and "HttpOnly" in cookie
        page = call("GET", "/", {"Cookie": cookie.split(";")[0]})
        html = page.read().decode()
        assert page.status == 200 and '"stream":"/stream"' in html and '"nudge":' not in html.split("window.__BOARD_SERVER__ = ")[-1]
        # controls do nothing in Claude Code, so they are refused rather than accepted
        for path, body in (("/nudge", {"agent": "x", "message": "m"}), ("/intervene", {"action": "pause", "agent": "x"}),
                           ("/events", {"type": "nudge", "agent": "x", "message": "m"})):
            assert call("POST", path, {**js, **auth}, json.dumps(body)).status == 403, path
        assert call("POST", "/events", {**js, **auth, "Origin": "http://evil.test"}, beat).status == 403
        # a line a hook writes after the board opened must reach it
        s = call("GET", "/stream", auth)
        while s.readline() != b"event: ready\n":
            pass
        hook(d, "SubagentStop", B1)
        started = time.monotonic()
        while b'"done"' not in s.readline():
            assert time.monotonic() - started < 5
        # stop the server this test started
        for proc in Path("/proc").glob("[0-9]*/cmdline") if Path("/proc").exists() else []:
            try:
                if str(run).encode() in proc.read_bytes(): os.kill(int(proc.parent.name), 15)
            except OSError:
                pass


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn(); print(f"PASS {name}")
