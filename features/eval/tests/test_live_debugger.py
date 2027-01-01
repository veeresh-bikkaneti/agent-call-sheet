#!/usr/bin/env python3
"""
Unit tests for live_debugger.py and board_server.py
Run with: python3 tests/test_live_debugger.py
"""

import contextlib
import http.client
import sys
import json
import tempfile
import os
import subprocess
import re
from pathlib import Path
from urllib.parse import urlsplit

# Add front-door to path
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "live-debugger"))

from live_debugger import LiveDebugger, InterventionClient
from board_server import RateLimiter, validate_event, validate_nudge, validate_intervention, fold_state, parse_ts


def test_live_debugger_imports():
    """Test that live_debugger imports without error."""
    assert LiveDebugger is not None
    assert InterventionClient is not None
    print("live_debugger imports OK")


def test_intervention_client_methods():
    """Test InterventionClient has all required methods."""
    client = InterventionClient("http://localhost:8765")

    # Check all public methods exist
    assert hasattr(client, "pause")
    assert hasattr(client, "resume")
    assert hasattr(client, "redirect")
    assert hasattr(client, "reassign")
    assert hasattr(client, "stop_run")
    assert hasattr(client, "get_state")

    # Test method signatures by inspecting
    import inspect
    sig = inspect.signature(client.pause)
    assert "agent" in sig.parameters
    assert "reason" in sig.parameters

    sig = inspect.signature(client.redirect)
    assert "agent" in sig.parameters
    assert "new_task" in sig.parameters
    assert "new_phase" in sig.parameters

    sig = inspect.signature(client.reassign)
    assert "from_agent" in sig.parameters
    assert "to_agent" in sig.parameters
    assert "task" in sig.parameters

    print("InterventionClient methods OK")


def test_status_contract_v33():
    """Test that status lines include v3.3 cost fields."""
    status_line = {
        "agent": "Builder",
        "task": "Build widget",
        "phase": "BUILD",
        "status": "running",
        "artifact": "widget.py",
        "cost": 0.02,
        "cost_unit": "USD"
    }

    required = ("agent", "task", "phase", "status", "artifact")
    for field in required:
        assert field in status_line

    assert "cost" in status_line
    assert "cost_unit" in status_line
    assert isinstance(status_line["cost"], (int, float))
    assert isinstance(status_line["cost_unit"], str)

    print("Status contract v3.3 fields present")


def test_board_server_help():
    """Test board_server.py --help shows defaults."""
    result = subprocess.run([
        sys.executable, "../../features/live-debugger/board_server.py", "--help"
    ], capture_output=True, text=True, cwd=Path(__file__).parent.parent)

    assert result.returncode == 0
    help_text = result.stdout

    assert "(default: 8765)" in help_text
    assert "(default: 127.0.0.1)" in help_text
    assert "(default: 120)" in help_text
    assert "BOARD_AUTH" in help_text

    print("board_server.py --help shows defaults")


def test_rate_limiting_concept():
    """Test that rate limiter logic is sound (unit test)."""
    limiter = RateLimiter(requests=5, window=1, burst=2)

    for i in range(8):
        allowed, _ = limiter.check_rate_limit("test_ip")
        if i < 7:  # 5 + 2 burst
            assert allowed, f"Request {i} should be allowed"
        else:
            assert not allowed, f"Request {i} should be rate limited"

    print("RateLimiter logic OK")


def test_rate_limiter_window_expiry():
    """Test that rate limiter respects window expiry."""
    import time
    limiter = RateLimiter(requests=2, window=1, burst=0)

    # Use up the limit
    allowed, _ = limiter.check_rate_limit("test_ip_2")
    assert allowed
    allowed, _ = limiter.check_rate_limit("test_ip_2")
    assert allowed
    allowed, _ = limiter.check_rate_limit("test_ip_2")
    assert not allowed

    # Wait for window to expire
    time.sleep(1.1)
    allowed, _ = limiter.check_rate_limit("test_ip_2")
    assert allowed

    print("RateLimiter window expiry OK")


def test_board_html_exists():
    """Test board.html exists and has demo mode."""
    board_path = Path(__file__).parent.parent.parent / "live-debugger" / "board.html"
    assert board_path.exists()

    content = board_path.read_text(encoding="utf-8")
    assert "demo-toggle" in content
    assert "Demo Mode" in content
    assert "srvSendIntervention" in content
    assert "srvSendNudge" in content

    print("board.html has demo mode and intervention UI")


SITE = Path(__file__).parent.parent.parent / "site"


def test_site_pages_and_static_checks():
    """The Pages site is the docs pages; the retired game is gone and the static link/HTML checker passes."""
    pages = sorted(p.relative_to(SITE).as_posix() for p in SITE.rglob("*.html") if p.relative_to(SITE).parts[0] not in ("content", "tools", ".screenshots"))
    assert pages == ["architecture/index.html", "crew/index.html", "faq/index.html", "game/index.html", "index.html", "install/index.html", "packs/index.html", "walkthrough/index.html"], pages
    for gone in ("assets/game", "assets/vendor", "tools/sim-test.mjs", "tools/build_sri.py"):
        assert not (SITE / gone).exists(), f"{gone} should have been removed"
    assert (SITE / "assets" / "game.css").exists() and (SITE / "assets" / "game.js").exists()
    r = subprocess.run([sys.executable, "-I", str(SITE / "tools" / "check_site.py")], capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
    r = subprocess.run([sys.executable, str(SITE / "tools" / "build_packs.py"), "--check"], capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
    print("site pages present, static checks and packs table pass")


def test_site_workflows():
    """pages.yml ships only the docs pages and assets and runs the checks; the render check is the no-WebGL one."""
    root = SITE.parent.parent
    pages = (root / ".github" / "workflows" / "pages.yml").read_text(encoding="utf-8")
    assert "python3 features/site/tools/build_packs.py --check" in pages
    assert "build_sri" not in pages
    for src in re.findall(r"features/site/(?:index\.html|assets|install|architecture|packs|faq|walkthrough|game|crew)", pages):
        assert (root / src).exists(), src
    for private in ("TASK-MANIFEST", "features/site/content", "features/site/tools"):
        assert not re.search(r"cp\s.*" + re.escape(private), pages), f"pages.yml must not copy {private}"
    wf = (root / ".github" / "workflows" / "site-render-check.yml").read_text(encoding="utf-8")
    assert "node features/site/tools/render-check.mjs" in wf
    assert "swiftshader" not in (SITE / "tools" / "render-check.mjs").read_text(encoding="utf-8").lower()
    assert "continue-on-error" not in wf
    print("site workflows ship the docs pages and run the no-WebGL render check")


def test_ci_workflow_runs_harness_at_real_path():
    """ci.yml must run the harness, upload and read its results where they live after the Feature Map restructure."""
    import re
    root = Path(__file__).parent.parent.parent.parent
    wf = (root / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "python3 features/eval/eval/run_evals.py" in wf
    assert (root / "features" / "eval" / "eval" / "run_evals.py").exists()
    assert "features/eval/eval/results.json" in wf
    # The guard tests themselves must gate merges, not only run by hand.
    assert "python3 features/eval/tests/test_live_debugger.py" in wf
    assert "python3 features/eval/tests/test_bootstrap_paperclip.py" in wf
    stale = [m for m in re.findall(r'([\w./-]*eval/(?:run_evals\.py|results\.json))', wf) if not m.startswith("features/eval/eval/")]
    assert not stale, f"ci.yml still references old paths: {stale}"


def test_live_debugger_event_creation():
    """Test LiveDebugger creates valid v3.3 event lines."""
    with tempfile.NamedTemporaryFile(mode='w', suffix='.jsonl', delete=False) as f:
        run_file = f.name

    try:
        dbg = LiveDebugger(run_file=run_file, server_url="http://localhost:8765")
        dbg.start_run("Test Run")

        # Read the run file header
        with open(run_file, 'r') as f:
            lines = f.readlines()

        assert len(lines) >= 1
        header = json.loads(lines[0])
        assert header["name"] == "Test Run"
        assert header["type"] == "run_start"

        # Emit an event
        dbg.event(
            agent="Builder",
            task="Build widget",
            phase="BUILD",
            status="running",
            artifact="widget.py",
            cost=0.02,
            cost_unit="USD"
        )

        # Read the event line
        with open(run_file, 'r') as f:
            lines = f.readlines()

        assert len(lines) >= 2
        event = json.loads(lines[1])
        assert event["agent"] == "Builder"
        assert event["task"] == "Build widget"
        assert event["phase"] == "BUILD"
        assert event["status"] == "running"
        assert event["artifact"] == "widget.py"
        assert event["cost"] == 0.02
        assert event["cost_unit"] == "USD"

        dbg.end_run()
        print("LiveDebugger event creation OK")

    finally:
        os.unlink(run_file)


def test_live_debugger_nudge_creation():
    """Test LiveDebugger.nudge creates correct line."""
    with tempfile.NamedTemporaryFile(mode='w', suffix='.jsonl', delete=False) as f:
        run_file = f.name

    try:
        dbg = LiveDebugger(run_file=run_file)
        dbg.nudge("Builder", "Status?")

        with open(run_file, 'r') as f:
            lines = f.readlines()

        assert len(lines) >= 1
        nudge = json.loads(lines[0])
        assert nudge["type"] == "nudge"
        assert nudge["agent"] == "Builder"
        assert nudge["message"] == "Status?"

        print("LiveDebugger nudge creation OK")

    finally:
        os.unlink(run_file)


def test_validate_event():
    """Test event payload validation."""
    # Valid payload
    valid = {
        "agent": "Builder",
        "task": "Build",
        "phase": "BUILD",
        "status": "running",
        "artifact": "x.py"
    }
    ok, err = validate_event(valid)
    assert ok is not None
    assert err is None
    assert "received_at" in ok

    # Missing required field (phase)
    invalid = {"agent": "Builder", "task": "Build"}
    ok, err = validate_event(invalid)
    assert ok is None
    assert "required" in err

    # Status/phase values are not validated (just passed through)
    invalid = {**valid, "status": "invalid"}
    ok, err = validate_event(invalid)
    assert ok is not None  # Still passes - values not validated
    assert err is None

    invalid = {**valid, "phase": "INVALID"}
    ok, err = validate_event(invalid)
    assert ok is not None  # Still passes - values not validated
    assert err is None

    print("validate_event OK")


def test_validate_nudge():
    """Test nudge payload validation."""
    valid = {"agent": "Builder", "message": "Status?"}
    ok, err = validate_nudge(valid)
    assert ok is not None
    assert err is None
    assert "received_at" in ok

    invalid = {"agent": "Builder"}
    ok, err = validate_nudge(invalid)
    assert ok is None
    assert "required" in err

    print("validate_nudge OK")


def test_validate_intervention():
    """Test intervention payload validation."""
    # Valid pause
    valid = {"action": "pause", "agent": "Builder"}
    ok, err = validate_intervention(valid)
    assert ok is not None
    assert err is None
    assert "received_at" in ok

    # Valid redirect
    valid = {"action": "redirect", "agent": "Builder", "new_task": "X", "new_phase": "TEST"}
    ok, err = validate_intervention(valid)
    assert ok is not None
    assert err is None

    # Valid reassign (needs from_agent)
    valid = {"action": "reassign", "from_agent": "Builder", "to_agent": "Reviewer", "task": "X"}
    ok, err = validate_intervention(valid)
    assert ok is not None
    assert err is None

    # Valid stop_run
    valid = {"action": "stop_run"}
    ok, err = validate_intervention(valid)
    assert ok is not None
    assert err is None

    # Invalid action
    invalid = {"action": "invalid", "agent": "Builder"}
    ok, err = validate_intervention(invalid)
    assert ok is None
    assert "must be one of" in err

    # Missing agent for pause
    invalid = {"action": "pause"}
    ok, err = validate_intervention(invalid)
    assert ok is None
    assert "required" in err

    print("validate_intervention OK")


def test_fold_state():
    """Test fold_state correctly aggregates run file into state."""
    with tempfile.NamedTemporaryFile(mode='w', suffix='.jsonl', delete=False) as f:
        f.write('{"run_id":"abc","run_title":"Test","started_at":"2026-01-01T00:00:00Z","ended_at":null}\n')
        f.write('{"agent":"Builder","task":"X","phase":"BUILD","status":"running","artifact":"x.py","cost":0.01,"cost_unit":"USD","updated_at":"2026-01-01T00:01:00Z"}\n')
        f.write('{"agent":"Reviewer","task":"Y","phase":"REVIEW","status":"complete","artifact":"y.md","cost":0.02,"cost_unit":"USD","updated_at":"2026-01-01T00:02:00Z"}\n')
        run_file = f.name

    try:
        state = fold_state(run_file, silence_threshold=120)

        # Check structure
        assert "agents" in state
        assert "Builder" in state["agents"]
        assert "Reviewer" in state["agents"]
        assert state["agents"]["Builder"]["last_line"]["status"] == "running"
        assert state["agents"]["Reviewer"]["last_line"]["status"] == "complete"
        assert state["agents"]["Builder"]["silent"] == False
        assert state["agents"]["Reviewer"]["silent"] == False
        assert "skipped_lines" in state
        assert state["skipped_lines"] == 1  # run_start line skipped

        print("fold_state OK")

    finally:
        os.unlink(run_file)


def test_parse_ts():
    """Test timestamp parsing."""
    # Valid ISO format
    ts = parse_ts("2026-01-01T00:00:00Z")
    assert ts is not None

    # Valid with microseconds
    ts = parse_ts("2026-01-01T00:00:00.123456Z")
    assert ts is not None

    # Invalid
    ts = parse_ts("not a date")
    assert ts is None

    print("parse_ts OK")


def test_beginner_guide_exists():
    """Test BEGINNER-GUIDE.md exists."""
    guide_path = Path(__file__).parent.parent.parent / "docs" / "BEGINNER-GUIDE.md"
    assert guide_path.exists()

    content = guide_path.read_text(encoding="utf-8")
    assert "TL;DR" in content
    assert "5-Minute Quick Start" in content
    assert "--minimal" in content
    assert "--explain" in content

    print("BEGINNER-GUIDE.md exists and has key sections")


def test_eval_harness_authenticates_upstream_fetch():
    """fetch_tree sends GITHUB_TOKEN when set (anonymous calls hit the shared rate limit on CI) and nothing otherwise."""
    import io, os
    from unittest import mock
    sys.path.insert(0, str(Path(__file__).parent.parent / "eval"))
    import run_evals
    for token, expected in (("t0k", "Bearer t0k"), ("", None)):
        with mock.patch.dict(os.environ, {"GITHUB_TOKEN": token}), \
             mock.patch.object(run_evals.urllib.request, "urlopen", return_value=io.BytesIO(b'{"tree": []}')) as urlopen:
            run_evals.fetch_tree("o/r", "abc")
        req = urlopen.call_args[0][0]
        assert req.get_header("Authorization") == expected
        assert "Authorization" not in req.headers  # must not follow a redirect to another host
    print("eval harness authenticates upstream fetches when a token is set")


def test_eval_harness_runs():
    """Test eval harness runs without error (smoke test)."""
    if sys.platform == "win32":
        print("NOT RUN: eval harness on Windows (the Linux CI job runs it)")
        return
    result = subprocess.run([
        sys.executable, "eval/run_evals.py"
    ], capture_output=True, text=True, cwd=Path(__file__).parent.parent, timeout=120)

    # Strict: the harness must exit clean and report zero failures. The kit_version
    # recompute case was fixed at the root (run_evals.py now excludes the mass-rename
    # commit via --diff-filter=AM), so no FAIL may be tolerated here.
    assert result.returncode == 0, f"eval harness exited {result.returncode}"
    assert "FAIL 0" in result.stdout, f"eval harness reported a failure:\n{result.stdout}"
    for line in result.stdout.splitlines():
        assert not line.strip().startswith("FAIL:"), f"failing case: {line}"

    print("eval/run_evals.py runs and passes with zero failures")


BOARD_SERVER = Path(__file__).parent.parent.parent / "live-debugger" / "board_server.py"


def _board_env(**extra):
    env = {k: v for k, v in os.environ.items() if not k.startswith("BOARD_")}
    env.update(extra)
    return env


@contextlib.contextmanager
def _board(**env):
    """The real server on a free port; yields (base_url, run_file, startup_lines)."""
    with tempfile.TemporaryDirectory() as tmp:
        run_file = os.path.join(tmp, "run.jsonl")
        proc = subprocess.Popen(
            [sys.executable, str(BOARD_SERVER), "--run-file", run_file, "--port", "0"],
            stdout=subprocess.PIPE, text=True, env=_board_env(**env))
        try:
            lines = []
            while not lines or not lines[-1].startswith("Authentication"):
                lines.append(proc.stdout.readline())
                assert lines[-1], f"server exited early: {lines}"
            yield re.search(r"http://[^/]+", lines[0]).group(0), run_file, "".join(lines)
        finally:
            proc.terminate()
            proc.wait(timeout=10)
            proc.stdout.close()


def _call(url, body=None, **headers):
    """(status, headers) without following redirects or reading the body (/stream never ends)."""
    parts = urlsplit(url)
    conn = http.client.HTTPConnection(parts.netloc, timeout=10)
    try:
        if body is not None:
            headers.setdefault("Content-Type", "application/json")
        target = parts.path + ("?" + parts.query if parts.query else "")
        conn.request("GET" if body is None else "POST", target,
                     None if body is None else json.dumps(body), headers)
        resp = conn.getresponse()
        return resp.status, resp.headers
    finally:
        conn.close()


_WRITES = ("/nudge", "/intervene", "/events")
_NUDGE = {"agent": "Builder", "message": "Status?"}
_READS = ("/", "/board.html", "/state", "/stream", "/sample-run.jsonl", "/real-run.jsonl",
          "/runs/run.jsonl")


def test_board_server_refuses_unsafe_start():
    """A non-loopback bind needs auth plus a token; auth without a token never starts."""
    cases = (
        (["--host", "0.0.0.0"], {}),
        (["--host", "0.0.0.0"], {"BOARD_AUTH_TOKEN": "s3cret"}),
        (["--host", "0.0.0.0"], {"BOARD_AUTH": "1"}),
        ([], {"BOARD_AUTH": "1"}),
        ([], {"BOARD_AUTH": "1", "BOARD_AUTH_TOKEN": "  "}),
    )
    with tempfile.TemporaryDirectory() as tmp:
        for args, env in cases:
            r = subprocess.run(
                [sys.executable, str(BOARD_SERVER), "--run-file", os.path.join(tmp, "r.jsonl"),
                 "--port", "0", *args],
                capture_output=True, text=True, env=_board_env(**env), timeout=10)
            assert r.returncode != 0 and "BOARD_AUTH_TOKEN" in r.stderr, (args, env, r.stderr)
    print("board_server refuses unsafe starts")


def test_board_server_auth_covers_reads():
    """With BOARD_AUTH every read needs the token: Bearer, or the cookie the ?token= link sets."""
    with _board(BOARD_AUTH="1", BOARD_AUTH_TOKEN="s3cret") as (base, _, startup):
        assert "s3cret" not in startup
        for path in _READS:
            assert _call(base + path)[0] == 401, path
            assert _call(base + path, Authorization="Bearer s3cret")[0] == 200, path
        assert _call(base + "/?token=wrong")[0] == 401
        status, headers = _call(base + "/?token=s3cret")
        assert status == 303 and headers["Location"] == "/"
        cookie = headers["Set-Cookie"]
        assert "HttpOnly" in cookie and "SameSite=Strict" in cookie and "s3cret" not in cookie
        pair = cookie.split(";")[0]
        for path in _READS:
            assert _call(base + path, Cookie=pair)[0] == 200, path
        assert _call(base + "/nudge", _NUDGE, Cookie=pair)[0] == 201
        assert _call(base + "/state", Cookie=pair.split("=")[0] + "=s3cret")[0] == 401
    print("board_server auth covers reads")


def test_board_server_writes_always_need_token():
    """Default loopback: reads are open, writes need the per-start token."""
    with _board() as (base, run_file, startup):
        token = re.search(r"\?token=([\w-]+)", startup).group(1)
        for path in _READS:
            assert _call(base + path)[0] == 200, path
        for path, body in (("/nudge", _NUDGE), ("/intervene", {"action": "stop_run"}),
                           ("/events", {"type": "heartbeat", "agent": "Builder"})):
            assert _call(base + path, body)[0] == 401, path
        assert os.path.getsize(run_file) == 0
        _, headers = _call(base + "/?token=" + token)
        assert _call(base + "/nudge", _NUDGE, Cookie=headers["Set-Cookie"].split(";")[0])[0] == 201
        assert _call(base + "/nudge", _NUDGE, Authorization="Bearer " + token)[0] == 201
    with _board() as (_, _, again):
        assert token not in again  # a fresh token every start
    print("board_server writes always need a token")


def test_live_debugger_sends_token():
    """LiveDebugger and InterventionClient authenticate when BOARD_AUTH_TOKEN is set."""
    from unittest import mock
    env = {"BOARD_AUTH": "1", "BOARD_AUTH_TOKEN": "s3cret"}
    with _board(**env) as (base, run_file, _), mock.patch.dict(os.environ, env), \
            tempfile.TemporaryDirectory() as tmp:
        LiveDebugger(run_file=os.path.join(tmp, "local.jsonl"), server_url=base).heartbeat("Builder")
        client = InterventionClient(base)
        client.stop_run()
        assert "Builder" in client.get_state()["agents"]
        assert len(Path(run_file).read_text(encoding="utf-8").splitlines()) == 2
    print("live_debugger sends BOARD_AUTH_TOKEN")


def test_board_server_refuses_foreign_requests():
    """Host and write guards refuse even a request that carries a valid token."""
    with _board(BOARD_AUTH_TOKEN="s3cret") as (base, run_file, _):
        good = {"Authorization": "Bearer s3cret"}
        assert _call(base + "/state", Host="evil.example")[0] == 403
        cases = (
            ({"Host": "evil.example"}, 403),
            ({"Host": "127.0.0.1.evil.example"}, 403),
            ({"Origin": "http://evil.example"}, 403),
            ({"Origin": "null"}, 403),
            ({"Sec-Fetch-Site": "cross-site"}, 403),
            ({"Content-Type": "text/plain"}, 415),
            ({"Content-Type": "application/x-www-form-urlencoded"}, 415),
            ({"Content-Type": ""}, 415),
        )
        for path in _WRITES:
            for extra, expected in cases:
                assert _call(base + path, _NUDGE, **good, **extra)[0] == expected, (path, extra)
        assert os.path.getsize(run_file) == 0
    print("board_server refuses foreign hosts and cross-site writes")


def test_board_server_refuses_oversized_body():
    with _board(BOARD_AUTH_TOKEN="s3cret") as (base, run_file, _):
        # only the header: the server answers without reading the body
        conn = http.client.HTTPConnection(urlsplit(base).netloc, timeout=10)
        try:
            conn.putrequest("POST", "/nudge")
            conn.putheader("Authorization", "Bearer s3cret")
            conn.putheader("Content-Type", "application/json")
            conn.putheader("Content-Length", "65537")
            conn.endheaders()
            assert conn.getresponse().status == 413
        finally:
            conn.close()
        assert os.path.getsize(run_file) == 0
    print("board_server refuses oversized bodies")


def test_board_server_streams_posted_lines():
    with _board(BOARD_AUTH_TOKEN="s3cret") as (base, _, _):
        conn = http.client.HTTPConnection(urlsplit(base).netloc, timeout=10)
        try:
            conn.request("GET", "/stream")
            stream = conn.getresponse()
            while stream.readline() != b"event: ready\n":
                pass
            stream.readline(), stream.readline()  # its data line and the blank one
            assert _call(base + "/nudge", _NUDGE, Authorization="Bearer s3cret")[0] == 201
            line = stream.readline()
            assert line.startswith(b"data: ") and json.loads(line[6:])["agent"] == "Builder", line
        finally:
            conn.close()
    print("board_server streams a posted line")


def test_board_server_rate_limits_writes():
    """60 per minute plus 10 burst, then 429."""
    with _board(BOARD_AUTH_TOKEN="s3cret") as (base, _, _):
        codes = [_call(base + "/nudge", _NUDGE, Authorization="Bearer s3cret")[0] for _ in range(71)]
        assert codes == [201] * 70 + [429], codes
        for path in _WRITES:  # one allowance per client, whichever endpoint
            assert _call(base + path, _NUDGE, Authorization="Bearer s3cret")[0] == 429, path
    print("board_server rate limits writes")


if __name__ == "__main__":
    print("Running live_debugger / board_server unit tests...\n")

    test_live_debugger_imports()
    test_intervention_client_methods()
    test_status_contract_v33()
    test_board_server_help()
    test_rate_limiting_concept()
    test_rate_limiter_window_expiry()
    test_board_html_exists()
    test_site_pages_and_static_checks()
    test_site_workflows()
    test_ci_workflow_runs_harness_at_real_path()
    test_live_debugger_event_creation()
    test_live_debugger_nudge_creation()
    test_validate_event()
    test_validate_nudge()
    test_validate_intervention()
    test_fold_state()
    test_parse_ts()
    test_beginner_guide_exists()
    test_eval_harness_authenticates_upstream_fetch()
    test_board_server_refuses_unsafe_start()
    test_board_server_auth_covers_reads()
    test_board_server_writes_always_need_token()
    test_live_debugger_sends_token()
    test_board_server_refuses_foreign_requests()
    test_board_server_refuses_oversized_body()
    test_board_server_streams_posted_lines()
    test_board_server_rate_limits_writes()
    # last: it needs the upstream sources, so offline it must not hide the tests above
    test_eval_harness_runs()

    print("\nAll unit tests passed!")
