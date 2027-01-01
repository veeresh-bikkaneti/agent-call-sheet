#!/usr/bin/env python3
"""Regression checks for the home page. Run: python3 features/site/tools/test_home.py"""
import hashlib
import json
import re
import subprocess
import sys
import tempfile
import unittest
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SITE = ROOT / "features/site"
sys.path.insert(0, str(Path(__file__).parent))
import build_home  # noqa: E402


class Text(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.nodes, self.pres, self._pre = [], [], None

    def handle_starttag(self, tag, attrs):
        if tag == "pre":
            self._pre = []

    def handle_endtag(self, tag):
        if tag == "pre":
            self.pres.append("".join(self._pre))
            self._pre = None

    def handle_data(self, data):
        if self._pre is not None:
            self._pre.append(data)
        if data.strip():
            self.nodes.append(data.strip())


def leaves(value):
    if isinstance(value, dict):
        for v in value.values():
            yield from leaves(v)
    elif isinstance(value, list):
        for v in value:
            yield from leaves(v)
    else:
        yield str(value)


def unexplained(nodes, data):
    """Page text that is not made of home.json strings, separators or phase numbers."""
    known = {x.strip() for x in leaves(data)}
    known.add(data["lede"][0].upper() + data["lede"][1:])
    known |= {a[0] for a in data["agents"]} | {"%02d" % i for i in range(1, len(data["phases"]) + 1)}
    long = sorted((k for k in known if len(k) >= 3), key=len, reverse=True)
    bad = []
    for node in nodes:
        rest = node
        if rest in known:
            continue
        for k in long:
            rest = rest.replace(k, "")
        if re.sub(r"artifact:|waiting_on:|blocked_by:|[\s·$]", "", rest):
            bad.append(node)
    return bad


class HomePage(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads((SITE / "content/home.json").read_text(encoding="utf-8"))
        cls.html = (SITE / "index.html").read_text(encoding="utf-8")
        cls.page = Text()
        cls.page.feed(cls.html)

    def test_json_and_page_match_repo(self):
        for rel, text in build_home.outputs().items():
            self.assertEqual((ROOT / rel).read_text(encoding="utf-8"), text, rel)

    def test_every_text_comes_from_json(self):
        self.assertEqual(unexplained(self.page.nodes, self.data), [])

    def test_an_invented_claim_is_caught(self):
        self.assertTrue(unexplained(["Trusted by 500 teams"], self.data))
        self.assertTrue(unexplained(["152 files copied"], self.data))

    def test_chat_is_verbatim_sample_run(self):
        raw = (ROOT / build_home.SAMPLE).read_text(encoding="utf-8")
        says = [json.loads(x).get("say") for x in raw.splitlines() if x.strip()]
        self.assertEqual([m["say"] for m in self.data["chat"]], [s for s in says if s])

    def test_plugin_text_is_verbatim_capture(self):
        capture = (ROOT / build_home.CAPTURE).read_text(encoding="utf-8")
        for key in ("talk", "list", "nudge"):
            self.assertIn(self.data["plugin"][key], capture)
            self.assertIn(self.data["plugin"][key], self.page.pres)

    def test_plugin_limit_row_matches_the_agent_count(self):
        end = build_home.capture_blocks()["crew-end"]
        self.assertEqual(len(re.findall(r"^\S+ \w+ · ", end, re.M)), 2)
        self.assertIn("two subagents", self.data["claims"]["l_plugin"]["text"])

    def test_install_blocks_equal_saved_logs(self):
        for tab in self.data["tabs"]:
            log = (ROOT / build_home.OUTPUTS / (tab["key"] + ".log")).read_text(encoding="utf-8")
            self.assertEqual(tab["output"], "\n".join(log.strip().splitlines()[-5:]))
            self.assertIn(tab["output"], self.page.pres)

    def test_saved_logs_still_match_a_fresh_install(self):
        for key, _, args in build_home.TABS:
            with tempfile.TemporaryDirectory() as tmp:
                dest = str(Path(tmp) / key)
                run = subprocess.run([sys.executable, str(ROOT / build_home.BOOT), *args, "--dest", dest],
                                     capture_output=True, text=True, check=True)
                log = (ROOT / build_home.OUTPUTS / (key + ".log")).read_text(encoding="utf-8")
                now = (run.stdout + run.stderr).replace(dest, "<dest>")
                self.assertEqual(now.strip().splitlines()[-5:], log.strip().splitlines()[-5:], key)

    def test_fonts_match_their_recorded_hashes(self):
        fonts = SITE / "assets/fonts"
        record = (fonts / "SOURCES.md").read_text(encoding="utf-8")
        for f in sorted(fonts.glob("*.woff2")) + sorted(fonts.glob("*-OFL.txt")):
            self.assertIn(hashlib.sha256(f.read_bytes()).hexdigest(), record, f.name)

    def test_confidence_counts_distinct_files(self):
        for c in self.data["claims"].values():
            n = len(set(c["sources"]))
            self.assertEqual((c["vote"], c["confidence"]), ("%d/%d" % (n, n), "High" if n >= 3 else "Moderate"), c["id"])

    def test_motion_rules(self):
        css = (SITE / "assets/home.css").read_text(encoding="utf-8")
        self.assertNotRegex(css, r"transition:\s*all|scale\(0\)")
        self.assertIn("prefers-reduced-motion", css)
        self.assertNotRegex(css, r"\d+m?s ease[ ;,]")
        self.assertNotRegex(self.html, r"/unslop|/council|coming soon|(?i:walkthrough)")


if __name__ == "__main__":
    unittest.main()
