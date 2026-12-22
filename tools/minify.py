#!/usr/bin/env python3
"""
JehovahsaysNetworth on-demand asset minifier (Python 3 stdlib only).

Usage:
    python3 tools/minify.py
    python3 tools/minify.py --no-terser   # force built-in Python fallback

Regenerates:
    styles.min.css
    js/config_vars.min.js
    js/storage_core.min.js
    js/core_functions.min.js
    js/event_listeners.min.js

Original readable source files are never modified.
Uses `terser` automatically when available on PATH, otherwise falls back
to a string-, template-literal-, and regex-aware comment/whitespace strip.
"""

from pathlib import Path
import re
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent
CSS_TARGETS = [("styles.css", "styles.min.css")]
JS_TARGETS = [
    ("js/config_vars.js", "js/config_vars.min.js"),
    ("js/storage_core.js", "js/storage_core.min.js"),
    ("js/core_functions.js", "js/core_functions.min.js"),
    ("js/event_listeners.js", "js/event_listeners.min.js"),
]


def minify_css(css: str) -> str:
    token_re = re.compile(r'("(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|/\*[\s\S]*?\*/)')
    parts = []
    pos = 0
    for m in token_re.finditer(css):
        chunk = re.sub(r"\s+", " ", css[pos:m.start()])
        parts.append(chunk)
        tok = m.group(0)
        if not tok.startswith("/*"):
            parts.append(tok)
        pos = m.end()
    parts.append(re.sub(r"\s+", " ", css[pos:]))
    out = "".join(parts)
    out = re.sub(r"\s*([{};:,>~])\s*", r"\1", out)
    out = out.replace(";}", "}")
    return out.strip()


def _prev_significant_char(buf: list[str]) -> str:
    for chunk in reversed(buf):
        for ch in reversed(chunk):
            if ch not in " \t\r\n":
                return ch
    return ""


def _prev_word(buf: list[str]) -> str:
    text = "".join(buf[-6:]) if len(buf) > 6 else "".join(buf)
    m = re.search(r"([A-Za-z_$][A-Za-z0-9_$]*)\s*$", text)
    return m.group(1) if m else ""


def minify_js_fallback(code: str) -> str:
    """Conservative JS comment/whitespace minifier aware of strings, templates, and regexes."""
    regex_keywords = {
        "return", "throw", "case", "delete", "void", "typeof",
        "yield", "await", "in", "instanceof", "of", "new", "else", "do",
    }
    out: list[str] = []
    i = 0
    n = len(code)
    in_pending_ws = False
    had_newline = False

    def flush_ws():
        nonlocal in_pending_ws, had_newline
        if in_pending_ws:
            if had_newline:
                if out and out[-1] not in ("\n",):
                    out.append("\n")
            else:
                if out and out[-1] not in (" ", "\n", "\t"):
                    out.append(" ")
            in_pending_ws = False
            had_newline = False

    while i < n:
        ch = code[i]

        # Whitespace
        if ch in " \t\r\n":
            in_pending_ws = True
            if ch == "\n":
                had_newline = True
            i += 1
            continue

        # Single-line comment
        if ch == "/" and i + 1 < n and code[i + 1] == "/":
            i += 2
            while i < n and code[i] != "\n":
                i += 1
            continue

        # Multi-line comment
        if ch == "/" and i + 1 < n and code[i + 1] == "*":
            end = code.find("*/", i + 2)
            if end == -1:
                break
            if "\n" in code[i:end]:
                had_newline = True
            in_pending_ws = True
            i = end + 2
            continue

        # String literals: '...' or "..."
        if ch in ("'", '"'):
            flush_ws()
            quote = ch
            j = i + 1
            while j < n:
                if code[j] == "\\":
                    j += 2
                    continue
                if code[j] == quote:
                    j += 1
                    break
                j += 1
            out.append(code[i:j])
            i = j
            continue

        # Template literals: `...` (handles nested ${...} braces)
        if ch == "`":
            flush_ws()
            j = i + 1
            depth = 0
            while j < n:
                c = code[j]
                if c == "\\":
                    j += 2
                    continue
                if c == "`" and depth == 0:
                    j += 1
                    break
                if c == "$" and j + 1 < n and code[j + 1] == "{":
                    depth += 1
                    j += 2
                    continue
                if c == "}" and depth > 0:
                    depth -= 1
                    j += 1
                    continue
                j += 1
            out.append(code[i:j])
            i = j
            continue

        # Regex literal vs division operator
        if ch == "/":
            prev = _prev_significant_char(out)
            word = _prev_word(out)
            is_regex = (
                prev == ""
                or prev in "([{:;,=!?&|+-*%^~<>\n"
                or word in regex_keywords
            )
            if is_regex:
                flush_ws()
                j = i + 1
                in_class = False
                while j < n:
                    c = code[j]
                    if c == "\\":
                        j += 2
                        continue
                    if c == "[":
                        in_class = True
                    elif c == "]":
                        in_class = False
                    elif c == "/" and not in_class:
                        j += 1
                        while j < n and code[j].isalpha():
                            j += 1
                        break
                    elif c == "\n":
                        # Not actually a regex literal
                        j = i + 1
                        break
                    j += 1
                out.append(code[i:j])
                i = j
                continue

        flush_ws()
        out.append(ch)
        i += 1

    result = "".join(out)
    # Trim blank lines while preserving newlines for ASI safety
    lines = [ln.strip() for ln in result.splitlines() if ln.strip()]
    return "\n".join(lines) + "\n"


def minify_js(src: Path, dst: Path, use_terser: bool) -> str:
    if use_terser:
        subprocess.run(
            ["terser", str(src), "--compress", "--mangle", "--output", str(dst)],
            check=True,
        )
        return "terser"
    minified = minify_js_fallback(src.read_text(encoding="utf-8"))
    dst.write_text(minified, encoding="utf-8")
    return "python-fallback"


def main() -> int:
    force_fallback = "--no-terser" in sys.argv[1:]
    terser_bin = None if force_fallback else shutil.which("terser")
    use_terser = terser_bin is not None

    print(f"JS minifier: {'terser (' + terser_bin + ')' if use_terser else 'built-in Python fallback'}")
    total_orig = 0
    total_min = 0

    for src_rel, dst_rel in CSS_TARGETS:
        src = ROOT / src_rel
        dst = ROOT / dst_rel
        orig_text = src.read_text(encoding="utf-8")
        min_text = minify_css(orig_text)
        dst.write_text(min_text, encoding="utf-8")
        so, sm = src.stat().st_size, dst.stat().st_size
        total_orig += so
        total_min += sm
        print(f"  {src_rel:22s} {so:6d} B -> {dst_rel:26s} {sm:6d} B (-{so - sm:6d} B)")

    for src_rel, dst_rel in JS_TARGETS:
        src = ROOT / src_rel
        dst = ROOT / dst_rel
        minify_js(src, dst, use_terser)
        so, sm = src.stat().st_size, dst.stat().st_size
        total_orig += so
        total_min += sm
        print(f"  {src_rel:22s} {so:6d} B -> {dst_rel:26s} {sm:6d} B (-{so - sm:6d} B)")

    pct = (1 - total_min / total_orig) * 100 if total_orig else 0
    print(f"Total: {total_orig} B -> {total_min} B (-{total_orig - total_min} B, -{pct:.1f}%)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
