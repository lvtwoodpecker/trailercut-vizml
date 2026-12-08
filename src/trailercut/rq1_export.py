"""Export what gets picked across all films, for the RQ1 page (viz/rq1.html).

The shot tables are lifts: the pick rate of a kind of shot divided by the pick rate of the average shot.
It also exports per-trailer measures by decade (`decades`, line charts only), every genre with enough trailers
against all trailers (`genres`, with the typical shape of a trailer from the video model's 10 s craft judgments in
`genres.shape`), and, once the cluster run has written data/cache/av_judge/spoiler/, how much of the story trailers
give away (`spoilers`; left out while that folder is missing or empty).
Intervals are 95% from resampling films (not shots), so one film can't carry a result.
Uses the same shots as the model (logos/credits at the film's edges excluded, see model.EDGE).

Every row also carries a few example shots that made a trailer (film, trailer moment), which the
page links to the Trailer View.

Writes viz/data/rq1.json (gitignored, rebuilt in under a minute)

  python -m trailercut.rq1_export [--boot 300]
  python -m trailercut.rq1_export --only-genres   # recompute just `genres` into the existing rq1.json
  python -m trailercut.rq1_export --only-trailers # recompute decades, genres and spoilers (no shot table)
  python -m trailercut.rq1_export --only-models   # refresh the model chart (cross-validated precision)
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
EBM_LABEL = {"dlg_sentiment": "dialogue tone", "c_laugh": "laughing", "c_scream": "screaming", "story_pos": "position in film", "shot_len": "shot length", "visual_change": "visual change",
             "dlg_rate": "speech pace", "scale_width": "shot width", "dlg_words": "words spoken"}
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
    ("opening", "shots from the film's first quarter", "first_act_share", "median", "%"),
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


# genres: every genre with at least GENRE_MIN trailers, each against all trailers. Every measure is a share of
# trailers (TrailerScope's style groups and the sound tags), so a difference reads in percentage points; the
# interval is 95% from resampling that genre's trailers. A film counts in each of its genres. Genres are sorted by
# their mean difference over the measures (most of these traits first); measures are ordered so related ones sit
# together (fast cuts, the least related to the rest, last).
GENRE_MIN = 50   # 15 genres; the next one down (Music) has 25
GENRE_MEASURES = [  # key, label, rule on the trailer table (clusters.csv + trailer_sound.csv)
    ("intense", "intense", lambda t: t.cluster_all == 1),               # TrailerScope All: Intense
    ("action", "action on screen", lambda t: t.cluster_visual == 1),            # Visuals: Action & intensity cues
    ("dark", "dark music", lambda t: t.dark_mood.astype(float) == 1),
    ("boom", "booms, whooshes", lambda t: t.boom_whoosh.astype(float) == 1),
    ("late", "late-film shots", lambda t: t.cluster_story == 1),    # Story: Late-act / climax-leaning
    ("quiet", "little dialogue", lambda t: t.cluster_talk == 0),                # Dialogue density: Quiet
    ("dynamic", "quiet-to-loud", lambda t: t.cluster_audio == 0),         # Sound: Dynamic (quiet-to-loud)
    ("fast", "fast cuts", lambda t: t.cluster_pacing == 1),                     # Pacing: Fast-cut
]


def genre_has(frame, g):
    return frame.genres.fillna("").str.split("|").apply(lambda l: g in l)


def genres(rng=None, boot=1000):
    rng = rng if rng is not None else np.random.default_rng(0)
    tr = pd.read_csv(FEATURES / "clusters.csv")
    snd = FEATURES / "trailer_sound.csv"
    tr = tr.merge(pd.read_csv(snd), on="imdb_id", how="left") if snd.exists() else tr
    measures, vals = [], {}
    for key, label, rule in GENRE_MEASURES:
        try:
            v = rule(tr).astype(float).values
        except AttributeError:   # a source table is missing
            continue
        vals[key] = v
        measures.append(dict(key=key, label=label, all=float(v.mean())))
    names = tr.genres.fillna("").str.split("|").explode().value_counts()
    groups = []
    for g in names[names >= GENRE_MIN].index:
        idx = np.flatnonzero(genre_has(tr, g).values)
        draws = rng.integers(0, len(idx), (boot, len(idx)))
        rows = []
        for m in measures:
            v = vals[m["key"]][idx]
            d = v[draws].mean(1) - m["all"]
            rows.append(dict(key=m["key"], v=float(v.mean()), d=float(v.mean() - m["all"]),
                             lo=float(np.percentile(d, 2.5)), hi=float(np.percentile(d, 97.5))))
        groups.append(dict(genre=g, n=len(idx), vals=rows))
    groups.sort(key=lambda gr: -np.mean([v["d"] for v in gr["vals"]]))
    return dict(measures=measures, groups=groups, trailers=len(tr), min_n=GENRE_MIN, shape=shape(), card=genre_card(tr))


# the Findings genre card (`genres.card`, added next to the older keys so the production page still reads this
# file): eight genres, two charts. Cuts per minute per trailer (10/25/50/75/90th percentiles plus every trailer,
# rounded) and each trailer's strongest music mood (trailer_sound.py: AudioSet tagger, ranked against all
# trailers) as shares of the genre's trailers. One order for both charts: most scary or angry music first.
CARD_GENRES = ["Comedy", "Drama", "Action", "Adventure", "Family", "Romance", "Sci-Fi", "Horror"]
CARD_MOODS = ["scary", "angry", "sad", "tender", "happy", "funny"]


def genre_card(tr):
    if "mood" not in tr or "cuts_per_min" not in tr:
        return None
    q = lambda v: [round(float(p), 2) for p in np.percentile(v, [10, 25, 50, 75, 90])]
    share = lambda m: {k: round(float((m == k).mean()), 4) for k in CARD_MOODS}
    cut, mood = tr.cuts_per_min.astype(float), tr.mood
    rows = []
    for g in CARD_GENRES:
        has = genre_has(tr, g).values & cut.notna().values
        rows.append(dict(genre=g, n=int(has.sum()), q=q(cut[has]), cuts=[round(float(v), 1) for v in cut[has]],
                         mood=share(mood[has])))
    rows.sort(key=lambda r: -(r["mood"]["scary"] + r["mood"]["angry"]))
    ok = cut.notna().values
    return dict(order=[r["genre"] for r in rows], moods=CARD_MOODS, rows=rows,
                all=dict(n=int(ok.sum()), q=q(cut[ok]), mood=share(mood[ok])))


# the shape of a trailer: the video model (av_judge --mode craft) judged each 10 s piece of each trailer: its job
# (setup, conflict, title cards, montage). Each piece sits at its middle as a share of the trailer's length;
# SHAPE_BINS bins from start to end, and in each the share of all trailers' pieces with each job.
# STALE: trailers whose video was swapped after the craft run (their judgments describe the old video).
# (empty since the 16 swapped trailers were rerun on 2026-12-04)
CRAFT_STALE = set()
SHAPE_BINS = 10
ROLE_GROUP = {"setup": "setup", "conflict": "conflict", "climax": "conflict", "montage": "montage",
              "title": "cards", "credits": "cards", "logo": "cards", "button": "cards", "other": "setup"}


def shape():
    """The typical shape of a trailer; None without craft data."""
    path = FEATURES / "av_judge_craft.csv"
    if not path.exists():
        return None
    d = pd.read_csv(path).drop(columns="genres")   # the model's own genre guesses; IMDb genres come from clusters
    d = d[~d.imdb_id.isin(CRAFT_STALE)]
    d = d.merge(pd.read_csv(FEATURES / "clusters.csv", usecols=["imdb_id", "duration", "genres"]), on="imdb_id")
    mid = d.t0 + np.minimum(10, d.duration - d.t0).clip(lower=0) / 2
    d["bin"] = (np.clip(mid / d.duration, 0, 0.9999) * SHAPE_BINS).astype(int)
    d["grp"] = d.role.map(ROLE_GROUP).fillna("setup")
    pts = []
    for b in range(SHAPE_BINS):
        x = d[d.bin == b]
        share = x.grp.value_counts(normalize=True)
        pts.append(dict(x=round((b + 0.5) / SHAPE_BINS, 3), n=len(x),
                        role={k: round(float(share.get(k, 0)), 3) for k in ["conflict", "montage", "setup", "cards"]}))
    return dict(trailers=int(d.imdb_id.nunique()), pieces=len(d), left_out=len(CRAFT_STALE), bins=SHAPE_BINS, pts=pts)


# spoilers: the video model watched each 30 s piece of the trailer next to the film's plot points
# (plot_points.csv, level 0 setup to 3 ending) and said which points the piece shows (av_judge --mode spoiler).
# Per trailer: the share of each level's points shown anywhere in it, and whether it shows any ending point.
# None while the cluster run hasn't written its cache.
SPOILER_JUDGE_ON = False   # see the note where spoilers() is called
SPOILER_LEVELS = ["setup", "how it develops", "a major turn", "the ending"]
SPOILER_MIN = 10   # trailers a decade or genre needs to get a bar
SPOILER_GENRES = 8   # the genres with the most judged trailers


def spoilers(rng=None, boot=1000):
    from .av_judge import MODES, parse_spoiler
    from .paths import CACHE, dropped
    folder = CACHE / "av_judge" / "spoiler"
    files = sorted(folder.glob("*.json")) if folder.exists() else []
    pp = FEATURES / "plot_points.csv"
    if not files or not pp.exists():
        return None
    rng = rng if rng is not None else np.random.default_rng(0)
    points = {i: dict(zip(g.point, g.level)) for i, g in pd.read_csv(pp).groupby("imdb_id")}
    gone, rows = dropped(), []
    for f in files:
        if f.stem in gone or f.stem not in points:
            continue
        rec = json.loads(f.read_text())
        if rec.get("prompt_version") != MODES["spoiler"]["version"]:
            continue
        parsed = [r for r in (parse_spoiler(c["raw"]) for c in rec.get("pieces", [])) if r]
        if not parsed:
            continue
        lv = points[f.stem]
        shown = {s for r in parsed for s in r["shows"] if s in lv}
        row = dict(imdb_id=f.stem, shown=len(shown) / len(lv), end=float(any(lv[s] == 3 for s in shown)))
        for L in range(4):
            have = [p for p, l in lv.items() if l == L]
            row[f"l{L}"] = len([p for p in have if p in shown]) / len(have) if have else np.nan
        rows.append(row)
    if not rows:
        return None
    t = pd.DataFrame(rows).merge(pd.read_csv(FEATURES / "clusters.csv", usecols=["imdb_id", "year", "genres"]),
                                 on="imdb_id", how="left")

    def mean_ci(v):
        v = np.asarray(v, dtype=float)
        v = v[~np.isnan(v)]
        draws = v[rng.integers(0, len(v), (boot, len(v)))].mean(1)
        return dict(v=float(v.mean()), lo=float(np.percentile(draws, 2.5)), hi=float(np.percentile(draws, 97.5)), n=len(v))

    levels = [dict(level=L, label=SPOILER_LEVELS[L], **mean_ci(t[f"l{L}"])) for L in range(4) if t[f"l{L}"].notna().any()]
    t["dec"] = t.year // 10 * 10
    decs = [dict(dec=int(k), label=f"{str(int(k))[2:]}s", **mean_ci(g.end), shown=float(g.shown.mean()))
            for k, g in t[t.dec >= DECADE_FROM].groupby("dec") if len(g) >= SPOILER_MIN]
    names = t.genres.str.split("|").explode().value_counts()
    gens = [dict(label=g, **mean_ci(t.end[genre_has(t, g)]), shown=float(t.shown[genre_has(t, g)].mean()))
            for g in names[names >= SPOILER_MIN].head(SPOILER_GENRES).index]
    return dict(trailers=len(t), shown=mean_ci(t.shown), ending=mean_ci(t.end), levels=levels, decades=decs,
                genres=sorted(gens, key=lambda r: -r["v"]))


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
    # example trailer moments with that person on screen, so the table can link to the Trailer View like the others
    from .star_features import attach
    shots = attach(pd.read_parquet(FEATURES / "film_shots.parquet", columns=["imdb_id", "shot_idx", "in_trailer"]))
    for r, (key, _) in zip(rows, [k for k in STAR_ROWS if k[0] in d["univariate"]]):
        r["ex"] = examples(shots, shots[key] == 1, key=f"stars:{key}")
    dl = d["paired_delta"]["full+star vs full"]["r_prec"]
    return dict(films=d["n_films"], shots=d["n_shots"], rows=rows,
                model=dict(delta=dl["mean"], lo=dl["ci95"][0], hi=dl["ci95"][1]), sample=star_sample())


# the feature appendix's "who's on screen" examples: a few shots of one film with MovieNet's person boxes on the
# middle still (the one the site's film thumbnail sheet shows), and the flags we set from them
STAR_SAMPLE_FILM = "tt0468569"
STAR_SAMPLE_SHOTS = [383, 597, 859, 247, 41, 585]   # lead (2), top-3 cast but not the lead (2), a person nobody named, no box


def star_sample(imdb_id=STAR_SAMPLE_FILM, shot_ids=STAR_SAMPLE_SHOTS):
    from .paths import MOVIENET
    from .star_features import film_star
    ann = json.loads((MOVIENET / "annotation" / f"{imdb_id}.json").read_text())["cast"]
    billed = json.loads((MOVIENET / "meta" / f"{imdb_id}.json").read_text())["cast"][:3]
    names = {c["id"]: c["name"] for c in billed}
    flags = film_star(imdb_id).set_index("shot_idx")
    shots = mn.shots(imdb_id).set_index("shot_idx")
    hit = pd.read_parquet(FEATURES / "film_shots.parquet", columns=["imdb_id", "shot_idx", "in_trailer"],
                          filters=[("imdb_id", "==", imdb_id)]).set_index("shot_idx").in_trailer
    out = []
    for sh in shot_ids:
        boxes = []
        for d in ann:
            if d["shot_idx"] != sh or d["img_idx"] != 1 or not d.get("body"):
                continue
            W, H = d["resolution"]
            x0, y0, x1, y1 = d["body"]["bbox"]
            pid = d.get("pid") or ""
            boxes.append(dict(x0=round(max(0, x0) / W, 4), y0=round(max(0, y0) / H, 4), x1=round(min(W, x1) / W, 4),
                              y1=round(min(H, y1) / H, 4), pid=pid if pid.startswith("nm") else None,
                              name=names.get(pid) if pid.startswith("nm") else None))
        f = flags.loc[sh] if sh in flags.index else None
        out.append(dict(shot=sh, t=round(float(shots.loc[sh].t_start), 1), len=round(float(shots.loc[sh].shot_len), 1),
                        in_trailer=bool(hit.get(sh, 0)), boxes=boxes,
                        lead_on=int(f.lead_on) if f is not None else 0, top3_on=int(f.top3_on) if f is not None else 0,
                        person_on=int(f.person_on) if f is not None else 0))
    raw = [d for d in ann if d["shot_idx"] == shot_ids[0]][:2]   # what MovieNet's file looks like, for the first example
    return dict(id=imdb_id, title=mn.meta(imdb_id)["title"], billed=[dict(id=c["id"], name=c["name"]) for c in billed],
                shots=out, raw=raw)


def trailer_sections(out):
    """The trailer-level sections: decades (every entry a line chart with `pts`, which the older production page
    also reads), genres (with the shape of a trailer) and spoilers (left out when its data isn't there). Keys from
    older exports (the top-level `shape`, `decades_arc`) are dropped."""
    out["decades"] = decades(np.random.default_rng(0))   # own seed: same intervals with or without --only-trailers
    out["genres"] = genres()
    for key in ("shape", "decades_arc"):
        out.pop(key, None)
    # the spoiler judge's answers failed their validity checks (docs/results.md, 2026-12-05), so they stay off the site
    sp = spoilers() if SPOILER_JUDGE_ON else None
    if sp is None:
        out.pop("spoilers", None)
    else:
        out["spoilers"] = sp


def model_sections(out):
    """The model chart: cross-validated precision per set of inputs (model_eval.json, model_report.json)."""
    ev = FEATURES / "model_eval.json"
    if ev.exists():
        k0 = json.loads(ev.read_text())["k0"]
        # the model chart: 5-fold cross-validation over all films (folds grouped by film), the headline number;
        # prec = share of the model's picks (as many as the trailer used) that were in the trailer
        out["models"] = [dict(name=n, lift=k0[n]["lift"], prec=k0[n]["prec_at_k"])
                         for n in ["random", "position_only", "length_only", "clip_only", "readable", "full"]]
        rep = FEATURES / "model_report.json"
        if rep.exists():
            r = json.loads(rep.read_text())
            out["models_cv"] = dict(folds=r["folds"], clip_pcs=r["clip_pcs"])


# the Findings "Effect of each feature" panels, in grid order (3 a row): picked by hand for a clear story, from the
# EBM's curves (model_ebm.json has all 35). Position in the film is left out: the chart beside it already shows it
FULL_RANGE = {"dlg_sentiment"}
EBM_SHOW = ["shot_len", "c_laugh", "c_scream", "visual_change", "c_crying", "dlg_sentiment"]


def ebm_section(out, df):
    ebm = FEATURES / "model_ebm.json"
    if ebm.exists():  # glass-box curves: odds of making the trailer as each feature changes
        e = json.loads(ebm.read_text())
        out["ebm"] = []
        for name in EBM_SHOW:
            c = e["curves"][name]
            edges, score = np.array(c["x"], dtype=float), np.exp(c["score"])
            # trimmed to the middle 98% of shots, except a score with fixed ends (VADER's -1 to 1), whose ends are the point
            lo, hi = (-1.0, 1.0) if name in FULL_RANGE else df[name].quantile([0.01, 0.99])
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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--boot", type=int, default=300)
    ap.add_argument("--only-genres", action="store_true", help="recompute only the genre section of an existing rq1.json")
    ap.add_argument("--only-stars", action="store_true", help="refresh only the star section of an existing rq1.json (no shot table load)")
    ap.add_argument("--only-models", action="store_true", help="refresh only the model chart of an existing rq1.json")
    ap.add_argument("--only-ebm", action="store_true", help="refresh only the EBM curves (Effect of each feature) of an existing rq1.json")
    ap.add_argument("--only-trailers", action="store_true",
                    help="recompute only the trailer-level sections (decades, genres, spoilers) of an existing rq1.json")
    a = ap.parse_args()
    if a.only_genres or a.only_trailers:   # trailer tables only, no shot table
        out = json.loads(OUT.read_text())
        if a.only_trailers:
            trailer_sections(out)
        else:
            out["genres"] = genres()
        OUT.write_text(json.dumps(out, allow_nan=False))
        print("->", OUT)
        return
    if a.only_models:
        out = json.loads(OUT.read_text())
        model_sections(out)
        OUT.write_text(json.dumps(out, allow_nan=False))
        print("->", OUT)
        return
    if a.only_stars:
        out = json.loads(OUT.read_text())
        out["stars"] = stars()
        if out["stars"] is None:
            out.pop("stars")
        OUT.write_text(json.dumps(out, allow_nan=False))
        print("->", OUT)
        return
    if a.only_ebm:
        out = json.loads(OUT.read_text())
        ebm_section(out, load(pcs=2))
        OUT.write_text(json.dumps(out, allow_nan=False))
        print("->", OUT)
        return
    rng = np.random.default_rng(0)
    df = load(pcs=2)  # only need the context/relative features here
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

    model_sections(out)
    ebm_section(out, df)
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
    trailer_sections(out)
    if (st := stars()) is not None:
        out["stars"] = st
    OUT.write_text(json.dumps(out, allow_nan=False))
    print("->", OUT)


if __name__ == "__main__":
    main()
