"""Does knowing "a star is on screen" help predict which film shots make the trailer? (experiment)

Restricts the shot table (model.load, edges dropped) to films with named MovieNet cast annotations,
adds the star_features columns, and scores on one set of film-grouped folds:

  full, full+star, readable, readable+star, full+person (control: any body box, no identity)

Same LightGBM settings as model.py. Reports r_prec, lift (r_prec / positive rate), ap_film, the
per-film paired delta (mean, bootstrap 95% CI over films) for each +star comparison, the univariate
P(in trailer | feature on/off), and coverage. Does not touch the default models or site data.

Writes data/features/star_experiment.json (refuses to overwrite)

  python -m trailercut.star_experiment [--folds 5] [--pcs 64] [--boot 2000]
"""
import argparse
import json

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score
from sklearn.model_selection import GroupKFold
from tqdm import tqdm

from .model import PARAMS, READABLE, feats, load, metrics
from .paths import FEATURES
from .star_features import STAR, attach

OUT = FEATURES / "star_experiment.json"


def per_film(df, score):
    rows = []
    for f, g in df.groupby("imdb_id"):
        k = int(g.in_trailer.sum())
        if k:
            top = g.in_trailer.values[np.argsort(-g[score].values)[:k]].mean()
            rows.append((f, top, average_precision_score(g.in_trailer, g[score])))
    return pd.DataFrame(rows, columns=["imdb_id", "r_prec", "ap_film"]).set_index("imdb_id")


def paired(a, b, boot, rng):
    d = (b - a).values
    idx = rng.integers(0, len(d), (boot, len(d)))
    bs = d[idx].mean(1)
    return dict(mean=float(d.mean()), ci95=[float(np.percentile(bs, 2.5)), float(np.percentile(bs, 97.5))],
                films_better=int((d > 0).sum()), films_worse=int((d < 0).sum()), n_films=len(d))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--folds", type=int, default=5)
    ap.add_argument("--pcs", type=int, default=64)
    ap.add_argument("--boot", type=int, default=2000)
    a = ap.parse_args()
    if OUT.exists():
        raise SystemExit(f"{OUT} exists; move it away first")

    df = attach(load(a.pcs))
    y, groups = df.in_trailer.values, df.imdb_id.values
    folds = list(GroupKFold(a.folds).split(df, y, groups))
    base = float(y.mean())
    print(f"{len(df)} shots, {df.imdb_id.nunique()} films, positive rate {base:.4f}")

    full, read = feats(READABLE + ["clip"]), feats(READABLE)
    variants = {"full": full, "full+star": full + STAR, "readable": read, "readable+star": read + STAR,
                "full+person": full + ["person_on"]}
    preds = df[["imdb_id", "shot_idx", "shot_len", "in_trailer"]].copy()
    gain = {}
    for name, cols in tqdm(variants.items(), desc="models"):
        p = np.zeros(len(df))
        imp = np.zeros(len(cols))
        for tr, te in folds:
            m = lgb.LGBMClassifier(**PARAMS, random_state=0, importance_type="gain").fit(df.iloc[tr][cols], y[tr])
            p[te] = m.predict_proba(df.iloc[te][cols])[:, 1]
            imp += m.feature_importances_
        preds[name] = p
        if "star" in name:
            imp = imp / imp.sum()
            gain[name] = {c: float(v) for c, v in zip(cols, imp) if c in STAR}

    models = {}
    for k in variants:
        v = metrics(preds, k)
        v["lift"] = v["r_prec"] / base
        models[k] = v
    pf = {k: per_film(preds, k) for k in variants}
    rng = np.random.default_rng(0)
    deltas = {f"{b} vs {a_}": {m: paired(pf[a_][m], pf[b][m], a.boot, rng) for m in ["r_prec", "ap_film"]}
              for a_, b in [("full", "full+star"), ("readable", "readable+star"), ("full", "full+person")]}

    univariate = {}
    for c in STAR + ["person_on"]:
        on = df[c] > 0
        univariate[c] = dict(share_on=float(on.mean()), p_trailer_on=float(df.in_trailer[on].mean()),
                             p_trailer_off=float(df.in_trailer[~on].mean()))
    coverage = dict(any_box=float(df.person_on.mean()), any_named=float((df.n_named > 0).mean()),
                    films_with_lead_detected=int(df.groupby("imdb_id").lead_on.max().sum()))

    report = dict(n_shots=len(df), n_films=int(df.imdb_id.nunique()), positive_rate=base, folds=a.folds,
                  clip_pcs=a.pcs, features=STAR, models=models, paired_delta=deltas, univariate=univariate,
                  coverage=coverage, star_gain_share=gain)
    OUT.write_text(json.dumps(report, indent=2))

    print(f"{'model':16s} {'r_prec':>7s} {'lift':>5s} {'ap_film':>8s} {'ap':>6s}")
    for k, v in models.items():
        print(f"{k:16s} {v['r_prec']:7.4f} {v['lift']:5.2f} {v['ap_film']:8.4f} {v['ap']:6.4f}")
    print(json.dumps(deltas, indent=1))
    print(json.dumps(univariate, indent=1))
    print(coverage, gain)


if __name__ == "__main__":
    main()
