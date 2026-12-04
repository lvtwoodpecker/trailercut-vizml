"""Export what gets picked across all films, for the RQ1 page (viz/rq1.html).

The shot tables are lifts: the pick rate of a kind of shot divided by the pick rate of the average shot.
It also exports per-trailer measures by decade and across the 11 biggest genres (`decades`, `genres`).
Intervals are 95% from resampling films (not shots), so one film can't carry a result.
Uses the same shots as the model (logos/credits at the film's edges excluded, see model.EDGE).

Every row also carries a few example shots that made a trailer (film, trailer moment), which the
page links to the Trailer View.

Writes viz/data/rq1.json (gitignored, rebuilt in under a minute)

  python -m trailercut.rq1_export [--boot 300]
  python -m trailercut.rq1_export --only-genres   # recompute just `genres` into the existing rq1.json
  python -m trailercut.rq1_export --only-stars    # refresh just `stars` from star_experiment.json
"""
import argparse
import json

import numpy as np
import pandas as pd

from . import concepts
from . import movienet_io as mn
from .model import load
from .paths import FEATURES, LABELS, ROOT

OUT = ROOT / "viz" / "data" / "rq1.json"
EBM_LABEL = {"story_pos": "position in film", "shot_len": "shot length (s)", "visual_change": "visual change",
             "dlg_rate": "words per second", "scale_width": "shot width", "dlg_words": "words spoken"}
SCALES = {"scale_ecu": "extreme close-up", "scale_cu": "close-up", "scale_ms": "medium", "scale_fs": "full", "scale_ls": "long"}


def lift_table(df, key, boot, rng):
    """Lift and film-bootstrap CI for each value of df[key]."""
    films = df.imdb_id.unique()
    base_rate = df.in_trailer.mean()
    cnt = df.groupby(["imdb_id", key]).in_trailer.agg(["size", "sum"]).unstack(fill_value=0)
    n, pos = cnt["size"].reindex(films).fillna(0).values, cnt["sum"].reindex(films).fillna(0).values
    levels = list(cnt["size"].columns)
    tot_n, tot_pos = n.sum(1), pos.sum(1)
    draws = []
    for _ in range(boot):
        idx = rng.integers(0, len(films), len(films))
        rate = pos[idx].sum(0) / np.maximum(n[idx].sum(0), 1)
        draws.append(rate / (tot_pos[idx].sum() / tot_n[idx].sum()))
    draws = np.array(draws)
    lift = pos.sum(0) / np.maximum(n.sum(0), 1) / base_rate
    lo, hi = np.percentile(draws, [2.5, 97.5], axis=0)
    return [dict(level=lv if isinstance(lv, str) else float(lv), lift=float(l), lo=float(a), hi=float(b), n=int(m))
            for lv, l, a, b, m in zip(levels, lift, lo, hi, n.sum(0))]


_times = {}


def trailer_time(imdb_id, shot):
    """When the trailer shows this film shot (its first matched trailer shot), or None."""
    if imdb_id not in _times:
        p = FEATURES / "alignment" / f"{imdb_id}.csv"
        a = pd.read_csv(p, usecols=["t_start", "film_shot", "matched"]) if p.exists() else None
        _times[imdb_id] = {} if a is None else a[a.matched].groupby("film_shot").t_start.min().to_dict()
    return _times[imdb_id].get(shot)


# hand-picked example films per row ("<section>:<level>" -> IMDb IDs), shown before the automatic picks
CURATED = LABELS / "rq1_examples.json"
_curated = json.loads(CURATED.read_text()) if CURATED.exists() else {}


def examples(df, mask, k=3, seed=0, best=None, key=None):
    """A few shots of this kind that made a trailer, from different films, with the trailer moment
    they appear at, so the RQ1 page can link a row to the Trailer View. Random by default; with `best`
    (a column), the shots that score highest on it, so a concept's examples clearly show the concept."""
    pick = df.loc[mask & (df.in_trailer == 1), ["imdb_id", "shot_idx"] + ([best] if best else [])]
    pick = pick.sort_values(best, ascending=False) if best else pick.sample(frac=1, random_state=seed)
    prefer = _curated.get(key, [])
    if prefer:  # hand-picked films first, in their order; each still shows its best shot of this kind
        rank = {i: n for n, i in enumerate(prefer)}
        pick = pick.assign(_r=pick.imdb_id.map(rank).fillna(len(prefer))).sort_values("_r", kind="stable")
    out, seen = [], set()
    for r in pick.itertuples():
        if r.imdb_id in seen:
            continue
        t = trailer_time(r.imdb_id, int(r.shot_idx))
        if t is None:
            continue
        seen.add(r.imdb_id)
        out.append(dict(id=r.imdb_id, t=round(float(t), 1), film=mn.meta(r.imdb_id)["title"]))
        if len(out) == k:
            break
    return out


def with_examples(rows, df, key, section):
    for r in rows:
        r["ex"] = examples(df, df[key] == r["level"], key=f"{section}:{r['level']}")
    return rows


# trailer-level series by decade (1960s on; earlier decades have too few trailers), median per decade
# with a 95% interval from resampling that decade's trailers. A share uses the mean of a 0/1 column.
DECADE_FROM = 1960
DECADE_SERIES = [  # key, label, column, kind (median | share), unit (x: number, %: fraction)
    ("cuts", "cuts per minute", "cuts_per_min", "median", "x"),
    ("fast", "in the fast-cut style", "fast_style", "share", "%"),
    ("ending", "shots from the film's last quarter", "final_act_share", "median", "%"),
    ("found", "trailer shots found in the film", "match_rate", "median", "%"),
    # sound (trailer_sound.py)
    ("music", "time with music", "music_share", "median", "%"),
    ("dark", "dark music (scary or angry)", "dark_mood", "share", "%"),
    ("boom", "has booms or whooshes", "boom_whoosh", "share", "%"),
    ("orchestra", "has clear orchestra", "orchestra_clear", "share", "%"),
]


def decades(rng, boot=500):
    df = pd.read_csv(FEATURES / "clusters.csv")
    df["fast_style"] = (df.cluster_pacing == 1).astype(float)   # base pacing cluster 1: fast cuts
    snd = FEATURES / "trailer_sound.csv"
    if snd.exists():
        df = df.merge(pd.read_csv(snd), on="imdb_id", how="left")
        for c in ["dark_mood", "boom_whoosh", "orchestra_clear"]:
            df[c] = df[c].astype(float)
    df["dec"] = df.year // 10 * 10
    df = df[df.dec >= DECADE_FROM]
    out = []
    for key, label, col, kind, unit in DECADE_SERIES:
        if col not in df:
            continue
        pts = []
        for dec, g in df.groupby("dec"):
            v = g[col].dropna().values
            if len(v) < 10:
                continue
            f = np.mean if kind == "share" else np.median
            draws = [f(rng.choice(v, len(v))) for _ in range(boot)]
            pts.append(dict(dec=int(dec), v=float(f(v)), lo=float(np.percentile(draws, 2.5)), hi=float(np.percentile(draws, 97.5)), n=len(v)))
        out.append(dict(key=key, label=label, unit=unit, pts=pts))
    return out


# genres: the 11 with the most films (as in TrailerScope); a film counts in each of its genres. Picture on the
# first row, sound on the second, like the decades. A "pick" series is shot level: how often that kind of shot
# (the film's top 10% for the concept) makes the trailer vs that genre's average shot.
GENRE_N = 11
GENRE_SERIES = [  # key, label, column or concept, kind (median | share | pick), unit (x: number, %: fraction, lift)
    ("cuts", "cuts per minute", "cuts_per_min", "median", "x"),
    ("ending", "shots from the film's last quarter", "final_act_share", "median", "%"),
    ("kiss", "kiss shots picked", "c_kiss", "pick", "lift"),
    ("laugh", "laughing shots picked", "c_laugh", "pick", "lift"),
    ("music", "time with music", "music_share", "median", "%"),
    ("dark", "dark music (scary or angry)", "dark_mood", "share", "%"),
    ("boom", "has booms or whooshes", "boom_whoosh", "share", "%"),
    ("words", "words per minute", "words_per_min", "median", "x"),
]


def genres(df):
    tr = pd.read_csv(FEATURES / "clusters.csv")
    snd = FEATURES / "trailer_sound.csv"
    if snd.exists():
        tr = tr.merge(pd.read_csv(snd), on="imdb_id", how="left")
        for c in ["dark_mood", "boom_whoosh"]:
            tr[c] = tr[c].astype(float)
    names = tr.genres.str.split("|").explode().value_counts().head(GENRE_N).index.tolist()
    has = lambda frame, g: frame.genres.fillna("").str.split("|").apply(lambda l: g in l)
    shots = df.merge(tr[["imdb_id", "genres"]], on="imdb_id", how="left")
    in_g = {g: (has(tr, g), has(shots, g)) for g in names}
    out = []
    for key, label, col, kind, unit in GENRE_SERIES:
        pts = []
        for g in names:
            t, sh = in_g[g]
            if kind == "pick":
                d = shots[sh]
                v, n = d.in_trailer[d[f"rel_{col}"] >= 0.9].mean() / d.in_trailer.mean(), int(d.imdb_id.nunique())
            else:
                if col not in tr:
                    break
                x = tr.loc[t, col].dropna()
                v, n = (x.mean() if kind == "share" else x.median()), len(x)
            pts.append(dict(genre=g, v=float(v), n=n))
        if not pts:
            continue
        if kind == "pick":
            allv = 1.0   # the genre's own average shot
        else:
            x = tr[col].dropna()
            allv = float(x.mean() if kind == "share" else x.median())
        out.append(dict(key=key, label=label, unit=unit, all=allv, pts=sorted(pts, key=lambda p: -p["v"])))
    return out


# star power (negative result): pick rates with vs without billed actors on screen, and what the star
# features add to the model. Reads star_experiment.json (star_experiment.py); None if it hasn't been run.
STAR_ROWS = [("lead_on", "lead actor on screen"), ("top3_on", "a top-3 billed actor on screen"), ("person_on", "anyone on screen")]


def stars():
    path = FEATURES / "star_experiment.json"
    if not path.exists():
        return None
    d = json.loads(path.read_text())
    rows = [dict(level=label, rate_with=u["p_trailer_on"], rate_without=u["p_trailer_off"],
                 ratio=u["p_trailer_on"] / u["p_trailer_off"], share=u["share_on"])
            for key, label in STAR_ROWS if (u := d["univariate"].get(key))]
    dl = d["paired_delta"]["full+star vs full"]["r_prec"]
    return dict(films=d["n_films"], shots=d["n_shots"], rows=rows,
                model=dict(delta=dl["mean"], lo=dl["ci95"][0], hi=dl["ci95"][1]))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--boot", type=int, default=300)
    ap.add_argument("--only-genres", action="store_true", help="recompute only the genre section of an existing rq1.json")
    ap.add_argument("--only-stars", action="store_true", help="refresh only the star section of an existing rq1.json (no shot table load)")
    a = ap.parse_args()
    if a.only_stars:
        out = json.loads(OUT.read_text())
        out["stars"] = stars()
        if out["stars"] is None:
            out.pop("stars")
        OUT.write_text(json.dumps(out, allow_nan=False))
        print("->", OUT)
        return
    rng = np.random.default_rng(0)
    df = load(pcs=2)  # only need the context/relative features here
    if a.only_genres:
        out = json.loads(OUT.read_text())
        out["genres"] = genres(df)
        OUT.write_text(json.dumps(out, allow_nan=False))
        print("->", OUT)
        return
    out = dict(n_shots=len(df), n_films=int(df.imdb_id.nunique()), positive_rate=float(df.in_trailer.mean()))

    df["pos_bin"] = (np.clip(df.story_pos, 0, 0.9999) * 20).astype(int) / 20 + 0.025
    out["story"] = with_examples(lift_table(df, "pos_bin", a.boot, rng), df, "pos_bin", "story")
    df["scale"] = df[list(SCALES)].idxmax(axis=1).map(SCALES)
    out["scale"] = sorted(with_examples(lift_table(df, "scale", a.boot, rng), df, "scale", "scale"), key=lambda r: list(SCALES.values()).index(r["level"]))
    quint = lambda c, names: pd.cut(df[c], [0, 0.2, 0.4, 0.6, 0.8, 1.0], labels=names, include_lowest=True).astype(str)
    df["len_q"] = quint("rel_shot_len", ["shortest 20%", "short", "middle", "long", "longest 20%"])
    out["length"] = with_examples(lift_table(df, "len_q", a.boot, rng), df, "len_q", "length")
    df["distinct_q"] = quint("rel_distinct", ["most typical 20%", "typical", "middle", "unusual", "most unusual 20%"])
    out["distinct"] = with_examples(lift_table(df, "distinct_q", a.boot, rng), df, "distinct_q", "distinct")
    # only films with subtitles: without them, dialogue is unknown rather than absent
    dd = df[df.dlg_has.notna()].copy()
    dd["dialogue"] = np.where(dd.dlg_has > 0, "has dialogue", "no dialogue")
    out["dialogue"] = with_examples(lift_table(dd, "dialogue", a.boot, rng), dd, "dialogue", "dialogue")
    out["dialogue_films"] = int(dd.imdb_id.nunique())
    # concept: shots in the film's top 10% for that concept vs the rest
    rows = []
    for c in concepts.CONTENT:
        df["_top"] = np.where(df[f"rel_{c}"] >= 0.9, "top", "rest")
        t = {r["level"]: r for r in lift_table(df, "_top", a.boot, rng)}["top"]
        rows.append(dict(t, level=c.removeprefix("c_").replace("_", " "), ex=examples(df, df["_top"] == "top", best=c, key="content:" + c.removeprefix("c_").replace("_", " "))))
    out["content"] = sorted(rows, key=lambda r: -r["lift"])
    for k in ["length", "distinct", "dialogue"]:
        order = {"length": ["shortest 20%", "short", "middle", "long", "longest 20%"],
                 "distinct": ["most typical 20%", "typical", "middle", "unusual", "most unusual 20%"],
                 "dialogue": ["no dialogue", "has dialogue"]}[k]
        out[k] = sorted(out[k], key=lambda r: order.index(r["level"]))

    ev = FEATURES / "model_eval.json"
    if ev.exists():
        k0 = json.loads(ev.read_text())["k0"]
        out["models"] = [dict(name=n, lift=k0[n]["lift"]) for n in ["random", "position_only", "length_only", "clip_only", "readable", "full"]]
    ebm = FEATURES / "model_ebm.json"
    if ebm.exists():  # glass-box curves: odds of making the trailer as each feature changes
        e = json.loads(ebm.read_text())
        top = sorted(e["curves"], key=lambda n: -e["curves"][n]["importance"])[:6]
        out["ebm"] = []
        for name in top:
            c = e["curves"][name]
            edges, score = np.array(c["x"], dtype=float), np.exp(c["score"])
            lo, hi = df[name].quantile([0.01, 0.99])
            keep = (edges[:-1] >= lo) & (edges[:-1] <= hi)
            r4 = lambda a: [round(float(v), 4) for v in np.asarray(a)[keep]]
            # x = bin start, x_end = bin end (capped at the 99th percentile), so the last bin draws as a
            # step, not a spike at the edge;
            # concept scores are raw CLIP similarities, so the page shows them as low -> high only
            cur = dict(name=EBM_LABEL.get(name, name.removeprefix("c_").replace("_", " ")), x=r4(edges[:-1]),
                       x_end=r4(np.minimum(edges[1:], hi)), y=r4(score), concept=name.startswith("c_"))
            if "lo" in c:  # band (spread over the outer bags) and shots per bin (support)
                cur.update(lo=r4(np.exp(c["lo"])), hi=r4(np.exp(c["hi"])))
            # shots per bin, counted on the same shots as everything else on the page (support for the curve)
            cur["n"] = [int(v) for v in np.histogram(df[name].dropna(), bins=edges)[0][keep]]
            out["ebm"].append(cur)
        out["ebm_lift"] = e["metrics"]["lift"]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    ho = FEATURES / "model_heldout.json"
    if ho.exists():   # the locked test (films never trained on) and story position's paired test
        h = json.loads(ho.read_text())
        # position's paired test on all films, each scored out of fold: on the 217 locked films alone the gain is too
        # small to see (+0.10 before the 2026-12-02 swaps, +0.01 after), on all films it's clear (p < 1e-5)
        p = h["position_all_films"]["full_vs_without_position"]
        m = h["locked_test"]["models"]
        out["heldout"] = dict(test_films=h["locked_test"]["test_films"], full=m["full"]["lift"],
                              position_gain=p["lift_diff"], position_ci=p["ci"], position_p=p["t_test_p"],
                              # prec: share of the model's picks (as many as the trailer used) that were in the trailer
                              models=[dict(name=n, lift=m[n]["lift"], prec=m[n]["r_prec"])
                                      for n in ["random", "position_only", "length_only", "clip_only", "readable", "full"]])
    # how deep into the film trailers reach: per trailer, its deepest matched shot and its 90th percentile
    # (the last 1% of the film is left out, as in the model: end credits can match a trailer's title cards)
    deep = []
    for p in sorted((FEATURES / "alignment").glob("*.csv")):
        al = pd.read_csv(p, usecols=["matched", "film_story_pos"])
        s = al.film_story_pos[al.matched].dropna()
        s = s[s <= 0.99]
        if len(s) >= 5:
            deep.append((s.max(), s.quantile(0.9)))
    deep = np.array(deep)
    out["depth"] = dict(trailers=len(deep), median_deepest=float(np.median(deep[:, 0])),
                        reach_last_10=float((deep[:, 0] > 0.9).mean()), median_p90=float(np.median(deep[:, 1])))
    out["decades"] = decades(rng)
    out["genres"] = genres(df)
    if (st := stars()) is not None:
        out["stars"] = st
    OUT.write_text(json.dumps(out, allow_nan=False))
    print("->", OUT)


if __name__ == "__main__":
    main()
