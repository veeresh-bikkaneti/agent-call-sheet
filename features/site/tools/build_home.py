#!/usr/bin/env python3
"""Build features/site/index.html from the repo (standard library only).

  python3 features/site/tools/build_home.py            write content/home.json, content/home-facts.md, index.html
  python3 features/site/tools/build_home.py --check    fail if any of those differ from the repo files and the saved command logs
                                                      (test_home.py re-runs the install commands)
  python3 features/site/tools/build_home.py --capture  re-run the install commands and save their output first

Layers: data (collect) -> components (one function per section) -> shell (page).
Every string on the page lives in home.json, so nothing is typed into the HTML by hand.
"""
import argparse
import csv
import html
import json
import platform
import re
import subprocess
import sys
import tempfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
BOOT = "features/paperclip-bridge/bootstrap.py"
REPO = "https://github.com/veeresh-bikkaneti/agent-call-sheet"
SKILL = "features/front-door/crew-orchestrator/SKILL.md"
SAMPLE = "features/live-debugger/sample-run.jsonl"
CAPTURE = "features/site/content/home-crew-capture.txt"
OUTPUTS = "features/site/content/home-outputs"
MANIFEST = "features/docs/manifest.csv"
TABS = [("list", "Preview", ["--list"]), ("default", "Install", []),
        ("minimal", "Minimal", ["--minimal"]), ("template", "A named crew", ["--template", "review-crew"])]


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


def must(pattern, rel):
    """Return the first match of pattern in a repo file, or stop the build: no source, no claim."""
    m = re.search(pattern, read(rel), re.M)
    if not m:
        raise SystemExit("no source for claim: %r not found in %s" % (pattern, rel))
    return m.group(1) if m.groups() else m.group(0)


# ---------------------------------------------------------------- data layer

def capture():
    """Run the four install commands into a throwaway folder and save what they printed."""
    out = ROOT / OUTPUTS
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for key, _, args in TABS:
            p = subprocess.run([sys.executable, str(ROOT / BOOT), *args, "--dest", str(Path(tmp) / key)],
                               cwd=ROOT, capture_output=True, text=True, check=True)
            text = (p.stdout + p.stderr).replace(str(Path(tmp) / key), "<dest>")
            (out / (key + ".log")).write_text(text, encoding="utf-8")
    commit = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True,
                            text=True, check=True).stdout.strip()
    run = {"os": platform.system(), "python": platform.python_version(), "commit": commit,
           "date": datetime.now(timezone.utc).strftime("%Y-%m-%d") + " UTC"}
    (out / "run.json").write_text(json.dumps(run, indent=1) + "\n", encoding="utf-8")


def tabs():
    logs = {k: read("%s/%s.log" % (OUTPUTS, k)).strip().splitlines() for k, _, _ in TABS}
    n = sum(1 for line in logs["list"] if line.strip().startswith("include:"))
    files = {k: re.search(r"Setup complete: (\d+) files copied.*?(\d+) conflicts", "\n".join(logs[k]))
             for k in ("default", "minimal", "template")}
    results = {
        "list": "Prints the plan and writes nothing: each of the %d entries it would copy." % n,
        "default": "Copies the front door plus the Rigor core set. %s files copied, %s conflicts." % files["default"].groups(),
        "minimal": "The lightest footprint: %s files copied (the crew-orchestrator skill and the starter prompt)." % files["minimal"].group(1),
        "template": "Casts the review-crew template instead of the default set. %s files copied." % files["template"].group(1),
    }
    return [{"key": k, "label": label, "cmd": " ".join(["python3", BOOT, *args]), "result": results[k],
             "output": "\n".join(logs[k][-5:])} for k, label, args in TABS]


def sample_run():
    rows = [json.loads(x) for x in read(SAMPLE).splitlines() if x.strip()]
    return [r for r in rows if "say" in r and "agent" in r]


def capture_blocks():
    return {m[0]: m[1] for m in re.findall(r"^=== \[([\w-]+)\].*?\n---\n(.*?)\n---$", read(CAPTURE), re.M | re.S)}


def manifest_counts():
    with open(ROOT / MANIFEST, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    column = next(c for c in rows[0] if c.lower().startswith("distribution"))
    return {"total": len(rows), "distribution": dict(Counter(r[column] for r in rows))}


def claim(claim_id, text, sources):
    """A prose claim with the (file, pattern) pairs that back it. Every pattern must be found.

    The vote counts distinct files, so two quotes from one file are one source.
    """
    quotes = [" ".join(must(pattern, rel).split()) for rel, pattern in sources]
    files = list(dict.fromkeys(rel for rel, _ in sources))
    n = len(files)
    return {"id": claim_id, "text": text, "confidence": "High" if n >= 3 else "Moderate",
            "vote": "%d/%d" % (n, n), "sources": files, "quotes": quotes}


def claims():
    done = claim("done", "The orchestrator treats a delegated task as handed off until it has checked what actually landed, and reports only numbers it read first-hand.",
                 [(SKILL, r'"handed off" until you have checked what actually landed. Report only first-hand checked numbers')])
    gate = claim("gate", "A separate seat re-reads or re-runs the decisive evidence and answers READY or NEEDS WORK, with blockers in order. The coordinator never overrules it.",
                 [(SKILL, r"never overrules the gate"), (SKILL, r"READY or NEEDS WORK — then the blockers in order")])
    see = claim("see", "A live board folds a run file into one card per agent: status, phase, task, and what each one said.",
                [("features/live-debugger/board.html", r'setField\("lastLine", fieldOr\(entry, "say"\)\)'),
                 ("features/live-debugger/board.html", r'el\("span", "status-chip"\)'),
                 ("features/live-debugger/board_server.py", r"folds the file for GET /state"),
                 (SKILL, r"\| `phase` \|")])
    gatebox = claim("gatebox", "The gate did not coordinate or build the work it judges. It starts at NEEDS WORK. Evidence moves it to READY, not confidence or effort.",
                    [(SKILL, r"did not coordinate or build the work it judges"), (SKILL, r"evidence is what moves it to READY, not confidence, effort")])
    stop = claim("stop", "Phases from the Crew Orchestrator skill. After three failed attempts on one task it stops and escalates.",
                 [(SKILL, r"after three failed attempts on the same task, stop and escalate")])
    boot = claim("boot", "The bootstrap fetches nothing and executes nothing. Pick how much of the kit to copy in.",
                 [("README.md", r"fetches nothing and executes nothing"), (BOOT, r"[Ff]etches nothing")])
    lic = claim("license", "The Apache License 2.0 covers only the repo's original material. Third-party entries keep their own licenses, recorded in the manifest.",
                [("NOTICE", r"applies ONLY to our original material"), ("NOTICE", r"remain under\ntheir own licenses"),
                 ("README.md", r"Apache")])
    limits = [
        claim("l_install", "The install commands above and the live board server (page, state and event stream), on Linux.",
              [(OUTPUTS + "/default.log", r"Setup complete: \d+ files copied"), (OUTPUTS + "/board.log", r"GET /stream -> 200"),
               (OUTPUTS + "/run.json", r'"os": "Linux"')]),
        claim("l_plugin", "The Claude Code plugin: /crew, /nudge, sending a nudge and /crew-talk, with two subagents, on Linux.",
              [(CAPTURE, r"Linux terminal"), (CAPTURE, r"you → .*, nudge"),
               (CAPTURE, r"🦊 Fox · completed"), (CAPTURE, r"🐙 Octopus · completed")]),
        claim("l_guide", "Not re-run for this page: the Claude web upload and the prompt-only path.",
              [("features/front-door/install/claude-web.md", r"Claude web cannot be installed into directly from a script"),
               ("features/front-door/install/prompt-only.md", r"Prompt-only still means paste-in text")]),
        claim("l_untested", "Windows and macOS were not run for this page. The plugin's Nudge and Talk buttons were not clicked in this run.",
              [(OUTPUTS + "/run.json", r'"os": "Linux"'), (CAPTURE, r"Linux terminal")]),
        claim("l_grok", "Marked in the repo itself: Grok web click path and plan gating are unverified; Grok Build is attributed, not tested.",
              [("README.md", r"click-path and plan gating are \*\*unverified\*\*"), ("README.md", r"compatibility is \*\*attributed, not tested\*\*"),
               ("features/site/faq/index.html", r"the click path and plan gating are <strong>unverified</strong>")]),
    ]
    return {c["id"]: c for c in (done, gate, see, gatebox, stop, boot, lic, *limits)}


def collect():
    crew = json.loads(read("features/front-door/templates/review-crew.json"))
    chat = sample_run()
    blocks = capture_blocks()
    run = json.loads(read(OUTPUTS + "/run.json"))
    cap_date = must(r"^Date: (.*?)\. Claude Code", CAPTURE)
    cc = must(r"Claude Code ([\d.]+)", CAPTURE)
    plugin = must(r"Plugin: call-sheet-live ([\d.]+)", CAPTURE)
    return {
        "tagline": must(r"^\*\*(Every agent on the call\..*?)\*\*$", "README.md"),
        "lede": must(r"(a coordinator, specialist seats, and an independent reality checker who gates the work — organised so you can copy in the parts you want, on the platform you already use\.)", "README.md"),
        "phases": re.findall(r"^\d\. \*\*(.*?)\.\*\*", read(SKILL).split("## 4. Pipeline phases")[1].split("## 5.")[0], re.M),
        "crew": {"name": crew["name"], "description": crew["description"], "when": crew["when_to_use"], "seats": crew["members"]},
        "chat": [{k: r[k] for k in ("agent", "phase", "status", "say", "task", "artifact", "waiting_on", "blocked_by") if k in r} for r in chat],
        "agents": list(dict.fromkeys(r["agent"] for r in chat)),
        "plugin": {"version": plugin, "claude_code": cc, "date": cap_date, "talk": blocks["talk"],
                   "list": blocks["crew"], "nudge": blocks["nudge-preview"]},
        "tabs": tabs(),
        "claims": claims(),
        "counts": manifest_counts(),
        "run": run,
        "repo": REPO,
    }


def ui(d):
    """Headings, labels and framing copy. Kept in home.json so the page has no hand-typed text."""
    r, p = d["run"], d["plugin"]
    run_tag = "%s · Python %s · commit %s · %s" % (r["os"], r["python"], r["commit"], r["date"])
    return {
        "title": "Agent Call Sheet: a crew for your AI agents, with an independent check",
        "meta": d["lede"],
        "skip": "Skip to the main content", "brand": "Agent Call Sheet",
        "nav": [["#main", "Home"], ["#help", "How it helps"], ["#crew", "A crew"], ["#talk", "The crew talks"],
                ["#install", "Install"], ["#board", "Live board"], ["#limits", "Limits"]],
        "eyebrow": "FOR AI AGENTS · OPEN SOURCE · APACHE-2.0 FOR ORIGINAL MATERIAL",
        "cta_install": "Install the crew", "cta_crew": "See how a crew runs",
        "help_h": "If you hand work to AI agents, this is how you know it is actually done.",
        "helps": [["DONE MEANS VERIFIED", "Handed off is not finished", "done"],
                  ["INDEPENDENT GATE", "Someone else checks the work", "gate"],
                  ["SEE THE RUN", "Watch the crew work", "see"]],
        "crew_h": "Read the call sheet: who is called, for what.",
        "call_sheet": "CALL SHEET", "template": "template: " + d["crew"]["name"],
        "talk_h": "Watch the crew talk to each other.",
        "talk_p": "Agents hand work off, claim tasks, back off and get reviewed. The first panel shows the messages from the sample run bundled in the repo, word for word. That run is fictional. The second shows real text from the Claude Code plugin, captured while building this page.",
        "sample_label": "SAMPLE RUN · FICTIONAL", "replay": "Replay", "pause": "Pause", "resume": "Resume",
        "cc_label": "CREW TALKS IN CLAUDE CODE",
        "cc_note": "Plugin call-sheet-live %s · Claude Code %s, Linux · %s. Animal names are the plugin's names for subagents. The local folder path is replaced." % (p["version"], p["claude_code"], p["date"]),
        "cc_blocks": [["/crew-talk", "talk"], ["/crew", "list"], ["/nudge octopus also say hello", "nudge"]],
        "cc_link": ["./crew/", "Set up the plugin"],
        "install_h": "One command, standard library only.", "copy": "Copy", "copied": "Copied",
        "output_of": "Last lines of the real output", "run_tag": run_tag,
        "board_h": "See who is doing what, and who has gone quiet.",
        "board_p": "The live board folds a run file into one card per agent. Below, the sample run bundled with the repo. Step through it line by line.",
        "start": "Start the run", "next": "Next line", "end": "End of run", "reset": "Reset",
        "line": "line", "of": "of", "not_reported": "not reported",
        "board_note": "Every card is taken word for word from %s. In the build run the board server served its page, state and event stream." % SAMPLE,
        "limits_h": "What is verified, and what is not.",
        "limits_p": "The repo keeps verified, attributed and unverified claims apart. So does this page.",
        "limits": [["ran", "RAN HERE", "l_install"], ["ran", "RAN HERE", "l_plugin"], ["guide", "PER GUIDE", "l_guide"],
                   ["open", "NOT TESTED", "l_untested"], ["open", "UNVERIFIED", "l_grok"]],
        "footer_links": [["./install/", "Install guide"], ["./architecture/", "Architecture"], ["./packs/", "Packs"],
                         ["./faq/", "FAQ and limits"], ["./crew/", "Subagents plugin"], ["./game/", "Desert quest guide"],
                         [REPO, "GitHub"], [REPO + "/blob/main/LICENSE", "License"]],
    }


# ------------------------------------------------------------ component layer

def e(value):
    return html.escape(str(value), quote=True)


def hero(d, u):
    return f"""<div class="hero">
<div class="sun" aria-hidden="true"></div>
<svg class="dunes" aria-hidden="true" viewBox="0 0 1440 220" preserveAspectRatio="none"><path d="M0 120 C200 60 380 150 620 110 S1040 40 1240 100 S1400 90 1440 80 L1440 220 L0 220Z" fill="#c7763a"/><path d="M0 150 C240 110 420 190 700 150 S1120 100 1440 150 L1440 220 L0 220Z" fill="#8a4524"/><path d="M0 192 C300 150 520 215 820 182 S1200 152 1440 186 L1440 220 L0 220Z" fill="#f4e6c8"/></svg>
<div class="wrap hero-copy">
<p class="eyebrow mono a1">{e(u['eyebrow'])}</p>
<h1 class="disp a1">{e(d['tagline'])}</h1>
<p class="lede a2">{e(d['lede'][0].upper() + d['lede'][1:])}</p>
<p class="actions a3"><a class="pill gold" href="#install">{e(u['cta_install'])}</a><a class="pill ghost" href="#crew">{e(u['cta_crew'])}</a></p>
</div>
</div>"""


def helps(d, u):
    cards = "".join(
        f'<li class="card c{i}"><p class="kicker mono">{e(k)}</p><h3 class="disp">{e(h)}</h3><p>{e(d["claims"][c]["text"])}</p></li>'
        for i, (k, h, c) in enumerate(u["helps"]))
    return f'<section id="help" class="wrap sec"><h2 class="disp big">{e(u["help_h"])}</h2><ul class="cards">{cards}</ul></section>'


def call_sheet(d, u):
    c = d["claims"]
    phases = "".join(f'<li><span class="mono n">{i:02d}</span><span>{e(p)}</span></li>' for i, p in enumerate(d["phases"], 1))
    seats = "".join(f'<li><span class="mono role">{e(s["role"])}</span><span class="mono">{e(s["entry"])}</span></li>' for s in d["crew"]["seats"])
    return f"""<section id="crew" class="wrap sec two">
<div><h2 class="disp">{e(u['crew_h'])}</h2><p class="soft">{e(d['crew']['description'])}</p><p class="faint">{e(d['crew']['when'])}</p>
<ol class="phases">{phases}</ol><p class="faint">{e(c['stop']['text'])}</p></div>
<div class="sheet"><p class="sheet-head mono"><span>{e(u['call_sheet'])}</span><span>{e(u['template'])}</span></p>
<ul class="seats">{seats}</ul><p class="gatebox">{e(c['gatebox']['text'])}</p></div>
</section>"""


def talk(d, u):
    bubbles = "".join(
        f'<li class="bubble s-{e(m["status"])}"><span class="ini" aria-hidden="true">{e(m["agent"][0])}</span><div><p class="who"><b>{e(m["agent"])}</b> <span class="mono">{e(m["phase"])} · {e(m["status"])}</span></p><p>{e(m["say"])}</p></div></li>'
        for m in d["chat"])
    screens = "".join(
        f'<p class="typed mono"><span>$</span> {e(cmd)}</p><pre class="mono screen" tabindex="0">{e(d["plugin"][key])}</pre>'
        for cmd, key in u["cc_blocks"])
    href, label = u["cc_link"]
    return f"""<section id="talk" class="wrap sec"><h2 class="disp">{e(u['talk_h'])}</h2><p class="soft narrow">{e(u['talk_p'])}</p>
<div class="two talk">
<div class="dark"><div class="bar"><h3 class="mono">{e(u['sample_label'])}</h3><button type="button" class="pill ghost small js-only" id="replay" data-pause="{e(u['pause'])}" data-resume="{e(u['resume'])}">{e(u['replay'])}</button></div><ol class="chat" id="chat">{bubbles}</ol></div>
<div class="dark"><div class="bar"><h3 class="mono">{e(u['cc_label'])}</h3></div>{screens}<p class="mono note">{e(u['cc_note'])} <a href="{e(href)}">{e(label)}</a></p></div>
</div></section>"""


def install(d, u):
    picks = "".join(f'<button type="button" class="tab" aria-pressed="{"true" if i == 0 else "false"}" data-tab="{i}">{e(t["label"])}</button>' for i, t in enumerate(d["tabs"]))
    panels = "".join(
        f"""<div class="panel" data-panel="{i}"><h3 class="panel-h">{e(t['label'])}</h3><div class="cmdrow"><p class="mono cmd"><span>$</span> <code>{e(t['cmd'])}</code></p><button type="button" class="pill ghost small copy js-only" data-done="{e(u['copied'])}" aria-live="polite">{e(u['copy'])}</button></div>
<p class="result">{e(t['result'])}</p><p class="mono note">{e(u['output_of'])}</p><pre class="mono screen" tabindex="0">{e(t['output'])}</pre></div>"""
        for i, t in enumerate(d["tabs"]))
    return f"""<section id="install" class="wrap sec"><h2 class="disp">{e(u['install_h'])}</h2><p class="soft narrow">{e(d['claims']['boot']['text'])}</p>
<div class="dark installer"><div class="tabs js-only"><span class="ind" aria-hidden="true"></span>{picks}</div>{panels}<p class="mono note">{e(u['run_tag'])}</p></div></section>"""


def board(d, u):
    final = {m["agent"]: m for m in d["chat"]}
    cards = []
    for name in d["agents"]:
        m = final[name]
        extra = "  ·  ".join("%s: %s" % (k, m[k]) for k in ("artifact", "waiting_on", "blocked_by") if k in m)
        cards.append(f'<li class="agent s-{e(m["status"])}" data-agent="{e(name)}"><p class="head"><b>{e(name)}</b><span class="mono badge">{e(m["status"])}</span></p><p class="mono phase">{e(m["phase"])}</p><p class="task">{e(m["task"])}</p><p class="say">{e(m["say"])}</p><p class="mono extra">{e(extra)}</p></li>')
    lines = "".join(
        "<li " + " ".join('data-%s="%s"' % (k.replace("_", "-"), e(v)) for k, v in m.items()) + "></li>" for m in d["chat"])
    labels = " ".join('data-%s="%s"' % (k.replace("_", "-"), e(u[k])) for k in ("start", "next", "end", "line", "of", "not_reported"))
    return f"""<section id="board" class="boardsec"><div class="wrap"><h2 class="disp">{e(u['board_h'])}</h2><p class="narrow muted">{e(u['board_p'])}</p>
<div class="controls js-only" id="controls" {labels}><button type="button" class="pill gold" id="step">{e(u['start'])}</button><button type="button" class="pill ghost" id="reset">{e(u['reset'])}</button><span class="mono note" id="lineNote" role="status"></span></div>
<ol id="lines" hidden>{lines}</ol><ul class="agents">{''.join(cards)}</ul><p class="narrow note">{e(u['board_note'])}</p></div></section>"""


def limits(d, u):
    rows = "".join(f'<li><span class="mono tag t-{k}">{e(tag)}</span><span>{e(d["claims"][c]["text"])}</span></li>' for k, tag, c in u["limits"])
    return f'<section id="limits" class="wrap sec"><h2 class="disp">{e(u["limits_h"])}</h2><p class="soft narrow">{e(u["limits_p"])}</p><ul class="limits">{rows}</ul></section>'


# ---------------------------------------------------------------- shell layer

def shell(d, u, body):
    current = ' aria-current="page"'
    nav = "".join(f'<li><a href="{h}"{current if i == 0 else ""}>{e(t)}</a></li>' for i, (h, t) in enumerate(u["nav"]))
    foot = "".join(f'<a href="{e(h)}">{e(t)}</a>' for h, t in u["footer_links"])
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'">
<meta name="description" content="{e(u['meta'])}">
<meta name="theme-color" content="#0b1f24">
<title>{e(u['title'])}</title>
<link rel="icon" href="./assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="./assets/home.css">
<script src="./assets/home.js" defer></script>
</head>
<body>
<a class="skip-link" href="#main">{e(u['skip'])}</a>
<header class="top"><nav class="wrap" aria-label="Main"><a class="brand disp" href="./"><span class="dot" aria-hidden="true"></span>{e(u['brand'])}</a><ul>{nav}</ul></nav></header>
<main id="main">
{body}
</main>
<footer class="wrap foot"><p>{e(d['claims']['license']['text'])}</p><p class="links">{foot}</p><p class="mono">{e(u['run_tag'])}</p></footer>
</body>
</html>
"""


def facts_markdown(d):
    rows = ["# Home page facts", "", "Generated by features/site/tools/build_home.py. Do not edit.", "",
            "Vote = distinct repo files that back the claim. High needs 3 or more.", "",
            "| claim | tag | source | matched text |", "|---|---|---|---|"]
    def row(text, n, sources, quotes=()):
        level = "High" if n >= 3 else "Moderate"
        links = " ".join("[%s](%s/blob/main/%s)" % (s, REPO, s) for s in sources)
        cells = [str(x).replace("|", "\\|") for x in (text, " / ".join(quotes))]
        rows.append("| %s | [Confidence: %s \\| Vote: %d/%d] | %s | %s |" % (cells[0], level, n, n, links, cells[1]))
    for c in d["claims"].values():
        row(c["text"], len(c["sources"]), c["sources"], c["quotes"])
    row(d["tagline"], 1, ["README.md"])
    row(d["lede"], 1, ["README.md"])
    row("Phases: " + ", ".join(d["phases"]), 1, [SKILL])
    row("review-crew seats: " + ", ".join(s["entry"] for s in d["crew"]["seats"]), 1, ["features/front-door/templates/review-crew.json"])
    row("Sample run: %d status lines, shown word for word" % len(d["chat"]), 1, [SAMPLE])
    row("Manifest rows: %d %s" % (d["counts"]["total"], d["counts"]["distribution"]), 1, [MANIFEST])
    for t in d["tabs"]:
        row(t["cmd"] + " : " + t["result"], 1, ["%s/%s.log" % (OUTPUTS, t["key"])])
    row("Plugin /crew, /nudge and /crew-talk text", 1, [CAPTURE])
    return "\n".join(rows) + "\n"


def outputs():
    d = collect()
    d["ui"] = ui(d)
    body = "\n".join(part(d, d["ui"]) for part in (hero, helps, call_sheet, talk, install, board, limits))
    return {"features/site/content/home.json": json.dumps(d, indent=1, ensure_ascii=False) + "\n",
            "features/site/content/home-facts.md": facts_markdown(d),
            "features/site/index.html": shell(d, d["ui"], body)}


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--capture", action="store_true")
    parser.add_argument("--root", type=Path, help="repo root to read and write (default: this file's repo)")
    args = parser.parse_args()
    global ROOT
    if args.root:
        ROOT = args.root.resolve()
    if args.capture:
        capture()
    stale = []
    for rel, text in outputs().items():
        path = ROOT / rel
        if args.check:
            if not path.exists() or path.read_text(encoding="utf-8") != text:
                stale.append(rel)
        else:
            path.write_text(text, encoding="utf-8")
    if stale:
        print("FAIL: stale, run build_home.py: " + ", ".join(stale))
        return 1
    print("PASS: home page %s" % ("matches the repo" if args.check else "written"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
