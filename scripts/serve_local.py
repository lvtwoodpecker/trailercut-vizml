"""Run the site locally with nothing but a git checkout: no data files, frames or site build needed.

Pages, scripts and styles come straight from viz/ (edit and reload), the trailer styles table from
data/features/clusters.csv (in git), and the page data and thumbnail frames from the live assets site,
the same files the public site uses (needs internet). Each page gets the public site's window.SITE
config, so everything runs as it does online. After a pipeline rerun, --data DIR (e.g. site/data) shows
your own page data before it is deployed.

  python3 scripts/serve_local.py [--port 8000] [--data DIR]    # then open http://127.0.0.1:8000
"""
import argparse
import http.server
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VIZ, DATA, FEATURES = ROOT / "viz", ROOT / "viz" / "data", ROOT / "data" / "features"
LIVE = "https://what-makes-the-cut-assets.pages.dev/"


def config(local_data):
    data = "data/" if local_data else LIVE + "data/"
    return "<script>window.SITE = " + json.dumps(
        dict(mode="public", frames=LIVE + "thumbs/", data=data, assets=LIVE)) + ";</script>"


CONFIG = config(False)


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")   # a reload always shows the files as they are now
        super().end_headers()

    def do_GET(self):
        rel = self.path.split("?")[0].split("#")[0].lstrip("/") or "index.html"
        if rel.startswith("data/features/"):
            f = FEATURES / rel[len("data/features/"):]
        elif rel.startswith("data/"):
            f = DATA / rel[len("data/"):]
        else:
            f = VIZ / rel
        f = f.resolve()
        if not any(f.is_relative_to(d) for d in (VIZ, DATA, FEATURES)) or not f.is_file():
            return self.send_error(404, f"not found: {rel}")
        body = f.read_bytes()
        if f.suffix == ".html":
            body = body.decode().replace("<!-- site-config -->", CONFIG).encode()
        self.send_response(200)
        self.send_header("Content-Type", self.guess_type(str(f)))
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--data", help="local page data folder instead of the live one (e.g. site/data)")
    args = ap.parse_args()
    global DATA, CONFIG
    if args.data:
        DATA, CONFIG = Path(args.data).resolve(), config(True)
        if not (DATA / "index.json").exists():
            raise SystemExit(f"no page data in {DATA} (index.json missing)")
    print(f"http://127.0.0.1:{args.port}")
    http.server.ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
