"""Local copy editor: the real pages with a draft mode for changing their wording in place.

Serves the pages, scripts and styles straight from viz/ (so a reload shows the source as it is now) and
everything else (page data, thumbnails, video) from the local build in site/, like the single-folder site.
Each page gets edit.js: hover outlines text, double-click opens a box, Save writes the new wording into the
source file it came from (an HTML page or a script in viz/js/) and the page updates.

Saving finds the old wording in viz/*.html and viz/js/*.js (whitespace and line breaks may differ) and it has to
be found exactly once. Text that code builds from a template (`across ${...} films`) is matched against the
scripts' template strings instead: the box shows the computed bits in {braces}, the words around them can
change, and on save each {...} goes back to its ${...} code. Wording shared by two pages is changed on the
page you are editing only. Wording used twice on one page or in the scripts, or text glued
together from several pieces, is refused with the reason.

Local only (127.0.0.1); nothing here is deployed. Needs a built site/ (python -m trailercut.site_build).

  python3 scripts/copy_editor/server.py [--port 8010]    # then open http://127.0.0.1:8010
"""
import argparse
import html
import http.server
import json
import mimetypes
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
VIZ, SITE, HERE = ROOT / "viz", ROOT / "site", Path(__file__).resolve().parent
SOURCES = lambda: sorted(VIZ.glob("*.html")) + sorted((VIZ / "js").glob("*.js"))
CONFIG = '<script>window.SITE = {"mode": "public", "frames": "thumbs/", "data": "data/", "assets": ""};</script>'
INJECT = '<link rel="stylesheet" href="/__edit/edit.css"><script src="/__edit/edit.js" defer></script>'


def pattern(text):
    """The text as a regex where any run of whitespace matches any other (source files wrap lines)."""
    # a quote mark may sit escaped in a script's string (\"), so allow a backslash before each one
    parts = [re.escape(p).replace('"', r'\\?"').replace("'", r"\\?'") for p in re.split(r"\s+", text.strip()) if p]
    return re.compile(r"\s+".join(parts)) if parts else None


def fmt(text, tag):
    """The edit box's text as HTML: a line break becomes <br>, a blank line starts a new paragraph, lines
    starting with "- " become a bullet list. Returns (inner, blocks): inner fits inside the element as it
    is (paragraphs joined by <br><br>); blocks is the split into separate paragraphs and lists, used when a
    <p> becomes several elements."""
    blocks = []
    for line in text.replace("\r", "").split("\n"):
        s = line.strip()
        m = re.match(r"[-*]\s+(.*)", s)
        if not s:
            blocks.append(None)
        elif m:
            if blocks and blocks[-1] and blocks[-1][0] == "ul":
                blocks[-1][1].append(m.group(1))
            else:
                blocks.append(("ul", [m.group(1)]))
        elif blocks and blocks[-1] and blocks[-1][0] == "p":
            blocks[-1][1].append(s)
        else:
            blocks.append(("p", [s]))
    blocks = [b for b in blocks if b]
    html_of = lambda b: "<br>".join(b[1]) if b[0] == "p" else "<ul>" + "".join(f"<li>{i}</li>" for i in b[1]) + "</ul>"
    inner = "".join(("<br><br>" if k and b[0] == "p" and blocks[k - 1][0] == "p" else "") + html_of(b) for k, b in enumerate(blocks))
    return inner, [(b[0], html_of(b)) for b in blocks]


def to_html_call(src, at):
    """If the string ending right before `at` is passed to d3's .text(), switch it to .html() so tags render."""
    m = re.search(r"\.text\(\s*$", src[:at])
    return (src[:m.start()] + ".html(" + src[m.end():at], m.start()) if m else (src[:at], None)


def templates(src):
    """Top-level template strings in a script: (start, end, literal parts, ${} expressions), start/end
    around the backticks. Tracks ${...} nesting, so a template inside an expression stays part of it."""
    out, i, n = [], 0, len(src)
    while i < n:
        c = src[i]
        if c in "\"'":   # skip ordinary strings so a backtick inside one isn't a template
            j = i + 1
            while j < n and src[j] != c:
                j += 2 if src[j] == "\\" else 1
            i = j + 1
            continue
        if c == "/" and src[i + 1:i + 2] == "/":
            i = src.find("\n", i)
            i = n if i < 0 else i
            continue
        if c == "/" and src[i + 1:i + 2] == "*":
            i = src.find("*/", i + 2)
            i = n if i < 0 else i + 2
            continue
        if c == "/" and (src[:i].rstrip()[-1:] or "(") in "(,=:[!&|?{};+-*%<>~^":
            # a regex literal (after an operator, not after a value): skip it, quotes inside don't start strings
            j, cls = i + 1, False
            while j < n and src[j] != "\n" and (cls or src[j] != "/"):
                if src[j] == "\\":
                    j += 1
                elif src[j] == "[":
                    cls = True
                elif src[j] == "]":
                    cls = False
                j += 1
            i = j + 1
            continue
        if c != "`":
            i += 1
            continue
        start, j, lits, exprs, buf = i, i + 1, [], [], []
        while j < n and src[j] != "`":
            if src[j] == "\\":
                buf.append(src[j:j + 2]); j += 2
            elif src[j:j + 2] == "${":
                depth, k = 1, j + 2
                while k < n and depth:
                    depth += {"{": 1, "}": -1}.get(src[k], 0)
                    k += 1
                lits.append("".join(buf)); buf = []
                exprs.append(src[j + 2:k - 1]); j = k
            else:
                buf.append(src[j]); j += 1
        lits.append("".join(buf))
        if exprs:
            out.append((start, j + 1, lits, exprs))
        i = j + 1
    return out


def find_template(old):
    """The one template string whose filled-in form is old (computed parts match anything)."""
    hits = []
    for f in sorted((VIZ / "js").glob("*.js")):
        src = f.read_text()
        for start, end, lits, exprs in templates(src):
            parts = [pattern(l).pattern if l.strip() else "" for l in lits]
            rx = r"\s*" + r"\s*(.+?)\s*".join(parts) + r"\s*"
            for variant in (old, html.unescape(old)):
                m = re.fullmatch(rx, variant, re.S)
                if m:
                    hits.append((f, start, end, lits, exprs, m.groups()))
                    break
    # a template like `${a}` or `${a} ${b}` matches anything: keep the ones whose own words cover most of the
    # text, and only those with real wording of their own (at least 4 letters)
    words = lambda h: len(re.sub(r"\W", "", "".join(h[3])))
    hits = [h for h in hits if words(h) >= 4]
    if hits:
        best = max(words(h) for h in hits)
        hits = [h for h in hits if words(h) == best]
    return hits


def lookup(old):
    """How the box should show this text: as is, or as a template with its computed parts in {braces}."""
    old = old.strip()
    if any(pattern(v) and pattern(v).search(f.read_text()) for v in (old, html.unescape(old)) for f in SOURCES()):
        return dict(mode="plain")
    hits = find_template(old)
    if len(hits) == 1:
        f, start, end, lits, exprs, vals = hits[0]
        text = lits[0] + "".join("{" + v + "}" + l for v, l in zip(vals, lits[1:]))
        return dict(mode="template", text=" ".join(text.split()), slots=len(exprs))
    if len(hits) > 1:
        return dict(mode="none", reason=f"This text could come from {len(hits)} templates in the scripts, so it's unclear which. Tell Claude the wording you want.")
    return dict(mode="none", reason="This text is glued together from several pieces by code, so it can't be edited here. Tell Claude the wording you want.")


def save_template(old, new, tag="", svg=False):
    """Rewrite the template string old came from: each {...} in new goes back to its ${...} code, in order."""
    hits = find_template(old.strip())
    if len(hits) != 1:
        return dict(ok=False, reason="Couldn't pin down the template this came from. Tell Claude the wording you want.")
    f, start, end, lits, exprs, vals = hits[0]
    # each {...} left in the new text is matched to the computed part it showed (by its value, in order);
    # a deleted one drops its ${...} code; a changed value is refused, since the page computes it
    used, keep = set(), []
    for v in re.findall(r"\{([^{}]*)\}", new):
        k = next((k for k, x in enumerate(vals) if k not in used and " ".join(x.split()) == " ".join(v.split())), None)
        if k is None:
            return dict(ok=False, reason=f"{{{v}}} isn't one of the computed parts ({', '.join('{' + x + '}' for x in vals)}). Keep them as they are, or delete them.")
        used.add(k)
        keep.append(exprs[k])
    if svg and "\n" in new.strip():
        return dict(ok=False, reason="Chart labels can't have line breaks or lists.")
    inner, blocks = fmt(new, tag)
    if tag == "p" and len(blocks) > 1:
        return dict(ok=False, reason="This paragraph is built by code, so it can't be split into several. Use single line breaks, or tell Claude.")
    pieces = re.split(r"\{[^{}]*\}", inner)
    body = pieces[0] + "".join("${" + e + "}" + p for e, p in zip(keep, pieces[1:]))
    src = f.read_text()
    head = src[:start]
    if "<" in inner and not svg:
        head, _ = to_html_call(src, start)
    f.write_text(head + "`" + body.replace("`", "\\`") + "`" + src[end:])
    return dict(ok=True, file=str(f.relative_to(ROOT)), line=src[:start].count("\n") + 1, html=inner)


def save(old, new, tag="", svg=False, page="", nth=None, dry=False):
    """Replace old with new where it occurs exactly once across the page sources (or, when two pages share the
    wording, once in the HTML of the page being edited). Returns a dict for the page."""
    old, new = old.strip(), new.strip("\n ")
    if not old or old == new:
        return dict(ok=False, reason="nothing changed")
    found = []
    # the page sends the element's HTML (entities like &amp;); scripts usually hold the plain text
    for variant, unescape in [(old, False), (html.unescape(old), True)]:
        rx = pattern(variant)
        for f in SOURCES():
            for m in rx.finditer(f.read_text()):
                found.append((f, m.start(), m.end(), unescape))
        if found:
            break
    spots = {(f, a) for f, a, _, _ in found}
    if len(spots) > 1 and page:
        # the same wording in several places: prefer the HTML of the page being edited (two pages can
        # share paragraphs), then matches that are a whole element's text ("About" the heading, not the word inside
        # a sentence), then the one the page points at (its k-th of n same-worded elements, in page order)
        name = Path(page).name or "index.html"
        own = [x for x in found if x[0] == VIZ / (name if name.endswith(".html") else name + ".html")]
        src = own[0][0].read_text() if own else ""
        whole = [x for x in own if src[:x[1]].rstrip().endswith(">") and src[x[2]:].lstrip().startswith("</")]
        pick = None
        for group in (own, whole):
            starts = sorted({x[1] for x in group})
            if len(starts) == 1:
                pick = starts[0]
            elif isinstance(nth, list) and len(nth) == 2 and nth[1] == len(starts) and 0 <= nth[0] < nth[1]:
                pick = starts[nth[0]]
            if pick is not None:
                found = [x for x in group if x[1] == pick][:1]
                spots = {(found[0][0], pick)}
                break
    if not spots:
        return dict(ok=False, reason="This text isn't in any page or script as is: code builds it (often from numbers). Tell Claude the wording you want.")
    if len(spots) > 1:
        where = ", ".join(sorted({str(f.relative_to(ROOT)) for f, *_ in found}))
        return dict(ok=False, reason=f"This exact text is in {len(spots)} places ({where}), so it's unclear which to change. Edit a longer piece around it, or tell Claude.")
    f, a, b, unescape = found[0]
    src = f.read_text()
    line = src[:a].count("\n") + 1
    if dry:   # a check only: says where the change would go
        return dict(ok=True, dry=True, file=str(f.relative_to(ROOT)), line=line)
    if svg:
        if "\n" in new:
            return dict(ok=False, reason="Chart labels can't have line breaks or lists.")
        f.write_text(src[:a] + (html.unescape(new) if unescape else new) + src[b:])
        return dict(ok=True, file=str(f.relative_to(ROOT)), line=line, html=new)
    inner, blocks = fmt(new, tag)
    if f.suffix == ".html" and tag == "p" and len(blocks) > 1:
        # one <p> becomes several paragraphs and lists: replace the whole element, keeping its attributes
        mb, ma = re.search(r"<p\b([^>]*)>\s*$", src[:a]), re.match(r"\s*</p>", src[b:])
        if mb and ma:
            outer = "".join(f"<p{mb.group(1)}>{h}</p>" if k == "p" else h for k, h in blocks)
            f.write_text(src[:mb.start()] + outer + src[b + ma.end():])
            return dict(ok=True, file=str(f.relative_to(ROOT)), line=line, outer=outer)
    if f.suffix == ".js" and tag == "p" and len(blocks) > 1:
        return dict(ok=False, reason="This paragraph is built by code, so it can't be split into several. Use single line breaks, or tell Claude.")
    head, shown = src[:a], inner
    q = src[a - 1:a] if f.suffix == ".js" else ""
    if q in ("\"", "'"):
        # inside a JS string: escape its own quote mark (and backslashes), or the script stops parsing
        inner = inner.replace("\\", "\\\\").replace(q, "\\" + q)
    if f.suffix == ".js" and "<" in inner and q in ("\"", "'", "`"):
        head, _ = to_html_call(src, a - 1)
        head += src[a - 1]
    f.write_text(head + inner + src[b:])
    return dict(ok=True, file=str(f.relative_to(ROOT)), line=line, html=shown)


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _send(self, code, body, ctype, extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        path = self.path.split("?")[0].split("#")[0]
        if path == "/":
            path = "/index.html"
        if path.startswith("/__edit/"):
            f = HERE / path.rsplit("/", 1)[1]
            if f.suffix in (".js", ".css") and f.exists():
                return self._send(200, f.read_bytes(), mimetypes.guess_type(f.name)[0] + "; charset=utf-8")
            return self._send(404, b"not found", "text/plain")
        rel = path.lstrip("/")
        if ".." in Path(rel).parts:
            return self._send(403, b"no", "text/plain")
        # pages, scripts and styles from the sources; data, thumbnails and video from the local build
        f = VIZ / rel if (VIZ / rel).is_file() and not rel.startswith("data/") else SITE / rel
        if not f.is_file():
            return self._send(404, b"not found", "text/plain")
        ctype = mimetypes.guess_type(f.name)[0] or "application/octet-stream"
        if f.suffix == ".html":
            page = f.read_text().replace("<!-- site-config -->", CONFIG).replace("</head>", INJECT + "\n</head>", 1)
            return self._send(200, page.encode(), "text/html; charset=utf-8")
        data = f.read_bytes()
        rng = re.match(r"bytes=(\d*)-(\d*)$", self.headers.get("Range", ""))
        if rng and (rng.group(1) or rng.group(2)):   # videos need ranges to seek
            size = len(data)
            a = int(rng.group(1)) if rng.group(1) else size - int(rng.group(2))
            b = min(int(rng.group(2)) if rng.group(1) and rng.group(2) else size - 1, size - 1)
            return self._send(206, data[a:b + 1], ctype, {"Content-Range": f"bytes {a}-{b}/{size}", "Accept-Ranges": "bytes"})
        self._send(200, data, ctype, {"Accept-Ranges": "bytes"})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        if self.path == "/__edit/lookup":
            return self._send(200, json.dumps(lookup(body.get("old", ""))).encode(), "application/json")
        if self.path != "/__edit/save":
            return self._send(404, b"not found", "text/plain")
        args = (body.get("old", ""), body.get("new", ""), body.get("tag", ""), bool(body.get("svg")))
        res = save_template(*args) if body.get("template") else \
            save(*args, page=str(body.get("page", "")), nth=body.get("nth"), dry=bool(body.get("dry")))
        if res.get("ok") and not res.get("dry"):
            print(f"saved: {res['file']} line {res['line']}")
        self._send(200, json.dumps(res).encode(), "application/json")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8010)
    a = ap.parse_args()
    if not (SITE / "data" / "index.json").exists():
        raise SystemExit("build the site first: python -m trailercut.site_build")
    print(f"copy editor on http://127.0.0.1:{a.port}  (double-click text to edit; Ctrl+C to stop)")
    http.server.ThreadingHTTPServer(("127.0.0.1", a.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
