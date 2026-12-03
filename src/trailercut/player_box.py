"""Where the picture sits inside each trailer's video, so the Trailer View can show the picture without black bars.

Many YouTube trailers have bars baked in (a 2.39:1 film inside a 16:9 or 4:3 video), and the page's player
box added more around them. For each trailer this stores the video's display shape (ffprobe: width,
height and pixel aspect) and the picture's box inside the frame as fractions. The box comes from the
trailer's thumbnail sheet (site/thumbs/{id}_t.webp, one tile per trailer shot): real bars stay black in
every shot, dark scenes don't, so it uses the per-pixel max over the tiles, like embed.bar_box.

Output data/features/player_box.json: {imdb_id: {"aspect": w/h, "box": [x0, y0, x1, y1]}} (small, committed);
site_build puts it in each trailer's page data as "player".

  python -m trailercut.player_box
"""
import json
import subprocess
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image
from tqdm import tqdm

from .paths import FEATURES, ROOT, TRAILERS

OUT = FEATURES / "player_box.json"
THUMBS = ROOT / "site" / "thumbs"
TILE_W, TILE_H = 192, 108   # site_build's trailer tiles (16:9 whatever the video's shape; fractions still hold)
EMPTY = np.array([225, 224, 217])   # site_build's fill for a missing frame


def video_aspect(path):
    """Display aspect of the video: width / height times the pixel aspect."""
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                        "stream=width,height,sample_aspect_ratio", "-of", "json", str(path)],
                       capture_output=True, text=True)
    s = json.loads(r.stdout or "{}").get("streams", [{}])[0]
    if not s.get("width"):
        return None
    sar = s.get("sample_aspect_ratio", "1:1")
    num, den = (int(v) for v in sar.split(":")) if ":" in sar and sar != "0:1" else (1, 1)
    return s["width"] / s["height"] * (num / den if den else 1)


def picture_box(sheet, n, thresh=20, min_keep=0.3):
    """Picture box as fractions of the frame, from the per-pixel max over the trailer's tiles."""
    im = np.asarray(Image.open(sheet).convert("RGB")).astype(np.float32)
    cols = im.shape[1] // TILE_W
    tiles = []
    for k in range(n):
        r, c = divmod(k, cols)
        t = im[r * TILE_H:(r + 1) * TILE_H, c * TILE_W:(c + 1) * TILE_W]
        if t.shape[:2] != (TILE_H, TILE_W) or np.abs(t - EMPTY).max() < 12:
            continue   # missing frame
        tiles.append(t.mean(2))
    if not tiles:
        return None
    g = np.max(tiles, axis=0)
    rows, cols_ = np.where(g.mean(1) > thresh)[0], np.where(g.mean(0) > thresh)[0]
    if len(rows) == 0 or len(cols_) == 0:
        return None
    x0, y0, x1, y1 = cols_[0] / TILE_W, rows[0] / TILE_H, (cols_[-1] + 1) / TILE_W, (rows[-1] + 1) / TILE_H
    if (x1 - x0) * (y1 - y0) < min_keep:
        return None
    return [round(v, 4) for v in (x0, y0, x1, y1)]


def one(imdb_id):
    vids = sorted(TRAILERS.glob(f"{imdb_id}.*"))
    page = json.loads((ROOT / "viz" / "data" / f"{imdb_id}.json").read_text())
    sheet = THUMBS / f"{imdb_id}_t.webp"
    aspect = video_aspect(vids[0]) if vids else None
    box = picture_box(sheet, len(page["shots"])) if sheet.exists() else None
    return imdb_id, (dict(aspect=round(aspect, 4), box=box or [0, 0, 1, 1]) if aspect else None)


def main():
    ids = [d["id"] for d in json.loads((ROOT / "viz" / "data" / "index.json").read_text())]
    with ThreadPoolExecutor(8) as ex:
        out = {i: v for i, v in tqdm(ex.map(one, ids), total=len(ids)) if v}
    OUT.write_text(json.dumps(out, separators=(",", ":")))
    boxed = sum(v["box"] != [0, 0, 1, 1] for v in out.values())
    print(f"-> {OUT}: {len(out)} of {len(ids)} trailers, {boxed} with bars baked in")


if __name__ == "__main__":
    main()
