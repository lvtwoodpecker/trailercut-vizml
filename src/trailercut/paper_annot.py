"""Annotated versions of the paper's screenshot figures: the site screenshot placed with imshow, lettered callouts on
top (dark badges with white letters, thin leaders only where a badge can't sit on its target), and the caption in
paper/figs/ANNOT_CAPTIONS.md explains each letter.

All callout positions live in FIGS below, in pixels of the source PNG (after its crop, if it has one; a composed
figure uses the composed canvas). A badge with x=None sits in the left gutter, level with its row.

  .venv/bin/python -m trailercut.paper_annot                 (writes paper/figs/<name>-annot.pdf)
  .venv/bin/python -m trailercut.paper_annot --preview DIR   (also writes 300 dpi PNGs to DIR)
  .venv/bin/python -m trailercut.paper_annot ts-map          (one figure)

Inputs: the screenshots in paper/figs. tv-order-col.png and tv-compare-col.png are re-shoots of the Trailer View tabs
at a narrower window (560 and 680 px) so their text prints larger at one column. No film frames in any input.
"""
import argparse
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
FIGS_DIR = ROOT / "paper" / "figs"
ONE, TWO = 3.5, 7.16          # column and page width, inches
INK = "#1f1f1f"               # badges and leaders; not a data color
BG = (238, 234, 230)          # the site's light-theme page color, for composed canvases
BADGE_PT = 9.5                # badge diameter, points
LETTER_PT = 7
LEADER_PT = 0.6

plt.rcParams.update({"font.family": ["Arial", "Helvetica", "DejaVu Sans"], "pdf.fonttype": 42, "ps.fonttype": 42})


def C(letter, x, y, to=None, bracket=None):
    return dict(letter=letter, x=x, y=y, to=to, bracket=bracket)


FIGS = {
    "tv-alignment": dict(
        src="tv-alignment.png", width=TWO, gutter=0.17, top=0.04,
        callouts=[
            C("A", None, 95),                       # trailer strip
            C("B", None, 535),                      # film barcode
            C("C", 118, 262, to=(232, 214)),        # selected shot: boxes and bold curve
            C("D", 142, 14),                        # unmatched title card, no curve
            C("E", None, 470),                      # orange ticks
            C("F", 138, 352, to=(240, 386)),        # late shots curving back to the film's opening
        ]),
    "tv-sound": dict(
        src="tv-sound.png", width=TWO, crop=(0, 0, 3006, 962), gutter=0.17,
        callouts=[
            C("A", None, 152),                      # loudness
            C("B", None, 430),                      # dialogue sentiment
            C("C", None, 611),                      # picture mood
            C("D", None, 740),                      # music mood
            C("E", 2281, 515),                      # one negative line where the picture turns dark
            C("F", 522, 72, to=(467, 72)),          # playhead
        ]),
    "tv-order": dict(
        src="tv-order-col.png", width=ONE,
        callouts=[
            C("A", 238, 383, to=(176, 428)),        # selected shot: the trailer opens mid-film
            C("B", 196, 648, to=(262, 709)),        # diagonal: film order
            C("C", 1148, 768),                      # end of trailer back to the film's opening
            C("D", 522, 738),                       # flat run: several shots from one stretch
        ]),
    "tv-compare": dict(
        src="tv-compare-col.png", width=ONE,
        compose=dict(size=(1746, 1713), pieces=[
            ((0, 0, 1746, 900), (0, 0)),            # order vs average position, all trailers
            ((0, 1060, 1746, 1410), (0, 935)),      # first-quarter histogram
            ((0, 1530, 1746, 1923), (0, 1320)),     # last-quarter histogram
        ]),
        callouts=[
            C("A", 1508, 300, to=(1435, 457)),      # this trailer
            C("B", 1250, 232, to=(1250, 330)),      # the crowd
            C("C", 420, 958),                       # first quarter
            C("D", 420, 1347),                      # last quarter
        ]),
    "ts-map": dict(
        src="ts-map.png", width=ONE, crop=(240, 40, 2060, 1244),
        legend=dict(x=400, y=112, dy=58, items=[("#478fb1", "Light-hearted (473)"), ("#ce5f66", "Intense (607)")]),
        callouts=[
            C("A", 425, 630),                       # light-hearted side
            C("B", 1960, 720),                      # intense side
            C("C", 937, 815),                       # the mixed middle
            C("D", 720, 1000),                      # light-hearted lobe under the intense side
        ]),
    "ts-profile": dict(
        src="ts-profile.png", width=ONE, gutter=0.2,
        compose=dict(size=(1480, 452), pieces=[
            ((0, 8, 300, 105), (0, 0)),             # name and count
            ((320, 8, 1430, 105), (360, 0)),        # three stats vs the average trailer
            ((0, 122, 530, 160), (0, 128)),         # "Styles these trailers have on the other maps"
            ((1610, 30, 2252, 92), (838, 116)),     # Compare tabs
            ((0, 165, 1346, 290), (0, 185)),        # cards: pacing, sound, story
            ((1359, 165, 2252, 290), (0, 322)),     # cards: visuals, dialogue
        ]),
        callouts=[
            C("A", None, 46),
            C("B", 330, 52),
            C("C", 800, 146),
            C("D", None, 315, bracket=(188, 444)),
        ]),
    "tv-ui": dict(
        src="tv-ui.png", width=TWO, crop=(0, 0, 2880, 1745),
        callouts=[
            C("A", 1548, 165),                      # film, genres, model summary
            C("B", 131, 619),                       # trailer player, synced to the charts
            C("C", 1502, 619),                      # matched film shot
            C("D", 1372, 1014),                     # chart tabs
            C("E", 860, 1300, to=(773, 1192)),      # playing shot, boxed on both strips
            C("F", 150, 1547),                      # film barcode with used shots ticked
        ]),
}


def load(spec):
    im = Image.open(FIGS_DIR / spec["src"]).convert("RGB")
    if "crop" in spec:
        x0, y0, x1, y1 = spec["crop"]
        im = im.crop(spec["crop"])
        shift = lambda x, y: (None if x is None else x - x0, y - y0)
    else:
        shift = lambda x, y: (x, y)
    if "compose" in spec:
        canvas = Image.new("RGB", spec["compose"]["size"], BG)
        for box, at in spec["compose"]["pieces"]:
            canvas.paste(im.crop(box), at)
        im = canvas
    return np.asarray(im), shift


def badge(ax, x, y, letter):
    ax.plot([x], [y], "o", ms=BADGE_PT, mfc=INK, mec="white", mew=0.6, zorder=5)
    ax.text(x, y, letter, ha="center", va="center_baseline", fontsize=LETTER_PT, fontweight="bold", color="white", zorder=6)


def draw(name, spec, preview=None):
    img, shift = load(spec)
    H, W = img.shape[:2]
    width, gutter, top = spec["width"], spec.get("gutter", 0.0), spec.get("top", 0.0)
    ppi = W / (width - gutter)                       # image pixels per printed inch
    gl, gt = gutter * ppi, top * ppi
    height = (H + gt) / ppi
    fig = plt.figure(figsize=(width, height))
    ax = fig.add_axes([0, 0, 1, 1])
    ax.imshow(img, extent=(0, W, H, 0), interpolation="none")
    ax.set_xlim(-gl, W)
    ax.set_ylim(H, -gt)
    ax.axis("off")

    if "legend" in spec:
        lg = spec["legend"]
        lx, ly = shift(lg["x"], lg["y"])
        for i, (col, label) in enumerate(lg["items"]):
            yy = ly + i * lg["dy"]
            ax.plot([lx], [yy], "o", ms=5, mfc=col, mec="white", mew=0.4, zorder=5)
            ax.text(lx + 0.07 * ppi, yy, label, ha="left", va="center", fontsize=7, color=INK, zorder=5)

    for c in spec["callouts"]:
        x, y = shift(c["x"], c["y"])
        if x is None:
            x = -gl / 2
        if c["to"]:
            tx, ty = shift(*c["to"])
            ax.annotate("", xy=(tx, ty), xytext=(x, y), zorder=4,
                        arrowprops=dict(arrowstyle="-", lw=LEADER_PT, color=INK, shrinkA=BADGE_PT / 2, shrinkB=0))
            ax.plot([tx], [ty], "o", ms=1.8, color=INK, zorder=4)
        if c["bracket"]:
            b0, b1 = (shift(0, v)[1] for v in c["bracket"])
            bx, tick = -0.04 * ppi, 0.03 * ppi
            ax.plot([bx + tick, bx, bx, bx + tick], [b0, b0, b1, b1], color=INK, lw=LEADER_PT, zorder=4,
                    solid_joinstyle="miter")
        badge(ax, x, y, c["letter"])

    out = FIGS_DIR / f"{name}-annot.pdf"
    fig.savefig(out, dpi=600)
    if preview:
        fig.savefig(Path(preview) / f"{name}-annot.png", dpi=300)
    plt.close(fig)
    print(f"wrote {out}  ({width:.2f} x {height:.2f} in)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("names", nargs="*", default=list(FIGS))
    ap.add_argument("--preview", help="also write 300 dpi PNGs here")
    a = ap.parse_args()
    if a.preview:
        Path(a.preview).mkdir(parents=True, exist_ok=True)
    for n in a.names:
        draw(n, FIGS[n], a.preview)


if __name__ == "__main__":
    main()
