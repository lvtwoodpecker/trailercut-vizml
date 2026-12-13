"""Figures for the paper (IEEE VIS, TVCG template), redrawn at print size from the same data as the site and the
deck: rq1.json (the Findings page), model_preds / model_shap, clusters.csv, the alignment tables and
genre_compare.csv. Colors come from the site's light theme (viz/styles/base.css).

  .venv/bin/python -m trailercut.paper_figs        (writes paper/figs/*.pdf)
"""
import json
import re
import textwrap
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from matplotlib.lines import Line2D
from matplotlib.patches import Patch, Rectangle
from matplotlib.transforms import blended_transform_factory
from scipy.interpolate import PchipInterpolator

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "paper" / "figs"
FEAT = ROOT / "data" / "features"
ONE, TWO = 3.5, 7.16   # column widths, inches


def theme():
    css = (ROOT / "viz/styles/base.css").read_text()
    block = re.search(r":root\s*\{(.*?)\n\}", css, re.S).group(1)
    return dict(re.findall(r"--([\w-]+):\s*(#[0-9a-fA-F]{6})", block))


T = theme()
POS, NEG, INK, INK2, MUTED, GRID, AXIS = (T[k] for k in ("pos", "neg", "ink", "ink-2", "muted", "grid", "axis"))
BG = "#ffffff"
SOFT = "#c9c3bc"   # the deck's grey for unmatched bins and the IMDb bars
MOODS = {k: T[f"mood-{k}"] for k in ("scary", "angry", "sad", "tender", "happy", "funny")}
MOOD_ORDER = ["angry", "happy", "sad", "scary", "tender", "funny"]   # findings.js MOOD_ORDER
MINUS = "−"

plt.rcParams.update({
    "font.family": ["Arial", "Helvetica", "DejaVu Sans"], "font.size": 7,
    "axes.titlesize": 8, "axes.titleweight": "bold", "axes.titlecolor": INK, "axes.labelsize": 7,
    "xtick.labelsize": 7, "ytick.labelsize": 7, "legend.fontsize": 7,
    "axes.edgecolor": AXIS, "axes.linewidth": 0.6, "axes.labelcolor": MUTED, "axes.labelpad": 2,
    "xtick.color": AXIS, "ytick.color": AXIS, "xtick.labelcolor": MUTED, "ytick.labelcolor": MUTED,
    "xtick.major.width": 0.6, "ytick.major.width": 0.6, "xtick.major.size": 2.5, "ytick.major.size": 2.5,
    "xtick.major.pad": 1.5, "ytick.major.pad": 1.5,
    "axes.spines.top": False, "axes.spines.right": False, "axes.grid": False,
    "figure.facecolor": BG, "axes.facecolor": BG, "savefig.facecolor": BG,
    "pdf.fonttype": 42, "ps.fonttype": 42, "axes.unicode_minus": True,
    "figure.constrained_layout.h_pad": 0.02, "figure.constrained_layout.w_pad": 0.02,
})


def save(fig, name):
    fig.savefig(OUT / name)
    plt.close(fig)
    print("wrote", OUT / name)


def ci_color(l, lo=None, hi=None):
    lo = l if lo is None else lo
    hi = l if hi is None else hi
    return POS if lo > 1 else NEG if hi < 1 else MUTED


def times(l):   # findings.js times(): 1.47 -> "+47%"
    d = round((l - 1) * 100)
    return "average" if d == 0 else f"+{d}%" if d > 0 else f"{MINUS}{-d}%"


def xm(l):      # findings.js xm(): two significant digits, "1.1x", "1x", "0.71x"
    return f"{l:.2g}x"


def ytitle(ax, text, dx=0, ha="left"):
    """the site's y title: level, above the plot"""
    ax.annotate(text, xy=(0, 1), xycoords="axes fraction", xytext=(dx, 4), textcoords="offset points",
                ha=ha, va="bottom", color=MUTED, fontsize=7)


def hgrid(ax, ticks, ref=None, **kw):
    for t in ticks:
        if t == ref:
            ax.axhline(t, color=MUTED, lw=0.6, ls=(0, (3, 3)), zorder=1, **kw)
        else:
            ax.axhline(t, color=GRID, lw=0.5, zorder=0, **kw)


def vgrid(ax, ticks, ref=None):
    for t in ticks:
        if t == ref:
            ax.axvline(t, color=MUTED, lw=0.6, ls=(0, (3, 3)), zorder=1)
        else:
            ax.axvline(t, color=GRID, lw=0.5, zorder=0)


# d3's tick and nice logic, so the decade axes land on the same numbers as the site
def _incr(a, b, count):
    step = (b - a) / count
    p = np.floor(np.log10(step))
    e = step / 10 ** p
    f = 10 if e >= np.sqrt(50) else 5 if e >= np.sqrt(10) else 2 if e >= np.sqrt(2) else 1
    return f * 10 ** p


def d3_nice(a, b, count=10):
    for _ in range(10):
        s = _incr(a, b, count)
        na, nb = np.floor(a / s) * s, np.ceil(b / s) * s
        if (na, nb) == (a, b):
            break
        a, b = na, nb
    return a, b


def d3_ticks(a, b, count):
    s = _incr(a, b, count)
    return np.arange(np.ceil(a / s - 1e-9), np.floor(b / s + 1e-9) + 1) * s + 0.0


rq1 = json.load(open(ROOT / "site/data/rq1.json"))
FJS = (ROOT / "viz/js/findings.js").read_text()


# ---- fd-models: share of the model's picks that made the trailer, by model inputs ----
def fig_models():
    names = {"random": "random picks", "position_only": "where in the film", "length_only": "shot length",
             "clip_only": "look of the shot", "readable": "tagged features", "full": "everything"}
    pub = float(re.search(r"const PUB = ([\d.]+)", FJS).group(1))   # the site's published-models reference line
    M = [m for m in rq1["models"] if m["name"] in names]
    fig, ax = plt.subplots(figsize=(ONE, 1.85), layout="constrained")
    y = np.arange(len(M))[::-1]
    top = max(0.2, max(m["prec"] for m in M) * 1.1)
    xt = d3_ticks(0, top, 4)
    vgrid(ax, xt[1:])
    for yi, m in zip(y, M):
        ax.barh(yi, m["prec"], height=0.66, color=POS, alpha=0.35 if m["name"] == "random" else 1, lw=0, zorder=2)
        ax.text(m["prec"] + 0.003, yi, f"{m['prec'] * 100:.1f}%", va="center", ha="left", color=INK, fontsize=7)
    ax.plot([pub, pub], [-0.5, len(M) - 0.3], color=INK, alpha=0.55, lw=0.8, ls=(0, (3, 2)), zorder=3, clip_on=False)
    # centered on the line unless it would run off the right edge (as on the site)
    ax.annotate(f"other published models: about {pub:.0%}", xy=(1, 1), xycoords="axes fraction", xytext=(0, 4),
                textcoords="offset points", ha="right", va="bottom", color=MUTED, fontsize=7)
    ax.set_yticks(y, [names[m["name"]] for m in M], color=INK)
    ax.tick_params(axis="y", length=0, labelcolor=INK)
    ax.set_ylim(-0.5, len(M) - 0.5)
    ax.set_xlim(0, xt[-1])
    ax.set_xticks(xt, [f"{t:.0%}" for t in xt])
    ax.set_xlabel("share of picks that made the trailer")
    ytitle(ax, "model inputs", dx=-4, ha="right")
    ax.spines["left"].set_bounds(-0.5, len(M) - 0.5)
    save(fig, "fd-models.pdf")


# ---- fd-dots: four dot plots on one log lift scale (0.6x to 1.7x) ----
LIFT, TICKS = (0.6, 1.7), [0.75, 1, 1.5]
ROWS_MAX = 5


def dot_panel(sf, title, rows, ytl, val, tick):
    sf.suptitle(title, x=0.02, ha="left", fontsize=8, fontweight="bold", color=INK)
    n = len(rows)
    # every panel keeps the same row height: a shorter list leaves room under its axis, as the site's cards do
    ax, pad = sf.subplots(2, 1, height_ratios=[n, ROWS_MAX - n + 1e-6], gridspec_kw={"hspace": 0})
    pad.axis("off")
    y = -np.arange(n)
    ax.set_xscale("log")
    ax.set_xlim(*LIFT)
    vgrid(ax, TICKS, ref=1)
    for yi, r in zip(y, rows):
        c = ci_color(r["lift"], r.get("lo"), r.get("hi"))
        if r.get("lo") is not None:
            ax.plot([r["lo"], r["hi"]], [yi, yi], color=MUTED, lw=1.4, solid_capstyle="round", zorder=2)
        ax.scatter([r["lift"]], [yi], s=22, color=c, edgecolor=BG, linewidth=0.8, zorder=3)
        ax.text(1.04, yi, val(r["lift"]), transform=blended_transform_factory(ax.transAxes, ax.transData),
                ha="left", va="center", color=MUTED, fontsize=7)
    ax.set_ylim(-n + 0.4, 0.6)
    ax.set_yticks(y, [r["level"].replace("extreme ", "extreme\n") for r in rows])
    ax.tick_params(axis="y", length=0, labelcolor=INK)
    ax.spines["left"].set_visible(False)
    ax.minorticks_off()
    ax.set_xticks(TICKS, [tick(t) for t in TICKS])
    ax.set_xlabel("vs average")
    # the y title starts at the panel's left edge, so a long one doesn't widen the label column
    ax.annotate(ytl, xy=(0.02, 1), xycoords=(sf.transSubfigure, "axes fraction"), xytext=(0, 4),
                     textcoords="offset points", ha="left", va="bottom", color=MUTED, fontsize=7)
    return ax


def fig_dots():
    pct = lambda t: "avg" if t == 1 else times(t)
    xt = lambda t: "avg" if t == 1 else xm(t)
    star_lab = {"lead actor on screen": "lead actor", "a top-3 billed actor on screen": "top-3 cast", "anyone on screen": "any actor"}
    stars = [{"level": star_lab.get(r["level"], r["level"]), "lift": r["ratio"]} for r in rq1["stars"]["rows"]]
    fig = plt.figure(figsize=(TWO, 1.75), layout="constrained")
    # widths: each panel's label and value columns plus the same plot width, so the shared scale reads the same
    sfs = fig.subfigures(1, 4, wspace=0.05, width_ratios=[1.6, 1.7, 1.86, 1.75])
    # the site's rule: a chart whose labels already use % ("longest 20%") reads effects as 1.3x
    dot_panel(sfs[0], "Shot scale", rq1["scale"], "shot scale", times, pct)
    dot_panel(sfs[1], "Star Power", stars, "who's on screen", xm, xt)
    dot_panel(sfs[2], "Shot length, within its film", rq1["length"], "shot length", xm, xt)
    dot_panel(sfs[3], "Dialogue", rq1["dialogue"], "dialogue", times, pct)
    save(fig, "fd-dots.pdf")


# ---- fd-position: pick rate by position in the film, log y, with the 95% band ----
def fig_position():
    st = rq1["story"]
    x = np.array([d["level"] for d in st])
    l, lo, hi = (np.array([d[k] for d in st]) for k in ("lift", "lo", "hi"))
    xs = np.linspace(x[0], x[-1], 400)
    sm = lambda v: np.exp(PchipInterpolator(x, np.log(v))(xs))   # monotone curve in the log space it is drawn in
    fig, ax = plt.subplots(figsize=(ONE, 2.0), layout="constrained")
    yt = [0.5, 1, 1.5, 2]
    ax.set_yscale("log")
    ax.set_ylim(0.4, 2.5)
    hgrid(ax, yt, ref=1)
    ax.fill_between(xs, sm(lo), sm(hi), color=POS, alpha=0.15, lw=0, zorder=2)
    ax.plot(xs, sm(l), color=POS, lw=1.2, zorder=3)
    ax.scatter(x, l, s=14, color=[ci_color(a, b, c) for a, b, c in zip(l, lo, hi)], edgecolor=BG, linewidth=0.7, zorder=4)
    ax.annotate("end credits", xy=(x[-1], l[-1]), xytext=(x[-1] - 0.04, l[-1] * 1.45), ha="right", va="bottom",
                fontsize=6.5, color=MUTED, arrowprops=dict(arrowstyle="-", color=MUTED, lw=0.5, shrinkA=1, shrinkB=3))
    ax.minorticks_off()
    ax.set_yticks(yt, ["average" if t == 1 else xm(t) for t in yt])
    ax.set_xlim(0, 1)
    xt = np.linspace(0, 1, 6)
    ax.set_xticks(xt, [f"{t:.0%}" for t in xt])
    ax.set_xlabel("position in the film")
    ax.set_ylabel("vs average (log scale)")
    save(fig, "fd-position.pdf")


# ---- fd-ebm: six EBM shape functions on one y scale (-25% to +75%), blue above average, red below ----
EBM_X = {"screaming": 'CLIP similarity: "screaming"', "laughing": 'CLIP similarity: "laughing"',
         "crying": 'CLIP similarity: "crying"', "shot length": "seconds",
         "dialogue tone": f"VADER dialogue sentiment\n({MINUS}1: negative, 1: positive)",
         "visual change": "CLIP distance: early vs late frame"}


def ebm_trim(c, Y):
    """findings.js ebm(): shot length to 15 s, visual change to 0.5, screaming to its stretch from -25% to +60%"""
    CAP = {"shot length": 15, "visual change": 0.5}
    x, y = list(c["x"]), list(c["y"])
    cap, hard = CAP.get(c["name"]), c["name"] in CAP
    if c["name"] == "screaming":
        i0 = max(0, next((i for i, v in enumerate(y) if v >= Y[0]), -1))
        i1 = next((i for i, v in enumerate(y) if i > i0 and v > 1.6), -1)
        if i1 > 0:
            cap = x[i1]
        x, y = x[i0:], y[i0:]
    if cap is None:
        return np.array(x), np.array(y)
    keep = [i for i in range(len(x)) if x[i] < cap or (hard and x[i] <= cap)]
    return np.array([x[i] for i in keep] + [cap]), np.array([y[i] for i in keep] + [y[keep[-1]]])


def fig_ebm():
    Y, yt = (0.75, 1.75), [0.75, 1, 1.25, 1.5, 1.75]
    fig, axes = plt.subplots(2, 3, figsize=(TWO, 3.05), layout="constrained", sharey=True, gridspec_kw={"wspace": 0.06})
    fig.get_layout_engine().set(w_pad=0.04)
    for k, (ax, c) in enumerate(zip(axes.flat, rq1["ebm"])):
        x, y = ebm_trim(c, Y)
        tone = c["name"] == "dialogue tone"
        if tone and x[-1] < 1:
            x, y = np.append(x, 1), np.append(y, y[-1])
        x0 = -1 if tone else min(0, x.min()) if c["name"] in ("shot length", "visual change") else x.min()
        x1 = 1 if tone else x.max()
        ax.set_xlim(x0, x1)
        ax.set_ylim(*Y)
        hgrid(ax, yt, ref=1)
        yc = np.clip(y, *Y)
        for base, col in ((1, POS), (-9, NEG)):   # one line, clipped above and below average
            ln, = ax.step(x, yc, where="post", color=col, lw=1.2, zorder=3)
            ln.set_clip_path(Rectangle((x0 - 10, base), x1 - x0 + 20, 10, transform=ax.transData))
        if y.max() > Y[1]:
            xi = x[y.argmax()]
            ax.text(xi, Y[1], f"↑ {times(y.max())}", ha="right" if xi > (x0 + x1) / 2 else "left", va="bottom", color=MUTED, fontsize=7)
        if y.min() < Y[0]:
            xi = x[y.argmin()]
            ax.text(xi, Y[0] + 0.02, f"↓ {times(y.min())}", ha="right" if xi > (x0 + x1) / 2 else "left", va="bottom", color=MUTED, fontsize=7)
        if c["concept"]:
            ax.set_xticks([x0, x1], ["less", "more"])
            ax.get_xticklabels()[0].set_ha("left"); ax.get_xticklabels()[1].set_ha("right")
        elif tone:
            ax.set_xticks([-1, -0.5, 0, 0.5, 1], [f"{MINUS}1", f"{MINUS}0.5", "0", "0.5", "1"])
        else:
            ax.set_xticks(d3_ticks(x0, x1, 4))
            ax.xaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(lambda v, _: f"{v:g}"))
        ax.set_xlabel(EBM_X.get(c["name"], c["name"]))
        ax.set_title(c["name"], loc="left", pad=4)
        if k % 3 == 0:
            ax.set_ylabel("odds vs average")
        ax.tick_params(axis="y", length=0 if k % 3 else 2.5)
    axes[0, 0].set_yticks(yt, [times(t) for t in yt])
    save(fig, "fd-ebm.pdf")


# ---- fd-decades: eight small multiples, decades on x, 95% band ----
DECADE_Y = {"cuts": "cuts per minute", "fast": "share of trailers", "ending": "share of a trailer's shots",
            "opening": "share of a trailer's shots", "music": "share of trailer time", "dark": "share of trailers",
            "boom": "share of trailers", "orchestra": "share of trailers"}


def fig_decades():
    S = rq1["decades"]
    decs = sorted({p["dec"] for s in S for p in s["pts"]})
    pos = {d: i for i, d in enumerate(decs)}
    fig, axes = plt.subplots(2, 4, figsize=(TWO, 3.15), layout="constrained")
    for ax, s in zip(axes.flat, S):
        P = s["pts"]
        x = [pos[p["dec"]] for p in P]
        top = d3_nice(0, max(p["hi"] for p in P) * 1.1)[1]
        yt = d3_ticks(0, top, 4)
        ax.set_ylim(0, top)
        hgrid(ax, yt[1:])
        ax.fill_between(x, [p["lo"] for p in P], [p["hi"] for p in P], color=POS, alpha=0.15, lw=0, zorder=2)
        ax.plot(x, [p["v"] for p in P], color=INK2, lw=1.1, zorder=3)
        ax.scatter(x, [p["v"] for p in P], s=12, color=INK2, edgecolor=BG, linewidth=0.7, zorder=4)
        ax.set_xlim(-0.3, len(decs) - 0.7)
        ax.set_xticks(range(len(decs)), [f"{str(d)[2:]}s" for d in decs])
        ax.set_yticks(yt, [f"{t:.0%}" if s["unit"] == "%" else f"{t:.0f}" for t in yt])
        ax.set_xlabel("decade")
        ax.set_title(textwrap.fill(s["label"], 30), loc="left", pad=13)   # a long title takes two lines, not the next panel
        ytitle(ax, DECADE_Y.get(s["key"], s["label"]))
    save(fig, "fd-decades.pdf")


# ---- fd-genres: cuts per minute (every trailer a dot, box over it) and music mood (100% stacked bars) ----
def _lum(h):
    c = np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    c = np.where(c <= 0.03928, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def _ratio(a, b):
    h, l = sorted([_lum(a), _lum(b)], reverse=True)
    return (h + 0.05) / (l + 0.05)


def _mix(a, b, t):   # t of a, the rest b
    ca, cb = (np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) for h in (a, b))
    return "#" + "".join(f"{int(round(v)):02x}" for v in ca * t + cb * (1 - t))


def fig_genres():
    C = rq1["genres"]["card"]
    rows, all_ = C["rows"], C["all"]
    moods = [k for k in MOOD_ORDER if k in C["moods"]]
    fig, (a1, a2) = plt.subplots(1, 2, figsize=(TWO, 2.25), layout="constrained")
    # cuts per minute: fastest median on top
    R = sorted(rows, key=lambda r: -r["q"][2])
    n = len(R)
    a1.set_xlim(0, 80)
    xt = np.arange(0, 81, 10)
    vgrid(a1, xt[1:])
    a1.axvline(all_["q"][2], color=MUTED, lw=0.6, ls=(0, (3, 3)), zorder=1)
    jit = lambda i: ((np.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1
    for i, r in enumerate(R):
        yc = -i
        p10, q1, md, q3, p90 = r["q"]
        cuts = [v for v in r.get("cuts", []) if v <= 80]
        a1.scatter(cuts, [yc + 0.31 - jit(j) * 0.62 for j in range(len(cuts))], s=1.2, color=INK2, alpha=0.28, lw=0, zorder=2)
        a1.plot([p10, q1], [yc, yc], color=POS, lw=0.7, zorder=3)
        a1.plot([q3, p90], [yc, yc], color=POS, lw=0.7, zorder=3)
        a1.add_patch(Rectangle((q1, yc - 0.24), q3 - q1, 0.48, facecolor=_mix(POS, BG, 0.22), edgecolor=POS, lw=0.6, zorder=3))
        a1.plot([md, md], [yc - 0.32, yc + 0.32], color=INK, lw=1.2, zorder=4)
    a1.set_ylim(-n + 0.5, 0.5)
    a1.set_yticks(-np.arange(n), [r["genre"] for r in R])
    a1.tick_params(axis="y", length=0, labelcolor=INK)
    a1.set_xticks(xt)
    a1.set_xlabel("cuts per minute")
    a1.set_title("Cuts per minute", loc="left", pad=16)
    ytitle(a1, "genre", dx=-4, ha="right")
    # music mood: most angry music on top
    R = sorted(rows, key=lambda r: -(r["mood"].get("angry") or 0))
    for i, r in enumerate(R):
        acc = 0
        for k in moods:
            v = r["mood"].get(k) or 0
            a2.barh(-i, v, left=acc, height=0.73, color=MOODS[k], edgecolor=BG, lw=0.5, zorder=2)
            if v >= 0.15:
                ink = INK if _ratio(MOODS[k], INK) >= _ratio(MOODS[k], BG) else BG
                a2.text(acc + v / 2, -i, f"{v:.0%}", ha="center", va="center", color=ink, fontsize=7, fontweight="bold", zorder=3)
            acc += v
    a2.set_xlim(0, 1)
    a2.set_ylim(-n + 0.5, 0.5)
    a2.set_yticks(-np.arange(n), [r["genre"] for r in R])
    a2.tick_params(axis="y", length=0, labelcolor=INK)
    a2.spines["left"].set_visible(False)
    xt = [0, 0.25, 0.5, 0.75, 1]
    a2.set_xticks(xt, [f"{t:.0%}" for t in xt])
    a2.set_xlabel("share of the genre's trailers")
    a2.set_title("Music mood", loc="left", pad=16)
    ytitle(a2, "genre", dx=-4, ha="right")
    a2.legend(handles=[Patch(color=MOODS[k], label=k) for k in moods], ncol=len(moods), frameon=False,
              loc="lower left", bbox_to_anchor=(0, 1.0), borderaxespad=0.1, handlelength=0.9, handleheight=0.9,
              handletextpad=0.35, columnspacing=0.9, labelcolor=INK)
    save(fig, "fd-genres.pdf")


# ---- a-importance: mean |SHAP| on the model's correct picks (out of fold), CLIP's 64 components as one bar ----
SHAP_NAME = {"clip": "look of the shot (64 CLIP comp.)", "shot_len": "shot length", "story_pos": "position in the film",
             "visual_change": "visual change", "dlg_rate": "speech pace", "dlg_sentiment": "dialogue tone",
             "dlg_words": "words spoken", "dlg_has": "has dialogue", "synopsis_pos": "place in the plot", "act": "act",
             "scale_ecu": "extreme close-up", "scale_cu": "close-up", "scale_ms": "medium shot", "scale_fs": "full shot",
             "scale_ls": "long shot", "scale_width": "shot width"}


def fig_importance():
    p = pd.read_parquet(FEAT / "model_preds.parquet", columns=["imdb_id", "in_trailer", "full"])
    sh = pd.read_parquet(FEAT / "model_shap.parquet").drop(columns=["imdb_id", "shot_idx", "bias"])
    k = p.groupby("imdb_id").in_trailer.transform("sum")
    hit = ((p.groupby("imdb_id").full.rank(ascending=False, method="first") <= k) & (p.in_trailer == 1)).values
    imp = sh[hit].abs().mean().sort_values(ascending=False).head(10)[::-1]
    names = [SHAP_NAME.get(c, c.removeprefix("c_").replace("_", " ") + " (CLIP tag)") for c in imp.index]
    fig, ax = plt.subplots(figsize=(ONE, 2.2), layout="constrained")
    xt = d3_ticks(0, imp.max() * 1.12, 4)
    vgrid(ax, xt[1:])
    ax.barh(range(len(imp)), imp.values, color=POS, height=0.66, lw=0, zorder=2)
    for y, v in enumerate(imp.values):
        ax.text(v + imp.max() * 0.012, y, f"{v:.2f}", va="center", color=INK, fontsize=7)
    ax.set_yticks(range(len(imp)), names)
    ax.tick_params(axis="y", length=0, labelcolor=INK)
    ax.set_ylim(-0.6, len(imp) - 0.4)
    ax.set_xlim(0, max(xt[-1], imp.max() * 1.12))
    ax.set_xticks(xt)
    ax.xaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(lambda v, _: f"{v:g}"))
    ax.set_xlabel("mean |SHAP| on correct picks (log-odds)")
    save(fig, "a-importance.pdf")
    return int(hit.sum()), list(sh.columns)


# ---- m1-matching: each trailer shot's best similarity to a shot of its film, and the cutoff ----
def fig_matching():
    s = np.concatenate([pd.read_csv(f, usecols=["score", "blank"]).query("~blank.astype('bool')")["score"].dropna().values
                        for f in sorted((FEAT / "alignment").glob("*.csv"))])
    cut = json.load(open(FEAT / "alignment_eval.json"))["best_f1"]["threshold"]
    fig, ax = plt.subplots(figsize=(ONE, 2.0), layout="constrained")
    bins = np.linspace(0.2, 1.0, 41)
    n, edges, patches = ax.hist(s, bins=bins, color=POS, edgecolor=BG, linewidth=0.4, zorder=2)
    for pt, left in zip(patches, edges[:-1]):
        if left < cut:
            pt.set_facecolor(SOFT)
    yt = d3_ticks(0, n.max(), 4)
    hgrid(ax, yt[1:])
    ax.axvline(cut, color=INK, ls=(0, (3, 2)), lw=0.8, zorder=3)
    lo, hi = int((s < cut).sum()), int((s >= cut).sum())
    ax.text(cut - 0.012, n.max() * 0.97, f"no match\n{lo:,}", ha="right", va="top", color=MUTED, fontsize=7)
    ax.text(cut + 0.012, n.max() * 0.97, f"matched\n{hi:,}", ha="left", va="top", color=INK, fontsize=7, fontweight="bold")
    ax.set_xlim(0.2, 1.0)
    ax.set_xticks([0.2, 0.4, cut, 0.8, 1.0], ["0.2", "0.4", f"cutoff {cut}", "0.8", "1.0"])
    ax.set_yticks(yt, [f"{t:,.0f}" for t in yt])
    ax.set_xlabel("best cosine similarity of each trailer shot to its film's shots")
    ax.set_ylabel("trailer shots")
    save(fig, "m1-matching.pdf")


# ---- a-genres: our films' genres vs every IMDb feature film of the same years ----
def fig_genre_compare():
    gc = pd.read_csv(ROOT / "presentation/slides/genre_compare.csv", index_col=0).sort_values("imdb")
    fig, ax = plt.subplots(figsize=(ONE, 3.3), layout="constrained")
    y = np.arange(len(gc))
    h = 0.4
    xt = [0, 20, 40, 60]
    vgrid(ax, xt[1:])
    ax.barh(y + h / 2, gc.ours, height=h, color=POS, lw=0, zorder=2, label=f"our {rq1['n_films']:,} films (MovieNet)")
    ax.barh(y - h / 2, gc.imdb, height=h, color=SOFT, lw=0, zorder=2,
            label="all IMDb feature films, 1939 to 2018\n(36,637 with 1,000+ votes)")
    for yi, (o, a) in enumerate(zip(gc.ours, gc.imdb)):
        ax.text(max(o, a) + 0.8, yi, f"{o:.0f}% vs {a:.0f}%", va="center", color=MUTED, fontsize=7)
    ax.set_yticks(y, gc.index)
    ax.tick_params(axis="y", length=0, labelcolor=INK)
    ax.set_ylim(-0.6, len(gc) - 0.4)
    ax.set_xlim(0, 75)
    ax.set_xticks(xt, [f"{t}%" for t in xt])
    ax.set_xlabel("share of films tagged with the genre (up to 3 per film)")
    ax.legend(frameon=False, loc="lower right", handlelength=0.9, handleheight=0.9, labelcolor=INK)
    save(fig, "a-genres.pdf")


# ---- rq2-maps: the pacing and dialogue maps, the same two trailers ringed on both ----
def fig_maps():
    c = pd.read_csv(FEAT / "clusters.csv")
    pair = {"The Godfather: Part II (1974)": "The Godfather Part II", "Dances with Wolves (1990)": "Dances with Wolves"}
    maps = [("pacing", "Pacing map", {0: "slow-cut", 1: "fast-cut"}), ("talk", "Dialogue map", {0: "sparse", 1: "dialogue-heavy"})]
    fig, axes = plt.subplots(1, 2, figsize=(TWO, 2.85), layout="constrained")

    def lim(v):   # zoom to where most trailers are (a small far-off clump would squash the map)
        q1, q3 = np.percentile(v, [25, 75])
        w = 1.5 * (q3 - q1)
        inside = v[(v >= q1 - w) & (v <= q3 + w)]
        return inside.min() - 0.6, inside.max() + 0.6

    for ax, (k, title, lab) in zip(axes, maps):
        xs, ys, cl = c[f"umap_base_{k}_x"], c[f"umap_base_{k}_y"], c[f"cluster_{k}"]
        for v, col in ((0, POS), (1, NEG)):
            m = cl == v
            ax.scatter(xs[m], ys[m], s=3, color=col, alpha=0.5, lw=0, label=f"{lab[v]} ({m.sum()})", rasterized=False)
        ax.set_xlim(*lim(xs)); ax.set_ylim(*lim(ys))
        P = {short: (c.loc[c.title == t, f"umap_base_{k}_x"].iloc[0], c.loc[c.title == t, f"umap_base_{k}_y"].iloc[0])
             for t, short in pair.items()}
        for px, py in P.values():
            ax.scatter([px], [py], s=36, facecolor="none", edgecolor=INK, lw=1.0, zorder=4)
        (n1, (x1, y1)), (n2, (x2, y2)) = P.items()
        box = dict(boxstyle="round,pad=0.2", fc=BG, ec="none", alpha=0.9)
        if np.hypot(x1 - x2, y1 - y2) < 1.0:   # next-door neighbors: one label for both
            ax.annotate(f"{n1}\n& {n2}", ((x1 + x2) / 2, (y1 + y2) / 2), xytext=(8, -3), textcoords="offset points",
                        ha="left", va="top", fontsize=7, fontweight="bold", color=INK, zorder=5, bbox=box)
        else:
            for nm, (px, py), up in ((n1, (x1, y1), y1 >= y2), (n2, (x2, y2), y2 > y1)):
                ax.annotate(nm, (px, py), xytext=(0, 7 if up else -7), textcoords="offset points", ha="center",
                            va="bottom" if up else "top", fontsize=7, fontweight="bold", color=INK, zorder=5, bbox=box)
        ax.set_title(title, loc="left")
        ax.tick_params(labelbottom=False, labelleft=False, length=0)
        ax.set_xlabel("UMAP 1")
        ax.set_ylabel("UMAP 2")
        ax.legend(loc="upper center", bbox_to_anchor=(0.5, -0.07), ncol=2, frameon=False, markerscale=2.5,
                  handletextpad=0.2, columnspacing=1.2, labelcolor=INK)
    save(fig, "rq2-maps.pdf")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    fig_models()
    fig_dots()
    fig_position()
    fig_ebm()
    fig_decades()
    fig_genres()
    n_hits, shap_cols = fig_importance()
    print(f"SHAP: {n_hits:,} correct picks; columns: {', '.join(shap_cols)}")
    fig_matching()
    fig_genre_compare()
    fig_maps()


if __name__ == "__main__":
    main()
