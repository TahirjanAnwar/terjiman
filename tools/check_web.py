"""Checks Terjiman Web (the web/ folder) before it goes online:  python tools/check_web.py

1. web/js/engine.js does what engine.py does: the same prompts, answer format and demo answers, and it reads
   half-written answers the same way (every beginning of a few answers, also after a fallback switch). Node runs
   the JavaScript (tools/web_dump.mjs); the desktop app's own functions give the expected results.
2. js/version.js, version.json and sw.js have the same version, and sw.js keeps exactly the app's files.
3. Every language has the same texts with the same {placeholders}, and every text the page asks for exists.
4. Every file that index.html and the manifest name exists, and the page has no inline script or style.

Needs node and the jiter package (pip install jiter; the desktop app's .venv has it). GitHub runs this before it
puts a new version online (.github/workflows/pages.yml).
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
sys.path.insert(0, str(ROOT))
import engine  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")      # Uyghur text in a Windows console
LANGS = ["en", "ug", "tr", "ar", "nl"]
NOT_CACHED = {"sw.js", "version.json", "fonts/UKIJ-LICENSE.txt"}    # files the service worker doesn't keep
problems: list[str] = []


def problem(text: str) -> None:
    problems.append(text)
    print("PROBLEM:", text)


def read(name: str) -> str:
    path = WEB / name
    if not path.exists():
        problem(f"web/{name} is missing")
        return ""
    return path.read_text(encoding="utf-8")


def canon(value) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True)


# ---------------------------------------------------------------- 1. the engine

def engine_cases() -> tuple[dict, dict]:
    pairs = [[m, t] for m in LANGS for t in LANGS] + [["xx", "en"]]
    user_messages = [["Hello", ""], ["  salam  \n", "  Did you get it?  "], ["a\nb", "   "], ["ياخشىمۇسىز", "Hi!"]]
    read_messages = ["  Hello there \n", "ياخشىمۇسىز!"]
    normalize = [
        engine.DEMO_ANSWER, None, [], "text", {}, {"mode": "same"}, {"mode": "nonsense", "versions": "x", "note": 5},
        {"mode": "word", "note": "  hi  ", "versions": [
            {"style": "alternative", "text": "  car "}, {"text": "auto", "meaning": " ok "}, "x",
            {"style": "google", "text": " ", "meaning": "m"}, {"style": 7, "text": "b", "meaning": 3},
            {"text": "c"}, {"text": "d"}]},
    ]
    answers = [
        json.dumps(engine.DEMO_ANSWER, ensure_ascii=False),
        json.dumps(engine.DEMO_ANSWER),                                     # with \u escapes
        json.dumps(engine.DEMO_ANSWER, ensure_ascii=False, indent=2),
        json.dumps({"mode": "correct", "note": "é ✓ 🙂", "versions": [
            {"style": "natural", "text": 'He said "hi"\nand left \\ \t/', "meaning": "x/y 🙂"}]}, ensure_ascii=False),
        json.dumps(engine.demo_answer("hello there, friend")),
    ]
    partial = []
    for answer in answers:
        partial += [[answer[:k]] for k in range(len(answer) + 1)]
    # A fallback switch: the first model stopped somewhere, then the other model wrote its own answer.
    first, second = answers[0], answers[3]
    for k in range(0, len(first) + 1, 7):
        partial.append([first[:k], second])
        partial.append([first[:k], second[: k // 2]])
    partial += [['{"mode": 5, "versions": [1, true, null, -2.5e3, {"text": "x"}'], ['{"a" x'], ['{"a": tru'],
                ['{"note": "a\\u00'], ['{"note": "a\\'], ['{"note": "a\\q"}'], ['{"versions": [{"text": "a"},'],
                ['{"mode": "word", "versions": [{"text": "a", "meaning": "b"}]} {']]
    final = ([[a] for a in answers] + [[answers[0][:50], answers[3]], ["not json"], ['{"versions": []}'],
             [answers[0], ""], ["", answers[2]]])
    demo = ([[engine.DEMO_SENTENCE, q] for q in ("best", "fast", "google")]
            + [[text, q] for text in ("hello there, friend", "Is it ok?", "  ok  ",
                                      "سالام دوستۇم، قانداق ئەھۋالىڭىز؟ بۈگۈن كەچتە ئۆيدە بولامسىز؟ ئەتە كېلىمەن.")
               for q in ("best", "google")])
    # Broken and unfinished JSON, read on its own (jiter and parsePartialJSON must answer the same).
    raw = ['{"mode": "tran{"mode": "correct"}', '{"a": "b" x', '{"a": "b"} {', '{"a": "b", "c": "d" "e": 1}', '{"a" x',
           '{"a": tru', '{"a": "b"}x', '{"a": [1, 2 3]}', '{"a": "b"', '[1, 2', '[1, 2 x', '{"note": "a\\u00',
           '{"note": "a\\', '{"note": "a\\q"}', '{"x": 1, "y": {"z": "w" junk', '{"a": "x\ny"}', '{"a": 1.}',
           '{"a": -}', '{"a": nul', '{"a": "b",', '{"a": "b", "c', '{"a": "b", "c":', '{"a": "b" "c": "d"}',
           '{"a": ["x" "y"]}', '{"a": ["x", "y', '{"a": [', '{"a": {', '{', '"abc', '{"a": 1.', '{"a": -', '{"a": 1e',
           '{"a": 1e5', '{"a": 0', '{"a": 01', '{"a": 1.5e+', '{x', '{,', '[,', '{"a": }', '{"a": "b", x', '[1, ]',
           '{"a": "b", }', '{"a": "\\ud83d"}', '{"a": "\\u12G4"}', '{"a": "\\ud83d\\ude00"}', '{"a": "\\ud83d',
           '{"a": "\\ud83d\\', '[1 2]', '[1, 2]]', 'x', '', '   ', '{"a": fals', '{"a": false', '{"a": truex',
           '{"a": nulll}', '[true false]', '{"a": [1, 2], "b"', '{"a": "b" ]', '{"a": ["b" }', '{"a": 1, "a": 2}',
           '{"__proto__": "x"}', '[{"a": "b"} {"c": 1}]', '{"a": -0', '{"a": -01', '{"a": 2.', '{"a": .5', '{"a": +1',
           '{"a": "\u0001"}', '{"a": tx}', '{"a": true', '{"a": 12', '{"a": "b" , "c": "d" ', ' \n{"a"\t:\r"b"}']
    cases = {"pairs": pairs, "user_messages": user_messages, "read_messages": read_messages,
             "normalize": normalize, "partial": partial, "final": final, "demo": demo, "raw": raw}
    expected = {
        "write_prompts": [engine.write_system_prompt(m, t) for m, t in pairs],
        "read_prompts": [engine.read_system_prompt(m, t) for m, t in pairs],
        "user_messages": [engine.write_user_message(text, received) for text, received in user_messages],
        "read_messages": [f"<message>\n{text.strip()}\n</message>" for text in read_messages],
        "schema": engine.WRITE_SCHEMA,
        "models": engine.MODELS,
        "fallback_beta": engine.FALLBACK_BETA,
        "language_names": engine.LANGUAGE_NAMES,
        "demo_sentence": engine.DEMO_SENTENCE,
        "demo_read": engine.DEMO_READ,
        "normalize": [engine.normalize(data) for data in normalize],
        "partial": [engine.parse_partial([[piece] for piece in parts]) for parts in partial],
        "final": [engine.parse_final([[piece] for piece in parts]) for parts in final],
        "demo": [engine.demo_answer(text, q) for text, q in demo],
        "raw": [jiter_raw(text) for text in raw],
    }
    return cases, expected


def jiter_raw(text: str):
    try:
        return whole_numbers(engine.jiter.from_json(text.encode("utf-8"), partial_mode="trailing-strings"))
    except ValueError:
        return "ERROR"


def whole_numbers(value):
    """1e5 is 100000.0 in Python but 100000 in JavaScript: the same number."""
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, list):
        return [whole_numbers(v) for v in value]
    if isinstance(value, dict):
        return {k: whole_numbers(v) for k, v in value.items()}
    return value


def check_engine() -> None:
    node = shutil.which("node")
    if not node:
        problem("node isn't installed, so engine.js can't be compared with engine.py")
        return
    cases, expected = engine_cases()
    with tempfile.TemporaryDirectory() as folder:
        cases_file, out_file = Path(folder, "cases.json"), Path(folder, "out.json")
        cases_file.write_text(json.dumps(cases, ensure_ascii=False), encoding="utf-8")
        done = subprocess.run([node, str(ROOT / "tools" / "web_dump.mjs"), str(WEB / "js" / "engine.js"),
                               str(cases_file), str(out_file)], capture_output=True, text=True, encoding="utf-8")
        if done.returncode != 0:
            problem("engine.js failed in node:\n" + (done.stderr or done.stdout)[-3000:])
            return
        actual = json.loads(out_file.read_text(encoding="utf-8"))
    count = 0
    for name, want in expected.items():
        got = actual.get(name)
        if isinstance(want, list) and isinstance(got, list) and len(want) == len(got):
            bad = [i for i, (w, g) in enumerate(zip(want, got)) if canon(w) != canon(g)]
            count += len(want)
            for i in bad[:5]:
                problem(f"engine.js {name}[{i}] differs from engine.py\n  case:   "
                        f"{canon(cases.get(name, cases.get('pairs'))[i]) if name in cases else i}\n"
                        f"  python: {canon(want[i])}\n  js:     {canon(got[i])}")
            if len(bad) > 5:
                problem(f"... and {len(bad) - 5} more differences in {name}")
        else:
            count += 1
            if canon(want) != canon(got):
                problem(f"engine.js {name} differs from engine.py\n  python: {canon(want)[:400]}\n  js:     "
                        f"{canon(got)[:400]}")
    print(f"engine.js compared with engine.py: {count} cases")


# ---------------------------------------------------------------- 2. versions and the offline copy

def check_files() -> None:
    versions = {
        "js/version.js": re.search(r"VERSION = '([^']+)'", read("js/version.js")),
        "sw.js": re.search(r"const VERSION = '([^']+)'", read("sw.js")),
    }
    versions = {name: m.group(1) if m else None for name, m in versions.items()}
    try:
        versions["version.json"] = json.loads(read("version.json") or "{}").get("version")
    except ValueError:
        versions["version.json"] = None
    if len(set(versions.values())) != 1 or None in versions.values():
        problem(f"the versions differ: {versions}")
    else:
        print("version", versions["sw.js"], "in js/version.js, version.json and sw.js")

    block = re.search(r"const FILES = \[(.*?)\];", read("sw.js"), re.S)
    listed = set(re.findall(r"'([^']+)'", block.group(1))) - {"./"} if block else set()
    on_disk = {p.relative_to(WEB).as_posix() for p in WEB.rglob("*") if p.is_file()}
    for name in sorted(on_disk - NOT_CACHED - listed):
        problem(f"sw.js doesn't keep web/{name} (add it to FILES)")
    for name in sorted(listed - on_disk):
        problem(f"sw.js keeps web/{name}, which doesn't exist")


# ---------------------------------------------------------------- 3. texts

def check_texts() -> None:
    locales = {}
    for code in LANGS:
        try:
            locales[code] = json.loads(read(f"locales/{code}.json") or "{}")
        except ValueError as error:
            problem(f"locales/{code}.json isn't valid JSON: {error}")
            locales[code] = {}
    en = locales["en"]
    holders = lambda text: sorted(set(re.findall(r"\{(\w+)\}", text)))   # noqa: E731
    for code, texts in locales.items():
        for key in sorted(en.keys() - texts.keys()):
            problem(f"locales/{code}.json has no {key}")
        for key in sorted(texts.keys() - en.keys()):
            problem(f"locales/{code}.json has {key}, which English doesn't have")
        for key in sorted(en.keys() & texts.keys()):
            if not str(texts[key]).strip():
                problem(f"locales/{code}.json: {key} is empty")
            elif holders(en[key]) != holders(texts[key]):
                problem(f"locales/{code}.json: {key} has {holders(texts[key])}, English has {holders(en[key])}")
    used = set(re.findall(r'data-t(?:-[a-z]+)?="([a-z_]+)"', read("index.html")))
    app = read("js/app.js")
    used |= set(re.findall(r"\bt\('([a-z_]+)'", app))
    used |= {f"style_{s}" for s in engine.ALL_STYLES} | {f"mode_{m}" for m in engine.ALL_MODES}
    used |= {f"lang_{code}" for code in LANGS}
    used |= {f"err_{kind}" for kind in re.findall(r"EngineError\('([a-z_]+)'", read("js/engine.js"))}
    for key in sorted(used - en.keys()):
        problem(f"the page uses the text {key}, but locales/en.json doesn't have it")
    print(f"{len(en)} texts in {len(locales)} languages")


# ---------------------------------------------------------------- 4. the page

def check_page() -> None:
    html = read("index.html")
    for ref in re.findall(r'(?:href|src)="([^"#:]+)"', html):
        if not (WEB / ref).is_file():
            problem(f"index.html names {ref}, which doesn't exist")
    if "Content-Security-Policy" not in html:
        problem("index.html has no Content-Security-Policy")
    if re.search(r"<script(?![^>]*\bsrc=)[^>]*>", html) or re.search(r"\sstyle=", html) or "<style" in html:
        problem("index.html has an inline script or style (the Content-Security-Policy blocks them)")
    try:
        manifest = json.loads(read("manifest.webmanifest") or "{}")
    except ValueError as error:
        problem(f"manifest.webmanifest isn't valid JSON: {error}")
        return
    for icon in manifest.get("icons", []):
        if not (WEB / icon["src"]).is_file():
            problem(f"the manifest names {icon['src']}, which doesn't exist")


if __name__ == "__main__":
    check_engine()
    check_files()
    check_texts()
    check_page()
    print("ALL GOOD" if not problems else f"{len(problems)} PROBLEM(S)")
    sys.exit(1 if problems else 0)
