"""Build the public website: the three pages, their data, and thumbnail sheets. Trailers play from YouTube.

The local pages play our downloaded trailer files and read loose keyframes; neither can be published.
The public build swaps both: the Trailer View plays each trailer through YouTube's player (same video
as our download, so our shot times line up), and the frames come from one WebP thumbnail sheet per
trailer (every trailer shot) and per film (every film shot), about 2,200 files in all.

  site/index.html                      the landing page (RQ1); an old ?id= link goes on to the trailer view
  site/trailerScope.html               RQ2
  site/about.html                      what the project does, how it works, what each page shows
  site/trailerView.html                one trailer (gets the public config: no server, frames from sheets)
  site/js/, site/styles/               the pages' scripts and stylesheets, copied from viz/
  site/data/{id}.json                  per-trailer data + `yt` (YouTube id) + `sheets` (where each frame is)
                                       + `player` (picture shape and box in the video, from player_box.json)
  site/data/index.json, rq1.json       as in viz/data/
  site/data/features/clusters.csv      RQ2's table
  site/_redirects                      the old page names (rq1.html, rq2/overview.html) to the new ones
  site/thumbs/{id}_t.webp, {id}_f.webp thumbnail sheets (or upload them elsewhere and pass --frames-base)

Needs viz/data/ (viewer_export, rq1_export), trailer frames and film keyframes. Sheets already built are
kept, so a rerun only does what's missing. player_box.py reads the trailer sheets, so on a fresh build run
site_build, then player_box, then site_build again (quick) to put `player` into the page data.

  python -m trailercut.site_build [--out site] [--frames-base thumbs/] [--limit N] [--workers 8]
"""
import argparse
import json
import math
import shutil
import subprocess
from multiprocessing import Pool
from pathlib import Path

import pandas as pd
from PIL import Image
from tqdm import tqdm

from . import movienet_io as mn
from .paths import CACHE, FEATURES, IDS_DIR, ROOT, TRAILERS

VIZ = ROOT / "viz"
# YouTube embedding is turned off for these trailers' videos, so the site plays our copy instead
NO_EMBED = {"tt0090605", "tt0116922", "tt0117500", "tt0118548", "tt0119094", "tt0120591", "tt0122690",
            "tt0368933", "tt1139797", "tt1396218", "tt1723811"}
H = 108          # thumbnail height; width keeps the source shape (trailers 16:9, films mostly ~2.4:1)
MAX_SIDE = 16000  # WebP caps a side at 16,383 px


def sheet(paths, out, w):
    """Frames in a grid, row by row; a missing frame stays grey. Returns the grid shape."""
    cols = max(1, min(len(paths), MAX_SIDE // w))
    rows = math.ceil(len(paths) / cols)
    im = Image.new("RGB", (cols * w, rows * H), (225, 224, 217))
    for k, p in enumerate(paths):
        try:
            im.paste(mn.open_image(p).convert("RGB").resize((w, H), Image.LANCZOS), ((k % cols) * w, (k // cols) * H))
        except (FileNotFoundError, KeyError, OSError):
            pass
    im.save(out, "WEBP", quality=70, method=4)
    return cols, rows


def film_width(imdb_id):
    p = mn.keyframe_paths(imdb_id, 0)[1]
    try:
        w, h = mn.open_image(p).size
    except (FileNotFoundError, KeyError, OSError):
        w, h = 16, 9
    return max(1, round(H * w / h))


def local_video(imdb_id, out):
    """Our copy of the trailer as H.264 + AAC (plays in every browser), set up to stream; kept if already there."""
    dst = out / "video" / f"{imdb_id}.mp4"
    if not dst.exists():
        dst.parent.mkdir(parents=True, exist_ok=True)
        src = next(TRAILERS.glob(f"{imdb_id}.*"))
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-c:v", "libx264", "-crf", "23", "-preset", "medium",
                        "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(dst)], check=True)
    return f"video/{imdb_id}.mp4"


def build_one(job):
    imdb_id, n_t, n_f, thumbs = job
    out = {}
    t_file, f_file = thumbs / f"{imdb_id}_t.webp", thumbs / f"{imdb_id}_f.webp"
    tw, fw = round(H * 16 / 9), film_width(imdb_id)
    t_paths = [CACHE / "trailer_frames" / imdb_id / f"shot_{i:04d}_img_1.jpg" for i in range(n_t)]
    f_paths = [mn.keyframe_paths(imdb_id, i)[1] for i in range(n_f)]
    for key, file, paths, w in [("t", t_file, t_paths, tw), ("f", f_file, f_paths, fw)]:
        if file.exists():
            with Image.open(file) as im:
                cols, rows = im.size[0] // w, im.size[1] // H
        else:
            cols, rows = sheet(paths, file, w)
        out[key] = dict(file=file.name, cols=cols, rows=rows, w=w, h=H)
    return imdb_id, out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="site")
    ap.add_argument("--frames-base", default="thumbs/", help="URL prefix of the thumbnail sheets as the page sees it")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--workers", type=int, default=8)
    a = ap.parse_args()
    out = (ROOT / a.out).resolve()
    thumbs = out / "thumbs"
    (out / "data").mkdir(parents=True, exist_ok=True)
    thumbs.mkdir(exist_ok=True)

    page = (VIZ / "trailerView.html").read_text()
    config = f'<script>window.SITE = {json.dumps(dict(mode="public", frames=a.frames_base))};</script>'
    assert "<!-- site-config -->" in page
    (out / "trailerView.html").write_text(page.replace("<!-- site-config -->", config))
    # the Trailer View used to be the home page: send its old links (/?id=...) on
    hop = '<script>if (new URLSearchParams(location.search).get("id")) location.replace("/trailerView.html" + location.search);</script>'
    (out / "index.html").write_text((VIZ / "index.html").read_text().replace("<head>", "<head>\n  " + hop, 1))
    for f in ["trailerScope.html", "about.html"]:
        shutil.copy(VIZ / f, out / f)
    for d in ["js", "styles"]:   # the pages' scripts and stylesheets
        shutil.rmtree(out / d, ignore_errors=True)
        shutil.copytree(VIZ / d, out / d)
    # pages from before the redesign, and scripts from before they moved into js/
    for old in ["rq1.html", "rq2", "trailerView.js", "trailerScope.js", "ytmedia.js"]:
        p = out / old
        shutil.rmtree(p) if p.is_dir() else p.unlink(missing_ok=True)
    (out / "_redirects").write_text("/rq1.html / 301\n/rq1 / 301\n/rq2/overview.html /trailerScope.html 301\n/rq2/overview /trailerScope 301\n")
    (out / "data" / "features").mkdir(parents=True, exist_ok=True)
    shutil.copy(FEATURES / "clusters.csv", out / "data" / "features" / "clusters.csv")
    for f in ["index.json", "rq1.json"]:
        shutil.copy(VIZ / "data" / f, out / "data" / f)

    yt = dict(pd.read_csv(IDS_DIR / "trailer_status.csv", dtype=str)[["imdb_id", "youtube_id"]].values)
    # the picture's shape and box inside each trailer's video (player_box.py), so the player can drop baked-in bars
    pbox = FEATURES / "player_box.json"
    players = json.loads(pbox.read_text()) if pbox.exists() else {}
    ids = [d["id"] for d in json.loads((VIZ / "data" / "index.json").read_text())]
    ids = ids[: a.limit] if a.limit else ids
    docs = {i: json.loads((VIZ / "data" / f"{i}.json").read_text()) for i in ids}
    jobs = [(i, len(docs[i]["shots"]), docs[i]["film"]["n"], thumbs) for i in ids]
    with Pool(a.workers) as pool:
        for imdb_id, sheets in tqdm(pool.imap_unordered(build_one, jobs), total=len(jobs), desc="sheets"):
            d = docs[imdb_id]
            d["yt"] = yt.get(imdb_id)
            d["sheets"] = sheets
            if imdb_id in players:
                d["player"] = players[imdb_id]
            if imdb_id in NO_EMBED:
                d["video"] = local_video(imdb_id, out)
            (out / "data" / f"{imdb_id}.json").write_text(json.dumps(d, separators=(",", ":")))
    size = sum(p.stat().st_size for p in out.rglob("*") if p.is_file())
    print(f"{len(ids)} trailers -> {out} ({size / 1e9:.2f} GB, {sum(1 for _ in out.rglob('*'))} files)")


if __name__ == "__main__":
    main()
