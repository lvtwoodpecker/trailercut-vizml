"""Hand-label check of the end-of-film pick-rate spike: real scenes vs credits/title cards/black frames.

  python -m trailercut.end_spike_check sample              # rebuild samples from SEED -> data/features/end_spike_samples.csv
  python -m trailercut.end_spike_check sheets --out DIR    # numbered contact sheets (blind, shuffled) for labeling
  python -m trailercut.end_spike_check analyze             # shares, corrected rates, proxy agreement from end_spike_labels.csv

Samples (story_pos in [0.01, 0.99] is the analysis range; at most 2 shots per film per sample):
  S1 300 used shots in [0.95, 0.99]   S2 300 all shots in [0.95, 0.99]
  S3 150 used shots in [0.85, 0.95)   S4 150 used shots in [0.40, 0.60]   S5 150 all shots in [0.85, 0.95)
"""
import argparse
import json

import numpy as np
import pandas as pd

from .paths import FEATURES, FRAMES

SEED = 20261212
LO, HI = 0.01, 0.99
NBINS = 20
CARD_Q = 0.95
LABELS = ["scene", "credits", "title", "black", "unsure"]
SAMPLES = {
    "S1": dict(lo=0.95, hi=0.99, used=True, n=300),
    "S2": dict(lo=0.95, hi=0.99, used=False, n=300),
    "S3": dict(lo=0.85, hi=0.95, used=True, n=150),
    "S4": dict(lo=0.40, hi=0.60, used=True, n=150),
    "S5": dict(lo=0.85, hi=0.95, used=False, n=150),
}
SAMPLES_CSV = FEATURES / "end_spike_samples.csv"
LABELS_CSV = FEATURES / "end_spike_labels.csv"
OUT_JSON = FEATURES / "end_spike_check.json"
COLS = ["imdb_id", "shot_idx", "story_pos", "in_trailer", "c_text_card"]


def frame(imdb_id, shot_idx, k=1):
    return FRAMES / imdb_id / f"shot_{shot_idx:04d}_img_{k}.jpg"


def load():
    d = pd.read_parquet(FEATURES / "film_shots.parquet", columns=COLS)
    return d[(d.story_pos >= LO) & (d.story_pos <= HI)].reset_index(drop=True)


def in_range(d, lo, hi):
    return (d.story_pos >= lo) & ((d.story_pos <= hi) if hi == HI else (d.story_pos < hi))


def draw(d, rng, lo, hi, used, n, cap=2):
    pool = d[in_range(d, lo, hi) & ((d.in_trailer == 1) if used else True)]
    pool = pool.iloc[rng.permutation(len(pool))]
    taken, rows = {}, []
    for i, r in zip(pool.index, pool.itertuples()):
        if taken.get(r.imdb_id, 0) >= cap or not frame(r.imdb_id, r.shot_idx).exists():
            continue
        taken[r.imdb_id] = taken.get(r.imdb_id, 0) + 1
        rows.append(i)
        if len(rows) == n:
            break
    return d.loc[rows]


def sample():
    d = load()
    rng = np.random.default_rng(SEED)
    out = pd.concat([draw(d, rng, **spec).assign(sample=name) for name, spec in SAMPLES.items()])
    out = out.assign(seed=SEED)[["sample", "seed"] + COLS]
    out.to_csv(SAMPLES_CSV, index=False)
    print(out.groupby("sample").agg(n=("imdb_id", "size"), films=("imdb_id", "nunique")))
    return out


def sheets(out_dir, cols=5, rows=4, tile_w=300):
    from PIL import Image, ImageDraw, ImageFont
    from pathlib import Path

    s = pd.read_csv(SAMPLES_CSV)
    u = s.drop_duplicates(["imdb_id", "shot_idx"])[["imdb_id", "shot_idx"]]
    u = u.iloc[np.random.default_rng(SEED + 1).permutation(len(u))].reset_index(drop=True)
    u["tile"] = np.arange(len(u))
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    u.to_csv(out / "tiles.csv", index=False)
    font = ImageFont.load_default(size=22)
    tile_h = int(tile_w * 240 / 329)
    per = cols * rows

    def make(items, path, kframes=(1,)):
        n_c = cols if len(kframes) == 1 else len(kframes)
        n_r = int(np.ceil(len(items) / cols)) if len(kframes) == 1 else len(items)
        sheet = Image.new("RGB", (n_c * (tile_w + 6), n_r * (tile_h + 6)), (255, 255, 255))
        g = ImageDraw.Draw(sheet)
        for j, r in enumerate(items.itertuples()):
            for m, k in enumerate(kframes):
                x, y = ((j % cols) if len(kframes) == 1 else m) * (tile_w + 6), ((j // cols) if len(kframes) == 1 else j) * (tile_h + 6)
                f = frame(r.imdb_id, r.shot_idx, k)
                im = Image.open(f).convert("RGB").resize((tile_w, tile_h)) if f.exists() else Image.new("RGB", (tile_w, tile_h), (255, 0, 255))
                sheet.paste(im, (x, y))
                g.rectangle([x, y, x + 58, y + 28], fill=(255, 255, 0))
                g.text((x + 3, y + 2), str(r.tile), fill=(0, 0, 0), font=font)
        sheet.save(path, quality=90)

    for p in range(int(np.ceil(len(u) / per))):
        make(u.iloc[p * per:(p + 1) * per], out / f"sheet_{p:02d}.jpg")
    return u, make


def wilson(k, n, z=1.96):
    if n == 0:
        return (np.nan, np.nan)
    p = k / n
    c = (p + z * z / (2 * n)) / (1 + z * z / n)
    h = z * np.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return (c - h, c + h)


def film_boot(df, stat, rng, B):
    films = df.imdb_id.unique()
    groups = {f: g for f, g in df.groupby("imdb_id")}
    out = []
    for _ in range(B):
        pick = rng.choice(films, len(films))
        out.append(stat(pd.concat([groups[f] for f in pick])))
    return np.array(out)


def analyze(B=2000):
    d = load()
    lab = pd.read_csv(LABELS_CSV)
    rng = np.random.default_rng(SEED + 2)
    avg = d.in_trailer.mean()

    d["bin"] = np.minimum((d.story_pos * NBINS).astype(int), NBINS - 1)
    per = d.groupby(["imdb_id", "bin"]).in_trailer.agg(["sum", "count"]).unstack(fill_value=0)
    U, N = per["sum"].to_numpy(float), per["count"].to_numpy(float)
    rate_bins = U.sum(0) / N.sum(0) / avg
    w = rng.multinomial(len(U), np.full(len(U), 1 / len(U)), size=B).astype(float)
    bu, bn = w @ U, w @ N
    b_avg = bu.sum(1) / bn.sum(1)
    b_bins = bu / bn / b_avg[:, None]
    late = [b for b in range(NBINS) if 0.85 <= b / NBINS < 0.95]
    b_late = bu[:, late].sum(1) / bn[:, late].sum(1) / b_avg
    b_last = b_bins[:, -1]
    rate_late = U[:, late].sum() / N[:, late].sum() / avg

    shares, boots = {}, {}
    for s, g in lab.groupby("sample"):
        shares[s] = {}
        for L in LABELS:
            k = int((g.label == L).sum())
            shares[s][L] = dict(k=k, n=len(g), share=k / len(g), wilson=wilson(k, len(g)))
        boots[s] = film_boot(g, lambda x: (x.label == "scene").mean(), rng, B)

    def sc(s):
        return shares[s]["scene"]["share"]

    corr_last = rate_bins[-1] * sc("S1") / sc("S2")
    corr_late = rate_late * sc("S3") / sc("S5")
    b_corr_last = b_last * boots["S1"] / boots["S2"]
    b_corr_late = b_late * boots["S3"] / boots["S5"]
    ci = lambda a: tuple(np.nanpercentile(a, [2.5, 97.5]))

    thr = d.c_text_card.quantile(CARD_Q)
    lu = lab.drop_duplicates(["imdb_id", "shot_idx"])
    lu = lu[lu.label != "unsure"]
    pred, true = lu.c_text_card >= thr, lu.label.isin(["credits", "title"])
    tp = int((pred & true).sum())
    proxy = dict(threshold=float(thr), n=len(lu), tp=tp, fp=int((pred & ~true).sum()), fn=int((~pred & true).sum()),
                 precision=tp / pred.sum(), precision_ci=wilson(tp, int(pred.sum())),
                 recall=tp / true.sum(), recall_ci=wilson(tp, int(true.sum())))
    pred_b = pred | (lu.label == "black")
    true_b = true | (lu.label == "black")
    proxy["recall_any_nonscene"] = float((pred & true_b).sum() / true_b.sum())

    res = dict(
        seed=SEED, overall_avg=float(avg),
        bins=[dict(lo=b / NBINS, rate=float(rate_bins[b]), ci=ci(b_bins[:, b])) for b in range(NBINS)],
        rate_85_95=float(rate_late), rate_85_95_ci=ci(b_late),
        shares=shares,
        corrected_last_vs_avg=float(corr_last), corrected_last_ci=ci(b_corr_last),
        corrected_85_95_vs_avg=float(corr_late), corrected_85_95_ci=ci(b_corr_late),
        corrected_last_vs_85_95=float(corr_last / corr_late), corrected_last_vs_85_95_ci=ci(b_corr_last / b_corr_late),
        proxy=proxy,
    )
    OUT_JSON.write_text(json.dumps(res, indent=1, default=float))

    print(f"overall avg {avg:.4f}")
    print("bins:", " ".join(f"{r:.2f}" for r in rate_bins))
    for s in shares:
        print(s, len(lab[lab["sample"] == s]), "  ".join(
            f"{L} {v['share']:.1%} [{v['wilson'][0]:.1%},{v['wilson'][1]:.1%}]" for L, v in shares[s].items()),
            f"| scene film-boot {ci(boots[s])[0]:.1%}-{ci(boots[s])[1]:.1%}")
    print(f"raw last {rate_bins[-1]:.3f} {ci(b_last)}  raw 85-95 {rate_late:.3f} {ci(b_late)}")
    print(f"corrected last {corr_last:.3f} {ci(b_corr_last)}  corrected 85-95 {corr_late:.3f} {ci(b_corr_late)}")
    print(f"last/85-95 scene-only {corr_last / corr_late:.3f} {ci(b_corr_last / b_corr_late)}")
    print("proxy", {k: v for k, v in proxy.items()})
    return res


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["sample", "sheets", "analyze"])
    ap.add_argument("--out")
    a = ap.parse_args()
    {"sample": sample, "sheets": lambda: sheets(a.out), "analyze": analyze}[a.cmd]()
