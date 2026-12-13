"""Figure 1 of the paper: six shots of the Jurassic Park trailer, in trailer order, above the film shots they were cut
from, in film order, each pair joined by a curve. Layout after Fig. 1 of "Beyond Visual Boundaries: Rethinking Scene
Segmentation for Movie RAG" (NeurIPS 2026). Set in Poppins, the site's font, fetched into data/cache/fonts.

Reads viz/data/tt0107290.json, the trailer video (data/trailers) and MovieNet frames (data/movienet/frames).

  .venv/bin/python -m trailercut.paper_teaser        (writes paper/figs/teaser.pdf)
"""
import json
import subprocess
import tempfile
import urllib.request
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib import font_manager
from matplotlib.patches import PathPatch
from matplotlib.path import Path as MPath
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
FONTS = ROOT / "data/cache/fonts"
FILM = "tt0107290"
PICK = [5, 11, 35, 61, 78, 85]
INK, MUTED, LINE = "#0b0b0b", "#6f6d68", "#2a7fa8"
W, LABEL, GAP = 7.16, 0.62, 0.07
FW = (W - LABEL - 5 * GAP) / 6
FH = FW * 9 / 16
ROW_GAP, TOP, BOTTOM = 0.46, 0.2, 0.2
H = TOP + FH + ROW_GAP + FH + BOTTOM


def poppins():
    FONTS.mkdir(parents=True, exist_ok=True)
    for w in ("Regular", "Medium"):
        f = FONTS / f"Poppins-{w}.ttf"
        if not f.exists():
            urllib.request.urlretrieve(f"https://raw.githubusercontent.com/google/fonts/main/ofl/poppins/Poppins-{w}.ttf", f)
        font_manager.fontManager.addfont(str(f))
    plt.rcParams.update({"font.family": "Poppins", "pdf.fonttype": 42})


def crop169(a):
    h, w = a.shape[:2]
    if w / h > 16 / 9:
        nw = int(h * 16 / 9); x = (w - nw) // 2; return a[:, x:x + nw]
    nh = int(w * 9 / 16); y = (h - nh) // 2; return a[y:y + nh]


def trailer_frame(t, tmp):
    out = Path(tmp) / f"{t:.2f}.jpg"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(t), "-i", str(ROOT / "data/trailers" / f"{FILM}.mp4"),
                    "-frames:v", "1", str(out)], check=True)
    return crop169(np.asarray(Image.open(out).convert("RGB")))


def film_frame(i):
    return crop169(np.asarray(Image.open(ROOT / "data/movienet/frames" / FILM / f"shot_{i:04d}_img_1.jpg").convert("RGB")))


def main():
    poppins()
    d = json.load(open(ROOT / "viz/data" / f"{FILM}.json"))
    shots, pos = d["shots"], d["film"]["story_pos"]
    top = sorted(PICK, key=lambda i: shots[i][0])
    bottom = sorted(PICK, key=lambda i: pos[shots[i][3]])

    fig = plt.figure(figsize=(W, H))
    ax = fig.add_axes([0, 0, 1, 1]); ax.set_xlim(0, W); ax.set_ylim(H, 0); ax.axis("off")
    yT, yF = TOP, TOP + FH + ROW_GAP
    left = lambda k: LABEL + k * (FW + GAP)

    with tempfile.TemporaryDirectory() as tmp:
        for k, i in enumerate(top):
            t = (shots[i][0] + shots[i][1]) / 2
            ax.imshow(trailer_frame(t, tmp), extent=(left(k), left(k) + FW, yT + FH, yT), aspect="auto")
            ax.text(left(k), yT - 0.05, f"{int(t // 60)}:{int(t % 60):02d}", fontsize=6.5, color=MUTED, va="bottom")
    for k, i in enumerate(bottom):
        f = shots[i][3]
        ax.imshow(film_frame(f), extent=(left(k), left(k) + FW, yF + FH, yF), aspect="auto")
        ax.text(left(k), yF + FH + 0.05, f"{pos[f] * 100:.0f}%", fontsize=6.5, color=MUTED, va="top")

    for i in PICK:
        a, b = top.index(i), bottom.index(i)
        x0, y0 = left(a) + FW / 2, yT + FH + 0.03
        x1, y1 = left(b) + FW / 2, yF - 0.03
        m = (y0 + y1) / 2
        ax.add_patch(PathPatch(MPath([(x0, y0), (x0, m), (x1, m), (x1, y1)], [1, 4, 4, 4]),
                               fill=False, ec=LINE, lw=1.0, capstyle="round"))

    for y, name, sub in ((yT, "Trailer", "time in\nthe trailer"), (yF, "Film", "position in\nthe film")):
        ax.text(0.0, y + 0.02, name, fontsize=8, fontweight="medium", color=INK, va="top")
        ax.text(0.0, y + 0.2, sub, fontsize=6, color=MUTED, va="top", linespacing=1.2)

    out = ROOT / "paper/figs/teaser.pdf"
    out.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out); fig.savefig(out.with_suffix(".png"), dpi=200)
    print(f"wrote {out}  ({W} x {H:.2f} in)")


if __name__ == "__main__":
    main()
