"""Figure 1 of the paper: six shots of the Jurassic Park trailer above the film shots they were cut from, linked by
curves over the trailer's shot strip and the film's barcode, plus three headline numbers across all trailers.
Layout after Fig. 1 of "Beyond Visual Boundaries: Rethinking Scene Segmentation for Movie RAG" (NeurIPS 2026).

Reads viz/data/tt0107290.json, the trailer video (data/trailers) and MovieNet frames (data/movienet/frames).
Card matches (logos, title and credit cards matched to the film's credits, found by eye) are left out.

  .venv/bin/python -m trailercut.paper_teaser        (writes paper/figs/teaser.pdf)
"""
import json
import subprocess
import tempfile
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.patches import Rectangle
from matplotlib.path import Path as MPath
from matplotlib.patches import PathPatch
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
FILM = "tt0107290"
CARDS = {3, 54, 93, 94, 95, 96, 97, 98}
PICK = [5, 11, 35, 61, 78, 85]
INK, MUTED, BLUE, ORANGE, FAINT = "#1f1f1f", "#6f6d68", "#2a7fa8", "#d98326", "#c9c6bf"
W, H = 7.16, 2.55
plt.rcParams.update({"font.family": ["Arial", "Helvetica", "DejaVu Sans"], "pdf.fonttype": 42, "font.size": 7})


def trailer_frame(t, tmp):
    out = Path(tmp) / f"{t:.2f}.jpg"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(t), "-i", str(ROOT / "data/trailers" / f"{FILM}.mp4"),
                    "-frames:v", "1", str(out)], check=True)
    return np.asarray(Image.open(out).convert("RGB"))


def film_frame(i):
    return np.asarray(Image.open(ROOT / "data/movienet/frames" / FILM / f"shot_{i:04d}_img_1.jpg").convert("RGB"))


def curve(ax, x0, y0, x1, y1, **kw):
    ym = (y0 + y1) / 2
    p = MPath([(x0, y0), (x0, ym), (x1, ym), (x1, y1)], [MPath.MOVETO, MPath.CURVE4, MPath.CURVE4, MPath.CURVE4])
    ax.add_patch(PathPatch(p, fill=False, **kw))


def main():
    d = json.load(open(ROOT / "viz/data" / f"{FILM}.json"))
    shots, film = d["shots"], d["film"]
    dur, pos = d["duration"], film["story_pos"]
    real = [(i, s) for i, s in enumerate(shots) if s[2] and i not in CARDS]

    fig = plt.figure(figsize=(W, H))
    L = 5.35 / W                                   # main panel width, as a fraction
    ax = fig.add_axes([0.0, 0.0, L, 1.0]); ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.axis("off")
    x0, x1 = 0.075, 0.985                          # strip extent
    yT, yF = 0.585, 0.345                          # trailer strip bottom, film strip top
    hS = 0.05
    tx = lambda t: x0 + (x1 - x0) * t / dur
    fx = lambda p: x0 + (x1 - x0) * p

    for s, c in zip(shots, d["shot_colors"]):
        ax.add_patch(Rectangle((tx(s[0]), yT), tx(s[1]) - tx(s[0]), hS, color=c, lw=0))
    n = film["n"]
    for k, c in enumerate(film["color"]):
        a = fx(film["start"][k]); b = fx(film["end"][k])
        ax.add_patch(Rectangle((a, yF - hS), max(b - a, 0.0006), hS, color=c, lw=0))
    used = sorted({s[3] for _, s in real})
    for f in used:
        ax.plot([fx(pos[f])] * 2, [yF + 0.006, yF + 0.026], color=ORANGE, lw=0.6, solid_capstyle="butt")
    for i, s in real:
        if i not in PICK:
            curve(ax, tx((s[0] + s[1]) / 2), yT - 0.004, fx(pos[s[3]]), yF + 0.03, color=FAINT, lw=0.35)

    fw, gap = 0.142, (x1 - x0 - 6 * 0.142) / 5
    with tempfile.TemporaryDirectory() as tmp:
        for k, i in enumerate(sorted(PICK, key=lambda i: shots[i][0])):
            s = shots[i]; tm = (s[0] + s[1]) / 2
            img = trailer_frame(tm, tmp); h = fw * img.shape[0] / img.shape[1] * (W * L) / H
            left = x0 + k * (fw + gap)
            ax.imshow(img, extent=(left, left + fw, 0.715, 0.715 + h), aspect="auto", zorder=3)
            ax.add_patch(Rectangle((left, 0.715), fw, h, fill=False, ec=BLUE, lw=0.8, zorder=4))
            ax.text(left, 0.715 + h + 0.015, f"{int(tm // 60)}:{int(tm % 60):02d}", color=INK, fontsize=6.5, va="bottom")
            ax.plot([left + fw / 2, tx(tm)], [0.715, yT + hS], color=BLUE, lw=0.6, zorder=2)
        order = sorted(PICK, key=lambda i: pos[shots[i][3]])
        for k, i in enumerate(order):
            f = shots[i][3]; img = film_frame(f); h = fw * img.shape[0] / img.shape[1] * (W * L) / H
            left = x0 + k * (fw + gap); top = 0.245
            ax.imshow(img, extent=(left, left + fw, top - h, top), aspect="auto", zorder=3)
            ax.add_patch(Rectangle((left, top - h), fw, h, fill=False, ec=ORANGE, lw=0.8, zorder=4))
            ax.text(left, top - h - 0.015, f"{pos[f] * 100:.0f}%", color=INK, fontsize=6.5, va="top")
            ax.plot([left + fw / 2, fx(pos[f])], [top, yF - hS], color=ORANGE, lw=0.6, zorder=2)
        for i in PICK:
            s = shots[i]
            curve(ax, tx((s[0] + s[1]) / 2), yT - 0.004, fx(pos[s[3]]), yF + 0.03, color=BLUE, lw=1.1, zorder=2)

    ax.text(x0 - 0.008, yT + hS / 2, "trailer", ha="right", va="center", color=MUTED, fontsize=6.5)
    ax.text(x0 - 0.008, yF - hS / 2, "film", ha="right", va="center", color=MUTED, fontsize=6.5)

    r = fig.add_axes([L + 0.012, 0.08, 1 - L - 0.016, 0.84]); r.set_xlim(0, 1); r.set_ylim(0, 1); r.axis("off")
    r.add_patch(Rectangle((0, 0), 1, 1, fc="#f3f1ed", ec="none"))
    r.text(0.08, 0.92, "Across 1,080 trailers", fontsize=7.5, fontweight="bold", color=INK, va="top")
    rows = [("1.5×", "pick rate of shots from the\nfilm's first 5%, vs average"),
            ("+52%", "long shots, against\nthe average shot"),
            ("15.0%", "of the model's picks made\nthe trailer (random: 5.4%)")]
    for k, (big, small) in enumerate(rows):
        y = 0.74 - k * 0.255
        r.text(0.08, y, big, fontsize=13, fontweight="bold", color=BLUE, va="center")
        r.text(0.08, y - 0.085, small, fontsize=6.3, color=MUTED, va="top", linespacing=1.15)

    out = ROOT / "paper/figs/teaser.pdf"
    out.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out); fig.savefig(out.with_suffix(".png"), dpi=200)
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
