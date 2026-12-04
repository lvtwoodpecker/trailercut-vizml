"""Local copy editor: the real pages with a draft mode for changing their wording in place.

Serves the pages, scripts and styles straight from viz/ (so a reload shows the source as it is now) and
everything else (page data, thumbnails, video) from the local build in site/, like the single-folder site.
Each page gets edit.js: hover outlines text, double-click opens a box, Save writes the new wording into the
source file it came from (an HTML page or a script in viz/js/) and the page updates.

Saving finds the old wording in viz/*.html and viz/js/*.js (whitespace and line breaks may differ). It has to
be found exactly once: text that code builds from numbers ("611 of 1,080 trailers") isn't in any file as
is, and wording used in two places is ambiguous, so those are refused with the reason.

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
    parts = [re.escape(p) for p in re.split(r"\s+", text.strip()) if p]
    return re.compile(r"\s+".join(parts)) if parts else None


def save(old, new):
    """Replace old with new where it occurs exactly once across the page sources. Returns a dict for the page."""
    old, new = old.strip(), new.strip()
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
    if not spots:
        return dict(ok=False, reason="This text isn't in any page or script as is: code builds it (often from numbers). Tell Claude the wording you want.")
    if len(spots) > 1:
        where = ", ".join(sorted({str(f.relative_to(ROOT)) for f, *_ in found}))
        return dict(ok=False, reason=f"This exact text is in {len(spots)} places ({where}), so it's unclear which to change. Edit a longer piece around it, or tell Claude.")
    f, a, b, unescape = found[0]
    src = f.read_text()
    f.write_text(src[:a] + (html.unescape(new) if unescape else new) + src[b:])
    return dict(ok=True, file=str(f.relative_to(ROOT)), line=src[:a].count("\n") + 1)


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
        if self.path != "/__edit/save":
            return self._send(404, b"not found", "text/plain")
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        res = save(body.get("old", ""), body.get("new", ""))
        if res.get("ok"):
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
