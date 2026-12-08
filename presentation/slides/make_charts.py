"""Charts for the talk deck, drawn from the same data as the site (rq1.json, clusters.csv, the alignment
tables), on white and sized for a 1920 x 1080 slide. Run from final-proj: .venv/bin/python
presentation/slides/make_charts.py (writes presentation/slides/img/*.png)."""
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent / "img"
OUT.mkdir(exist_ok=True)
BLUE, RED, ORANGE, INK, MUTED, GRID, PURPLE = "#2a7fa8", "#c8474f", "#d98326", "#241f29", "#665d6f", "#e6e3e0", "#57068c"

plt.rcParams.update({
    "font.family": ["Helvetica Neue", "Helvetica", "Arial", "DejaVu Sans"], "font.size": 22,
    "axes.edgecolor": MUTED, "axes.labelcolor": MUTED, "xtick.color": MUTED, "ytick.color": INK,
    "axes.spines.top": False, "axes.spines.right": False, "axes.grid": False,
    "figure.facecolor": "white", "axes.facecolor": "white", "savefig.facecolor": "white",
})
rq1 = json.load(open(ROOT / "site/data/rq1.json"))


def save(fig, name):
    fig.savefig(OUT / name, dpi=150, bbox_inches="tight", pad_inches=0.15)
    plt.close(fig)
    print("wrote", name)


# Model 1: each trailer shot's best similarity to a shot of its film, and the cutoff
scores = []
for f in sorted((ROOT / "data/features/alignment").glob("*.csv")):
    a = pd.read_csv(f, usecols=["score", "blank"])
    scores.append(a.loc[~a.blank.astype(bool), "score"].dropna().values)
s = np.concatenate(scores)
cut = json.load(open(ROOT / "data/features/alignment_eval.json"))["best_f1"]["threshold"]
fig, ax = plt.subplots(figsize=(11.5, 9))
bins = np.linspace(0.2, 1.0, 41)
n, edges, patches = ax.hist(s, bins=bins, color=BLUE, edgecolor="white", linewidth=1)
for p, left in zip(patches, edges[:-1]):
    if left < cut:
        p.set_facecolor("#c9c3bc")
ax.axvline(cut, color=INK, ls="--", lw=2)
lo, hi = int((s < cut).sum()), int((s >= cut).sum())
ax.text(cut - 0.01, n.max() * 0.95, f"no match\n{lo:,}", ha="right", va="top", color=MUTED, fontsize=22)
ax.text(cut + 0.01, n.max() * 0.95, f"matched\n{hi:,}", ha="left", va="top", color=INK, fontsize=22, fontweight="bold")
ax.set_xlabel("best cosine similarity of each\ntrailer shot to its film's shots")
ax.set_yticks([])
ax.spines["left"].set_visible(False)
ax.set_xticks([0.2, cut, 0.8, 1.0], ["0.2", f"cutoff {cut}", "0.8", "1.0"])
save(fig, "m1-matching.png")

# RQ1: share of the model's picks that made the trailer, by model inputs
names = {"random": "random picks", "position_only": "where in the film", "length_only": "shot length",
         "clip_only": "look of the shot (CLIP)", "readable": "readable features", "full": "everything"}
M = [m for m in rq1["models"] if m["name"] in names]
fig, ax = plt.subplots(figsize=(16, 6.6))
y = np.arange(len(M))[::-1]
for yi, m in zip(y, M):
    full = m["name"] == "full"
    ax.barh(yi, m["prec"] * 100, color="#b9d3e1" if m["name"] == "random" else BLUE, height=0.68)
    ax.text(m["prec"] * 100 + 0.25, yi, f"{m['prec'] * 100:.1f}%", va="center", fontsize=24,
            fontweight="bold" if full else "normal", color=INK)
ax.set_yticks(y, [names[m["name"]] for m in M])
ax.axvline(18, color=MUTED, ls="--", lw=2)
ax.text(18, len(M) - 0.35, "other approaches: about 18%", ha="center", va="bottom", color=MUTED, fontsize=21)
ax.set_xlim(0, 20)
ax.set_xticks([0, 5, 10, 15, 20], ["0%", "5%", "10%", "15%", "20%"])
ax.set_xlabel("share of the model's picks that made the trailer")
ax.tick_params(axis="y", length=0)
save(fig, "rq1-predict.png")

# RQ1: where in the film the picked shots come from (pick rate vs average, by position)
st = rq1["story"]
x = np.array([d["level"] for d in st]) * 100
lift = np.array([d["lift"] for d in st]); lo_ = np.array([d["lo"] for d in st]); hi_ = np.array([d["hi"] for d in st])
fig, ax = plt.subplots(figsize=(12, 6.2))
ax.fill_between(x, lo_, hi_, color=BLUE, alpha=0.15, lw=0)
ax.plot(x, lift, color=BLUE, lw=3.5)
ax.scatter(x, lift, s=70, color=[BLUE if v >= 1 else RED for v in lift], zorder=3, edgecolor="white", linewidth=1.5)
ax.axhline(1, color=MUTED, ls="--", lw=1.8)
ax.text(101, 1, "average", va="center", color=MUTED, fontsize=20)
ax.set_yscale("log")
ax.set_yticks([0.7, 1, 1.5], ["0.7x", "1x", "1.5x"]); ax.minorticks_off()
ax.set_xlim(0, 100)
ax.set_xticks([0, 25, 50, 75, 100], ["start", "25%", "50%", "75%", "end"])
ax.set_xlabel("position of the shot in the film")
ax.set_ylabel("how often it makes the trailer")
save(fig, "rq1-position.png")

# RQ1: shot scale
sc = rq1["scale"]
fig, ax = plt.subplots(figsize=(7.5, 6.2))
yy = np.arange(len(sc))[::-1]
for yi, d in zip(yy, sc):
    pct = (d["lift"] - 1) * 100
    c = BLUE if d["lo"] > 1 else RED if d["hi"] < 1 else MUTED
    ax.plot([0, pct], [yi, yi], color=c, lw=3)
    ax.scatter([pct], [yi], s=260, color=c, zorder=3, edgecolor="white", linewidth=2)
    ax.text(98, yi, f"{pct:+.0f}%", va="center", ha="right", fontsize=26, color=INK, fontweight="bold" if abs(pct) >= 10 else "normal")
ax.axvline(0, color=MUTED, ls="--", lw=1.8)
ax.set_yticks(yy, [d["level"] for d in sc], fontsize=26)
ax.set_xlim(-30, 100)
ax.set_xticks([0, 50], ["average", "+50%"])
ax.set_xlabel("pick rate vs average")
ax.tick_params(axis="y", length=0)
save(fig, "rq1-scale.png")

# RQ2: two TrailerScope maps, the same two trailers highlighted on both
c = pd.read_csv(ROOT / "data/features/clusters.csv")
pair = {"The Godfather: Part II (1974)": "The Godfather Part II", "Dances with Wolves (1990)": "Dances with Wolves"}
maps = [("pacing", "Pacing map", {0: "slow-cut", 1: "fast-cut"}), ("talk", "Dialogue map", {0: "sparse", 1: "dialogue-heavy"})]
fig, axes = plt.subplots(1, 2, figsize=(17, 7.6))
for ax, (k, title, lab) in zip(axes, maps):
    xs, ys, cl = c[f"umap_base_{k}_x"], c[f"umap_base_{k}_y"], c[f"cluster_{k}"]
    for v, col in ((0, BLUE), (1, RED)):
        m = cl == v
        ax.scatter(xs[m], ys[m], s=16, color=col, alpha=0.45, lw=0, label=f"{lab[v]} ({m.sum()})")
    # zoom to where most trailers are (a small far-off clump would squash the map)
    def lim(v):
        q1, q3 = np.percentile(v, [25, 75]); w = 1.5 * (q3 - q1)
        inside = v[(v >= q1 - w) & (v <= q3 + w)]
        return inside.min() - 0.6, inside.max() + 0.6
    ax.set_xlim(*lim(xs)); ax.set_ylim(*lim(ys))
    P = {short: (c.loc[c.title == t, f"umap_base_{k}_x"].iloc[0], c.loc[c.title == t, f"umap_base_{k}_y"].iloc[0])
         for t, short in pair.items()}
    for px, py in P.values():
        ax.scatter([px], [py], s=340, facecolor="none", edgecolor=INK, lw=3, zorder=4)
    (n1, (x1, y1)), (n2, (x2, y2)) = P.items()
    box = dict(boxstyle="round,pad=0.25", fc="white", ec="none", alpha=0.9)
    if np.hypot(x1 - x2, y1 - y2) < 1.0:   # next-door neighbors: one label for both
        ax.annotate(f"{n1}\n& {n2}", ((x1 + x2) / 2, (y1 + y2) / 2), xytext=(24, -8), textcoords="offset points",
                    ha="left", va="top", fontsize=21, fontweight="bold", color=INK, zorder=5, bbox=box)
    else:
        for n, (px, py), up in ((n1, (x1, y1), y1 >= y2), (n2, (x2, y2), y2 > y1)):
            ax.annotate(n, (px, py), xytext=(0, 24 if up else -26), textcoords="offset points", ha="center",
                        va="bottom" if up else "top", fontsize=21, fontweight="bold", color=INK, zorder=5, bbox=box)
    ax.set_title(title, loc="left", fontsize=26, fontweight="bold", color=INK, pad=18)
    ax.set_xticks([]); ax.set_yticks([])
    for sp in ax.spines.values():
        sp.set_visible(False)
    ax.legend(loc="upper center", bbox_to_anchor=(0.5, 0.0), ncol=2, frameon=False, fontsize=20, markerscale=2.5, handletextpad=0.3)
save(fig, "rq2-maps.png")

# Step 3: gains curve over all films (out-of-fold): rank each film's shots by the model, take the top x% of them,
# and see what share of that film's trailer shots you have; averaged over films. Random is the diagonal.
pr = pd.read_parquet(ROOT / "data/features/model_preds.parquet", columns=["imdb_id", "in_trailer", "full"])
grid = np.linspace(0, 1, 401); curves = []; kfrac = []
for _, g in pr.groupby("imdb_id"):
    y = g.in_trailer.values[np.argsort(-g.full.values)]; n, P = len(y), int(y.sum())
    if P == 0:
        continue
    cap = np.concatenate([[0], np.cumsum(y)]) / P
    curves.append(np.interp(grid * n, np.arange(n + 1), cap)); kfrac.append(P / n)
gain = np.mean(curves, 0) * 100; gx = grid * 100
fig, ax = plt.subplots(figsize=(11.5, 9.2))
ax.plot([0, 100], [0, 100], color=MUTED, ls="--", lw=2)
ax.text(62, 55, "random", color=MUTED, fontsize=22, rotation=38)
ax.fill_between(gx, gx, gain, color=BLUE, alpha=0.12, lw=0)
ax.plot(gx, gain, color=BLUE, lw=4)
# two points on the curve, read out in the empty corner under the random line; the trailer-length figure is the
# exact per-film one (R-precision), not read off the averaged curve
pts = [(10, "top 10% of shots"), (30, "top 30% of shots")]
for x, _ in pts:
    yv = float(np.interp(x, gx, gain))
    ax.plot([x, x], [x, yv], color=BLUE, lw=1.6, ls=":")
    ax.scatter([x], [yv], s=130, color=BLUE, zorder=5, edgecolor="white", linewidth=2)
ax.text(50, 30, "the model's top … of a film's shots\nholds … of its trailer shots", fontsize=20, color=MUTED, va="top")
rows = [(f"{lab} → {np.interp(x, gx, gain):.0f}%", BLUE) for x, lab in pts]
rows = [("at trailer length (~5%) → 15%, random 5.4%", ORANGE)] + rows
for k_, (txt, col) in enumerate(rows):
    yy = 19 - k_ * 6.5
    ax.scatter([51.2], [yy], s=110, color=col, edgecolor="white", linewidth=2, clip_on=False)
    ax.text(53.5, yy, txt, fontsize=21, color=INK, va="center")
ax.set_xlim(0, 100); ax.set_ylim(0, 100)
ax.set_xticks([0, 25, 50, 75, 100], ["0%", "25%", "50%", "75%", "100%"])
ax.set_yticks([0, 25, 50, 75, 100], ["0%", "25%", "50%", "75%", "100%"])
ax.set_xlabel("share of a film's shots taken, best-scored first", fontsize=22)
ax.set_ylabel("share of its trailer shots found", fontsize=22)
ax.set_title("Out-of-fold, averaged over 1,080 films", loc="left", fontsize=22, color=MUTED, pad=12)
save(fig, "m2-gains.png")



# Appendix: feature importance on the model's correct picks: mean out-of-fold SHAP (log-odds) over the shots the full
# LightGBM put in each film's top k (k = trailer length) that really were in the trailer. CLIP's 64 components summed
p = pd.read_parquet(ROOT / "data/features/model_preds.parquet", columns=["imdb_id", "in_trailer", "full"])
sh = pd.read_parquet(ROOT / "data/features/model_shap.parquet").drop(columns=["imdb_id", "shot_idx", "bias"])
k = p.groupby("imdb_id").in_trailer.transform("sum")
hit = ((p.groupby("imdb_id").full.rank(ascending=False, method="first") <= k) & (p.in_trailer == 1)).values
imp = sh[hit].mean().sort_values(ascending=False).head(10)[::-1]
NAME = {"clip": "look of the shot (64 CLIP comp.)", "shot_len": "shot length", "story_pos": "position in the film",
        "visual_change": "visual change", "dlg_rate": "speech pace", "synopsis_pos": "place in the plot", "act": "act",
        "scale_ms": "medium shot", "scale_ls": "long shot"}
names = [NAME.get(c, c.removeprefix("c_").replace("_", " ") + " (CLIP tag)") for c in imp.index]
fig, ax = plt.subplots(figsize=(14, 7.5))
ax.barh(names, imp.values, color=BLUE, height=0.62)
for y, v in enumerate(imp.values):
    ax.text(v + 0.006, y, f"{v:.2f}", va="center", fontsize=19, color=INK)
ax.set_xlabel("mean SHAP on correct picks (log-odds toward 'in the trailer')", fontsize=21)
ax.set_title(f"{int(hit.sum()):,} correct picks, out-of-fold, full LightGBM", loc="left", fontsize=21, color=MUTED, pad=12)
ax.set_xlim(0, imp.max() * 1.12)
save(fig, "a-importance.png")


# RQ slide: Jurassic Park as a strip, every film shot a bar in its own color (placed by time), the trailer's shots
# ticked above in orange; the same picture as the About page's intro
jp = json.load(open(ROOT / "site/data/tt0107290.json"))["film"]
fig, ax = plt.subplots(figsize=(19, 2.6))
for s0, s1, c in zip(jp["start"], jp["end"], jp["color"]):
    ax.add_patch(plt.Rectangle((s0, 0), max(s1 - s0, 0.0004), 1, color=c, lw=0))
for s0, s1, u in zip(jp["start"], jp["end"], jp["in_trailer"]):
    if u:
        ax.add_patch(plt.Rectangle(((s0 + s1) / 2 - 0.0009, 1.12), 0.0018, 0.24, color=ORANGE, lw=0))
ax.add_patch(plt.Rectangle((0, 0), 1, 1, fill=False, lw=1, ec=GRID))
nu = int(sum(jp["in_trailer"]))
ax.text(0, 1.52, f"Jurassic Park: {jp['n']:,} shots, the trailer used {nu}", fontsize=22, color=INK, fontweight="bold", va="bottom")
ax.text(1, 1.52, "in the trailer", fontsize=20, color=MUTED, va="bottom", ha="right")
ax.add_patch(plt.Rectangle((0.874, 1.57), 0.0018, 0.2, color=ORANGE, lw=0, clip_on=False))
ax.text(0, -0.12, "start of film", fontsize=20, color=MUTED, va="top")
ax.text(1, -0.12, "end", fontsize=20, color=MUTED, va="top", ha="right")
ax.set_xlim(0, 1); ax.set_ylim(-0.1, 1.9); ax.axis("off")
save(fig, "rq-strip.png")


# Appendix: our films' genres vs every IMDb feature film of the same years (1939 to 2018, 1,000+ votes). Share of
# films tagged with each genre (IMDb gives up to three per film). genre_compare.csv is made from IMDb's public
# title.basics and title.ratings files
gc = pd.read_csv(Path(__file__).resolve().parent / "genre_compare.csv", index_col=0).sort_values("imdb")
fig, ax = plt.subplots(figsize=(15, 8.6))
y = np.arange(len(gc)); h = 0.38
ax.barh(y + h / 2, gc.ours, height=h, color=BLUE, label="our 1,080 films (MovieNet)")
ax.barh(y - h / 2, gc.imdb, height=h, color="#b9b1a8", label="all IMDb feature films, 1939 to 2018 (36,637 with 1,000+ votes)")
ax.set_yticks(y, gc.index)
for yi, (o, a) in enumerate(zip(gc.ours, gc.imdb)):
    ax.text(max(o, a) + 0.8, yi, f"{o:.0f}% vs {a:.0f}%", va="center", fontsize=15, color=MUTED)
ax.set_xlabel("share of films tagged with the genre (a film can have up to 3)", fontsize=19)
ax.set_xlim(0, 75)
ax.set_xticks([0, 20, 40, 60], ["0%", "20%", "40%", "60%"])
ax.legend(frameon=False, loc="lower right", fontsize=16)
save(fig, "a-genres.png")
