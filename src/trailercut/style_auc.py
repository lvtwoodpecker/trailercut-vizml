"""Can genre and decade predict a trailer's style? Cross-validated AUC of a logistic regression per style map.

Inputs from clusters.csv: the style on each map (cluster_<map>), the film's IMDb genre tags (genres with 30+
films, one flag each; a film counts in all its genres) and its decade (one-hot). 5-fold stratified CV, repeated
over 5 seeds. Every map has 2 styles, so AUC is the plain binary AUC; accuracy is reported next to always
guessing the bigger style.

  python -m trailercut.style_auc        -> data/features/style_auc.json
"""
import json

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import StratifiedKFold, cross_val_predict

from .paths import FEATURES

MAPS = ["all", "pacing", "audio", "story", "visual", "talk"]
MIN_FILMS = 30
SEEDS = range(5)


def design(c):
    g = c.genres.fillna("").str.get_dummies("|")
    g = g.loc[:, g.sum() >= MIN_FILMS].add_prefix("g_")
    d = pd.get_dummies(c.decade.astype("Int64").astype(str), prefix="d").astype(int)
    return {"genre tags": g, "decade": d, "both": pd.concat([g, d], axis=1)}


def score(X, y):
    auc, acc = [], []
    for seed in SEEDS:
        cv = StratifiedKFold(5, shuffle=True, random_state=seed)
        p = cross_val_predict(LogisticRegression(max_iter=2000), X, y, cv=cv, method="predict_proba")[:, 1]
        auc.append(roc_auc_score(y, p))
        acc.append(((p >= 0.5) == y).mean())
    return round(float(np.mean(auc)), 3), round(float(np.mean(acc)), 3)


def main():
    c = pd.read_csv(FEATURES / "clusters.csv")
    sets = design(c)
    out = {"n_trailers": len(c), "n_genres": int(sets["genre tags"].shape[1]), "maps": {}}
    for m in MAPS:
        y = c[f"cluster_{m}"].to_numpy()
        y = (y == pd.Series(y).value_counts().idxmin()).astype(int)
        row = {"majority": round(float(max(y.mean(), 1 - y.mean())), 3)}
        for name, X in sets.items():
            row[name] = dict(zip(["auc", "acc"], score(X.to_numpy(float), y)))
        out["maps"][m] = row
        print(m, row)
    (FEATURES / "style_auc.json").write_text(json.dumps(out, indent=1))
    print(f"-> {FEATURES / 'style_auc.json'}")


if __name__ == "__main__":
    main()
