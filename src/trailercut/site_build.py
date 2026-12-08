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
  site/thumbs/{id}_t.webp, {id}_f.webp thumbnail sheets; {id}_m.webp, per trailer shot the film still it matched
  site/video/

The public site serves this in two halves: the code (site_code.py, deployed by GitHub on every push) and the
heavy files here (thumbs/, video/, data/ except features/), deployed by hand with scripts/deploy_assets.sh after
a rebuild. This folder on its own is also a complete site (handy to test locally).

Needs viz/data/ (viewer_export, rq1_export), trailer frames and film keyframes. Sheets already built are
kept, so a rerun only does what's missing. player_box.py reads the trailer sheets, so on a fresh build run
site_build, then player_box, then site_build again (quick) to put `player` into the page data.

  python -m trailercut.site_build [--out site] [--limit N] [--workers 8]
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
from . import site_code
import numpy as np

from .paths import CACHE, CLIP, FEATURES, IDS_DIR, ROOT, TRAILERS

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
        if p is None:
            continue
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


def match_stills(imdb_id, shots):
    """For each trailer shot, which of its matched film shot's 3 stills looks most like it (CLIP), or None."""
    try:
        f, t = np.load(CLIP / "film" / f"{imdb_id}.npy"), np.load(CLIP / "trailer" / f"{imdb_id}.npy")
    except FileNotFoundError:
        return [1 if s[2] else None for s in shots]
    ks = []
    for i, s in enumerate(shots):
        if not s[2] or i >= len(t) or s[3] >= len(f):
            ks.append(None)
            continue
        sim = f[s[3]].astype(np.float32) @ t[i].astype(np.float32).T
        ks.append(int(sim.max(1).argmax()))
    return ks


def build_one(job):
    imdb_id, n_t, n_f, shots, thumbs = job
    out = {}
    mk = match_stills(imdb_id, shots)
    t_file, f_file = thumbs / f"{imdb_id}_t.webp", thumbs / f"{imdb_id}_f.webp"
    tw, fw = round(H * 16 / 9), film_width(imdb_id)
    t_paths = [CACHE / "trailer_frames" / imdb_id / f"shot_{i:04d}_img_1.jpg" for i in range(n_t)]
    f_paths = [mn.keyframe_paths(imdb_id, i)[1] for i in range(n_f)]
    m_file = thumbs / f"{imdb_id}_m.webp"
    m_paths = [mn.keyframe_paths(imdb_id, s[3])[k] if k is not None else None for s, k in zip(shots, mk)]
    for key, file, paths, w in [("t", t_file, t_paths, tw), ("f", f_file, f_paths, fw), ("m", m_file, m_paths, fw)]:
        if file.exists():
            with Image.open(file) as im:
                cols, rows = im.size[0] // w, im.size[1] // H
        else:
            cols, rows = sheet(paths, file, w)
        out[key] = dict(file=file.name, cols=cols, rows=rows, w=w, h=H)
    return imdb_id, out, mk


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="site")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--workers", type=int, default=8)
    a = ap.parse_args()
    out = (ROOT / a.out).resolve()
    thumbs = out / "thumbs"
    (out / "data").mkdir(parents=True, exist_ok=True)
    thumbs.mkdir(exist_ok=True)

    # the pages, scripts, styles, _redirects and the RQ2 table, with everything else in this same folder
    site_code.build(out, assets="")
    # pages from before the redesign, and scripts from before they moved into js/
    for old in ["rq1.html", "rq2", "trailerView.js", "trailerScope.js", "ytmedia.js"]:
        p = out / old
        shutil.rmtree(p) if p.is_dir() else p.unlink(missing_ok=True)
    for f in ["index.json", "rq1.json"]:
        shutil.copy(VIZ / "data" / f, out / "data" / f)

    yt = dict(pd.read_csv(IDS_DIR / "trailer_status.csv", dtype=str)[["imdb_id", "youtube_id"]].values)
    # the picture's shape and box inside each trailer's video (player_box.py), so the player can drop baked-in bars
    pbox = FEATURES / "player_box.json"
    players = json.loads(pbox.read_text()) if pbox.exists() else {}
    ids = [d["id"] for d in json.loads((VIZ / "data" / "index.json").read_text())]
    ids = ids[: a.limit] if a.limit else ids
    docs = {i: json.loads((VIZ / "data" / f"{i}.json").read_text()) for i in ids}
    jobs = [(i, len(docs[i]["shots"]), docs[i]["film"]["n"], docs[i]["shots"], thumbs) for i in ids]
    with Pool(a.workers) as pool:
        for imdb_id, sheets, mk in tqdm(pool.imap_unordered(build_one, jobs), total=len(jobs), desc="sheets"):
            d = docs[imdb_id]
            d["mk"] = mk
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
