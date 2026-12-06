"""A local page for labeling the spoiler gold set by hand (spoiler_eval --gold makes the pairs).

For each (trailer, plot point) pair it shows the film, its official blurb (MovieNet's "overview"), the plot
point and the trailer as a YouTube embed of its public link (never local video or film frames), then asks the
rubric in spoiler_eval's docstring: in the blurb?, the severity tree, could a trailer-only viewer answer what
happens here?, confidence, plus an optional note and trailer time. The point's number and the plot judge's
level are not shown, so position in the film can't stand in for the answer.

Runs on 127.0.0.1 only and saves labels/spoiler_gold_<name>.json after every answer; opening it again
resumes at the first unfinished pair. Everyone gets the pairs in the same order (a trailer's pairs together).
Keys: y/n yes or no, 1-5 the trailer question, 1-3 confidence, backspace undo, enter or right arrow next,
left arrow back, t stamps the player's time.

  python -m trailercut.spoiler_label --name ced [--port 8765] [--no-open]
"""
import argparse
import json
import os
import re
import webbrowser
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pandas as pd

from .paths import IDS_DIR, LABELS, MOVIENET, ROOT
from .spoiler_eval import GOLD, gold_pairs, pair_key, pairs_hash

PAGE = Path(__file__).with_name("spoiler_label.html")
VIZ = ROOT / "viz" / "data"


def out_path(name):
    return LABELS / f"spoiler_gold_{name}.json"


def items():
    pairs = gold_pairs()
    yt = pd.read_csv(IDS_DIR / "trailer_status.csv", dtype=str).set_index("imdb_id").youtube_id
    film = {}
    out = []
    for r in pairs:
        t = r["trailer_id"]
        if t not in film:
            v = json.loads((VIZ / f"{t}.json").read_text())
            m = json.loads((MOVIENET / "meta" / f"{t}.json").read_text())
            film[t] = dict(title=v["title"], genres=v.get("genres") or [],
                           blurb=(m.get("overview") or "").strip() or "(no blurb)", yt=yt[t])
        out.append(dict(key=pair_key(r), trailer_id=t, text=r["text"], **film[t]))
    return out, pairs_hash(pairs)


def serve(name, port, open_browser=True):
    its, h = items()
    html = PAGE.read_text().replace("__ITEMS__", json.dumps(its)).replace("__NAME__", json.dumps(name))
    path = out_path(name)

    class Handler(BaseHTTPRequestHandler):
        def _send(self, code, body, kind="application/json"):
            b = body.encode()
            self.send_response(code)
            self.send_header("Content-Type", f"{kind}; charset=utf-8")
            self.send_header("Content-Length", str(len(b)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(b)

        def do_GET(self):
            if self.path in ("/", "/index.html"):
                self._send(200, html, "text/html")
            elif self.path == "/api/state":
                self._send(200, path.read_text() if path.exists() else json.dumps(dict(labeler=name, labels={})))
            else:
                self._send(404, "{}")

        def do_POST(self):
            if self.path != "/api/save":
                return self._send(404, "{}")
            try:
                d = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
                labels = {k: v for k, v in d["labels"].items() if k in keys}
            except (ValueError, KeyError, AttributeError):
                return self._send(400, json.dumps(dict(ok=False)))
            rec = dict(labeler=name, pairs_hash=h, saved=datetime.now(timezone.utc).isoformat(timespec="seconds"),
                       pos=d.get("pos"), labels=labels)
            tmp = path.with_suffix(".tmp")
            tmp.write_text(json.dumps(rec, indent=1))
            os.replace(tmp, path)   # never a half-written file if it dies mid-save
            self._send(200, json.dumps(dict(ok=True, saved=rec["saved"])))

        def log_message(self, *a):
            pass

    keys = {it["key"] for it in its}
    if path.exists():
        old = json.loads(path.read_text())
        if old.get("pairs_hash") not in (None, h):
            print(f"warning: {path.name} was labeled on a different gold sample; answers for missing pairs are dropped on save")
    srv = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    url = f"http://127.0.0.1:{port}/"
    print(f"{len(its)} pairs from {len({i['trailer_id'] for i in its})} trailers, saving to {path}\nopen {url} (ctrl-c to stop)")
    if open_browser:
        webbrowser.open(url)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", required=True, help="who is labeling (letters, digits, - or _)")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-open", action="store_true", help="don't open a browser tab")
    a = ap.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9_-]+", a.name):
        ap.error("--name: letters, digits, - or _ only")
    if not GOLD.exists():
        ap.error(f"no {GOLD.name} yet: run python -m trailercut.spoiler_eval --gold")
    serve(a.name, a.port, not a.no_open)


if __name__ == "__main__":
    main()
