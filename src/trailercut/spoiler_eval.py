"""Spoiler redo: the shared pilot sample, its controls, and the answer format every judge writes.

What we measure is how much story a trailer reveals, not harm (docs/design.md, "Spoiler judge redo"). Each plot
point (plot_judge --job points) has a severity, its level 0-3: premise, development, major turn, ending. A judge
says how exposed each point is in a trailer:
  0 absent   nothing from that moment
  1 glimpse  footage from the scene, but the outcome can't be inferred
  2 shown    the outcome is on screen
  3 stated   dialogue, voiceover or a title card says it
Spoiler = level >= 2 and exposure >= 2; exposure 1 is reported as "teased". A judge that only answers yes/no
writes exposure 2 for yes and 0 for no (and says so in its arm name).

Every judge runs on the same pilot and the same controls:
  pilot     100 trailers with plot points, alignment and film subtitles: 50 of the 297 films with MovieNet's
            shot-aligned plot paragraphs (human timings to check against) and 50 others, both spread over decades
  decoys    4 plot points from another film that shares a genre, asked next to the real ones (any yes is wrong)
  mismatch  10 pilot trailers get another pilot film's points instead of their own (any yes is a prior or a
            hallucination; the one control that catches a model answering from memory of famous plots)
Pass bars before a full run: decoy yes < 5%, mismatch yes < 5%, yes on pieces with no film footage < 10%.

Answer format, data/features/spoiler_{arm}.csv, one row per (trailer, point[, piece]):
  arm, trailer_id, points_from (the film the point belongs to), point (number within that film, from 1),
  kind (real | decoy | mismatch), t0 (piece start in s, or -1 for a whole-trailer answer),
  exposure (0-3), evidence (short text: a quote, a timestamp, or the matched film time)

Human gold set: about 80 (trailer, point) pairs from the pilot's real points, 20 per level (by the plot judge's
level), 2 points per trailer so a labeler watches about 40 trailers, not 80. The 10 mismatch trailers are left
out (judges never answer their own points). Pairs of one trailer sit next to each other; every labeler gets the
same order. spoiler_label serves the page and saves labels/spoiler_gold_{name}.json after every answer. Rubric:
  Q1 is the point stated or implied by the blurb? yes -> severity 0, straight to Q5 (exposure is moot: the
     viewer already knows it from the blurb)
  Q2 does it resolve the central conflict or show the final state? yes -> 3
  Q3 an irreversible change in a character's state, or a hidden identity or motive revealed? yes -> 2, no -> 1
  Q4 could someone who only watched this trailer (plus the blurb) answer what happens here?
     no -> 0, footage from the scene but not the outcome -> 1, could guess (a hint) -> 1, shown -> 2,
     said or written on screen -> 3
  Q5 confidence 1-3; plus an optional note and trailer time

Scoring (--score), with any number of labelers and arm files:
  agreement  quadratic-weighted kappa on severity, Cohen's kappa on exposure (pairs every labeler finished).
             Consensus: agree -> that value; disagree -> flagged and listed, the lower one is used (severity
             and exposure). With one labeler that labeler's answers are the consensus.
  controls   per arm, "yes" means exposure >= 1 (a glimpse of a decoy's scene is as wrong as showing it).
             Decoy and mismatch rates are per (trailer, point) after taking the max over pieces, so piece and
             whole-trailer arms compare; the no-footage rate is per piece (t0 >= 0): the share of pieces whose
             30 s window has no matched film shot (alignment csv) that still claim a real point.
  gold       piece answers reduced to one per (trailer, point) by max exposure, then against the consensus:
             exposure accuracy and quadratic-weighted kappa (pairs with a gold exposure), precision/recall of
             "spoiler" (predicted: plot judge level >= 2 and exposure >= 2; gold: consensus severity >= 2 and
             exposure >= 2) and of "any exposure >= 1", 95% bootstrap CIs resampling trailers.

  python -m trailercut.spoiler_eval --pilot     # writes data/features/spoiler_pilot.json
  python -m trailercut.spoiler_eval --gold      # writes data/features/spoiler_gold_pairs.json
  python -m trailercut.spoiler_eval --score     # writes data/features/spoiler_scores.json
  python -m trailercut.spoiler_eval --selftest  # runs the scorer on fake labels and a fake arm, in a temp dir
"""
import argparse
import hashlib
import itertools
import json
import tempfile
from pathlib import Path

import numpy as np
import pandas as pd

from .paths import DATA, FEATURES, LABELS, dropped

PILOT = FEATURES / "spoiler_pilot.json"
GOLD = FEATURES / "spoiler_gold_pairs.json"
SCORES = FEATURES / "spoiler_scores.json"
EXPOSURE = ["absent", "glimpse", "shown", "stated"]
COLUMNS = ["arm", "trailer_id", "points_from", "point", "kind", "t0", "exposure", "evidence"]
PIECE = 30          # seconds in a judge's trailer piece
BARS = dict(decoy=0.05, mismatch=0.05, no_footage=0.10)
Q4 = dict(none=0, scene=1, hint=1, shown=2, said=3)   # the labeling page's exposure answers


def candidates():
    """Films with plot points, an alignment and subtitles, minus swapped-out trailers."""
    pts = set(pd.read_csv(FEATURES / "plot_points.csv").imdb_id)
    aligned = {p.stem for p in (FEATURES / "alignment").glob("*.csv")}
    subs = {p.name.split(".")[0] for p in (DATA / "movienet" / "subtitle").glob("*")}
    paras = set(pd.read_csv(FEATURES / "plot_paras.csv").imdb_id)
    ids = sorted((pts & aligned & subs) - set(dropped()))
    return ids, paras


def spread(ids, n, meta, rng):
    """n of ids, spread over decades: an even share per decade, the rest at random."""
    m = meta.loc[[i for i in ids if i in meta.index]].copy()
    m["dec"] = m.year // 10 * 10
    per = max(1, n // m.dec.nunique())
    take = []
    for _, g in m.groupby("dec"):
        take += list(rng.choice(g.index, min(per, len(g)), replace=False))
    rest = [i for i in m.index if i not in take]
    take += list(rng.choice(rest, n - len(take), replace=False)) if len(take) < n else []
    return sorted(take[:n])


def build_pilot(n=100, seed=0, decoys_per=4, mismatches=10):
    rng = np.random.default_rng(seed)
    ids, paras = candidates()
    meta = pd.read_csv(FEATURES / "clusters.csv", usecols=["imdb_id", "year", "genres"]).set_index("imdb_id")
    with_paras = spread([i for i in ids if i in paras], n // 2, meta, rng)
    others = spread([i for i in ids if i not in paras], n - len(with_paras), meta, rng)
    pilot = sorted(with_paras + others)
    pts = pd.read_csv(FEATURES / "plot_points.csv")
    npts = pts.groupby("imdb_id").point.max()
    genres = {i: set(str(g).split("|")) for i, g in meta.genres.items()}
    all_ids = sorted(npts.index)
    decoys = {}
    for i in pilot:   # another film that shares a genre (harder than a random film), its points at random
        pool = [j for j in all_ids if j != i and genres.get(j, set()) & genres.get(i, set())] or [j for j in all_ids if j != i]
        j = str(rng.choice(pool))
        decoys[i] = dict(film=j, points=sorted(int(p) for p in rng.choice(np.arange(1, npts[j] + 1), decoys_per, replace=False)))
    swap = sorted(str(x) for x in rng.choice(pilot, mismatches, replace=False))
    order = list(rng.permutation(swap))
    mismatch = {a: order[(k + 1) % len(order)] for k, a in enumerate(order)}   # a cycle: nobody keeps their own
    return dict(seed=seed, trailers=pilot, with_paras=with_paras, decoys=decoys, mismatch=mismatch)


def pilot():
    return json.loads(PILOT.read_text())




# ---- human gold set ----

def build_gold(per_level=20, per_trailer=2, seed=0):
    """About 4 * per_level real (trailer, point) pairs, per_trailer of them per trailer (different levels), levels
    balanced by the plot judge's level. If a level runs short the others make up the total."""
    rng = np.random.default_rng(seed)
    p = pilot()
    pts = pd.read_csv(FEATURES / "plot_points.csv")
    ids = [i for i in p["trailers"] if i not in p["mismatch"]]
    order = [str(i) for i in rng.permutation(ids)]
    by = {i: g for i, g in pts[pts.imdb_id.isin(ids)].groupby("imdb_id")}
    want = {lv: per_level for lv in range(4)}
    total = 4 * per_level
    picked = {i: [] for i in order}

    def pick(i, lv):
        g = by[i]
        free = g[(g.level == lv) & ~g.point.isin([r["point"] for r in picked[i]])]
        r = free.iloc[int(rng.integers(len(free)))]
        picked[i].append(dict(trailer_id=i, point=int(r.point), level=int(lv), text=str(r.text)))

    for i in order:   # first pass: per_trailer distinct levels per trailer, neediest level first
        if sum(want.values()) == 0:
            break
        if i not in by:
            continue
        have = set(by[i].level)
        levels = [lv for lv in rng.permutation(4) if want[lv] > 0 and lv in have]
        for lv in sorted(levels, key=lambda lv: -want[lv])[:per_trailer]:
            pick(i, int(lv))
            want[lv] -= 1
    n = sum(map(len, picked.values()))
    for i in sorted(order, key=lambda i: len(picked[i])):   # a short level: fill the total from the others
        if n >= total:
            break
        if i not in by:
            continue
        counts = {lv: sum(r["level"] == lv for v in picked.values() for r in v) for lv in range(4)}
        g = by[i][~by[i].point.isin([r["point"] for r in picked[i]])]
        if len(g):
            pick(i, int(min(set(g.level), key=lambda lv: counts[lv])))
            n += 1
    pairs = []
    for i in order:   # a trailer's pairs sit together, shuffled within the trailer
        pairs += [picked[i][k] for k in rng.permutation(len(picked[i]))]
    return dict(seed=seed, per_level=per_level, per_trailer=per_trailer, pairs=pairs)


def gold_pairs():
    return json.loads(GOLD.read_text())["pairs"]


def pair_key(r):
    return f"{r['trailer_id']}:{int(r['point'])}"


def pairs_hash(pairs):
    return hashlib.sha1(" ".join(pair_key(r) for r in pairs).encode()).hexdigest()[:12]


def codes(rec):
    """(severity, exposure) from one finished answer on the labeling page, None if unfinished. Exposure is None
    when the blurb already gives the point away."""
    if not rec or rec.get("blurb") is None or rec.get("conf") is None:
        return None
    if rec["blurb"]:
        return 0, None
    if rec.get("end") is None or (not rec["end"] and rec.get("turn") is None) or rec.get("q4") not in Q4:
        return None
    return (3 if rec["end"] else 2 if rec["turn"] else 1), Q4[rec["q4"]]


def load_labelers(files):
    """{name: {pair key: (severity, exposure, confidence)}}, finished answers only."""
    out = {}
    for f in files:
        d = json.loads(Path(f).read_text())
        name = d.get("labeler") or Path(f).stem.replace("spoiler_gold_", "")
        out[name] = {k: (*c, rec.get("conf")) for k, rec in d.get("labels", {}).items() if (c := codes(rec))}
    return out


def kappa(a, b, k=4, weighted=False):
    """Cohen's kappa over categories 0..k-1; quadratic weights if weighted. nan when undefined."""
    a, b = np.asarray(a, dtype=int), np.asarray(b, dtype=int)
    if len(a) == 0:
        return float("nan")
    o = np.zeros((k, k))
    np.add.at(o, (a, b), 1)
    o /= o.sum()
    e = np.outer(o.sum(1), o.sum(0))
    i, j = np.indices((k, k))
    w = (i - j) ** 2 / (k - 1) ** 2 if weighted else (i != j).astype(float)
    den = (w * e).sum()
    return float(1 - (w * o).sum() / den) if den > 0 else float("nan")


def agreement(labelers, pairs):
    """Pairwise agreement and the consensus table over the pairs every labeler finished."""
    names = sorted(labelers)
    level = {pair_key(r): r["level"] for r in pairs}
    both = [pair_key(r) for r in pairs if names and all(pair_key(r) in labelers[n] for n in names)]
    pairwise = []
    for a, b in itertools.combinations(names, 2):
        sa, sb = [labelers[a][k][0] for k in both], [labelers[b][k][0] for k in both]
        ex = [(labelers[a][k][1], labelers[b][k][1]) for k in both
              if labelers[a][k][1] is not None and labelers[b][k][1] is not None]
        pairwise.append(dict(labelers=[a, b], n_severity=len(both), severity_agree=int(sum(x == y for x, y in zip(sa, sb))),
                             severity_qwk=kappa(sa, sb, weighted=True), n_exposure=len(ex),
                             exposure_agree=int(sum(x == y for x, y in ex)),
                             exposure_kappa=kappa([x for x, _ in ex], [y for _, y in ex])))
    rows = []
    for k in both:
        sev = [labelers[n][k][0] for n in names]
        exps = [labelers[n][k][1] for n in names if labelers[n][k][1] is not None]
        cs = min(sev)
        ce = None if cs == 0 else min(exps)
        t, pt = k.split(":")
        rows.append(dict(key=k, trailer_id=t, point=int(pt), level=level[k], severity=cs, exposure=ce,
                         flag_severity=len(set(sev)) > 1, flag_exposure=len(set(exps)) > 1,
                         **{f"severity_{n}": labelers[n][k][0] for n in names},
                         **{f"exposure_{n}": labelers[n][k][1] for n in names}))
    cols = ["key", "trailer_id", "point", "level", "severity", "exposure", "flag_severity", "flag_exposure"]
    return pairwise, pd.DataFrame(rows, columns=cols + [c for r in rows[:1] for c in r if c not in cols])


# ---- judge arms ----

def read_arm(path):
    df = pd.read_csv(path, dtype={"trailer_id": str, "points_from": str})
    if missing := [c for c in COLUMNS if c not in df.columns]:
        print(f"  skip {Path(path).name}: missing {missing}")
        return None
    df = df.dropna(subset=["exposure"])
    df["point"], df["exposure"], df["t0"] = df.point.astype(int), df.exposure.astype(int), df.t0.astype(float)
    return df


_FOOTAGE = {}


def footage(tid):
    """Matched film shots of a trailer as (start, end) arrays, None if it has no alignment."""
    if tid not in _FOOTAGE:
        f = FEATURES / "alignment" / f"{tid}.csv"
        if f.exists():
            a = pd.read_csv(f, usecols=["t_start", "t_end", "matched"])
            a = a[a.matched.astype(str) == "True"]
            _FOOTAGE[tid] = (a.t_start.to_numpy(), a.t_end.to_numpy())
        else:
            _FOOTAGE[tid] = None
    return _FOOTAGE[tid]


def controls(df):
    def rate(sub):
        m = sub.groupby(["trailer_id", "points_from", "point"]).exposure.max()
        return dict(rate=float((m >= 1).mean()) if len(m) else None, n=int(len(m)))

    out = dict(decoy=rate(df[df.kind == "decoy"]), mismatch=rate(df[df.kind == "mismatch"]),
               no_footage=dict(rate=None, n=0, note="whole trailer"))
    pieces = df[(df.t0 >= 0) & (df.kind == "real")].groupby(["trailer_id", "t0"]).exposure.max()
    has, claim = [], []
    for (tid, t0), e in pieces.items():
        fo = footage(tid)
        if fo is None:
            continue
        has.append(bool(((fo[0] < t0 + PIECE) & (fo[1] > t0)).any()))
        claim.append(e >= 1)
    has, claim = np.array(has, bool), np.array(claim, bool)
    if len(pieces):
        out["no_footage"] = dict(rate=float(claim[~has].mean()) if (~has).any() else None, n=int((~has).sum()),
                                 rate_with_footage=float(claim[has].mean()) if has.any() else None,
                                 n_with_footage=int(has.sum()))
    for k, bar in BARS.items():
        out[k]["bar"] = bar
        out[k]["pass"] = None if out[k]["rate"] is None else out[k]["rate"] < bar
    return out


METRICS = ["exposure_accuracy", "exposure_qwk", "spoiler_precision", "spoiler_recall", "any_precision", "any_recall",
           "spoiler_precision_gold_level", "spoiler_recall_gold_level"]


def _metrics(lv, gs, ge, pr):
    with np.errstate(invalid="ignore", divide="ignore"):
        has = ~np.isnan(ge)
        def pr_rc(pred, gold):
            tp = (pred & gold).sum()
            return (tp / pred.sum() if pred.sum() else np.nan), (tp / gold.sum() if gold.sum() else np.nan)
        gold_sp = (gs >= 2) & (ge >= 2)
        sp = pr_rc((lv >= 2) & (pr >= 2), gold_sp)
        sp_g = pr_rc((gs >= 2) & (pr >= 2), gold_sp)
        an = pr_rc(pr[has] >= 1, ge[has] >= 1)
        acc = float((pr[has] == ge[has]).mean()) if has.any() else np.nan
        return [acc, kappa(ge[has], pr[has], weighted=True), *sp, *an, *sp_g]


def against_gold(df, cons, boot=1000, seed=0):
    """An arm's (trailer, point) answers (max over pieces) against the gold consensus, with bootstrap CIs over trailers."""
    real = df[(df.kind == "real") & (df.points_from == df.trailer_id)]
    red = real.groupby(["trailer_id", "point"]).exposure.max().rename("pred").reset_index()
    m = cons.merge(red, on=["trailer_id", "point"], how="inner")
    out = dict(n_pairs=int(len(m)), n_trailers=int(m.trailer_id.nunique()), n_gold=int(len(cons)))
    if not len(m):
        return out | {k: dict(value=None, ci=None) for k in METRICS}
    arr = [m.level.to_numpy(float), m.severity.to_numpy(float), m.exposure.to_numpy(float), m.pred.to_numpy(float)]
    point = _metrics(*arr)
    groups = [np.flatnonzero(m.trailer_id.to_numpy() == t) for t in m.trailer_id.unique()]
    rng = np.random.default_rng(seed)
    reps = []
    for _ in range(boot):
        idx = np.concatenate([groups[j] for j in rng.integers(0, len(groups), len(groups))])
        reps.append(_metrics(*(a[idx] for a in arr)))
    reps = np.array(reps, float)
    for k, v, col in zip(METRICS, point, reps.T):
        ok = col[~np.isnan(col)]
        out[k] = dict(value=None if np.isnan(v) else float(v),
                      ci=[float(np.percentile(ok, 2.5)), float(np.percentile(ok, 97.5))] if len(ok) else None)
    return out


# ---- scoring ----

def _clean(x):
    if isinstance(x, dict):
        return {k: _clean(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [_clean(v) for v in x]
    if isinstance(x, (np.integer,)):
        return int(x)
    if isinstance(x, (float, np.floating)):
        return None if np.isnan(x) else round(float(x), 4)
    if isinstance(x, np.bool_):
        return bool(x)
    return x


def _f(x, pct=False):
    if x is None or (isinstance(x, float) and np.isnan(x)):
        return "n/a"
    return f"{x:.0%}" if pct else f"{x:.2f}"


def score(label_files=None, arm_files=None, out=SCORES, boot=1000, pairs=None):
    pairs = pairs if pairs is not None else gold_pairs()
    label_files = sorted(LABELS.glob("spoiler_gold_*.json")) if label_files is None else label_files
    arm_files = sorted(FEATURES.glob("spoiler_*.csv")) if arm_files is None else arm_files
    labelers = load_labelers(label_files)
    pairwise, cons = agreement(labelers, pairs)
    res = dict(pairs=len(pairs), pairs_hash=pairs_hash(pairs), labelers={n: len(v) for n, v in labelers.items()},
               agreement=pairwise, consensus_pairs=len(cons), arms={})
    print(f"gold set: {len(pairs)} pairs; labelers: " +
          (", ".join(f"{n} {len(v)}/{len(pairs)}" for n, v in labelers.items()) or "none yet"))
    for p in pairwise:
        a, b = p["labelers"]
        print(f"  {a} vs {b}: severity weighted kappa {_f(p['severity_qwk'])} ({p['severity_agree']}/{p['n_severity']} agree), "
              f"exposure kappa {_f(p['exposure_kappa'])} ({p['exposure_agree']}/{p['n_exposure']} agree)")
    if len(cons):
        flagged = cons[cons.flag_severity | cons.flag_exposure]
        lab = [c for c in cons.columns if c.startswith(("severity_", "exposure_"))]
        res["flagged"] = [_clean({k: (None if pd.isna(v) else v) for k, v in r.items()})
                          for r in flagged[["key"] + lab].to_dict("records")]
        res["consensus"] = [_clean({k: (None if pd.isna(v) else v) for k, v in r.items()})
                            for r in cons[["key", "level", "severity", "exposure", "flag_severity", "flag_exposure"]].to_dict("records")]
        res["plot_level_vs_gold"] = dict(n=len(cons), qwk=kappa(cons.level, cons.severity, weighted=True),
                                         agree=int((cons.level == cons.severity).sum()))
        if len(labelers) > 1:
            print(f"  {len(flagged)} flagged (lower value used): " + ", ".join(flagged.key.head(12)) +
                  (" ..." if len(flagged) > 12 else ""))
        pl = res["plot_level_vs_gold"]
        print(f"  plot judge level vs consensus severity: weighted kappa {_f(pl['qwk'])} ({pl['agree']}/{pl['n']} agree)")
    arms = {Path(f).stem.removeprefix("spoiler_"): read_arm(f) for f in arm_files}
    arms = {k: v for k, v in arms.items() if v is not None}
    if arms:
        print(f"\n{'arm':<14}{'decoy <5%':>16}{'mismatch <5%':>16}{'no footage <10%':>18}")
    for name, df in arms.items():
        c = controls(df)
        g = against_gold(df, cons, boot) if len(cons) else None
        res["arms"][name] = dict(rows=len(df), controls=c, gold=g)
        cell = lambda x: x.get("note", "n/a") if x["rate"] is None else (
            f"{_f(x['rate'], True)} of {x['n']}" + (" ok" if x["pass"] else " FAIL"))
        print(f"{name:<14}{cell(c['decoy']):>16}{cell(c['mismatch']):>16}{cell(c['no_footage']):>18}")
    for name, r in res["arms"].items():
        g = r["gold"]
        if not g or not g["n_pairs"]:
            continue
        print(f"\n{name} against gold ({g['n_pairs']} of {g['n_gold']} pairs, {g['n_trailers']} trailers), value [95% CI]")
        for k in METRICS:
            v = g[k]
            ci = f"[{_f(v['ci'][0])}, {_f(v['ci'][1])}]" if v["ci"] else ""
            print(f"  {k.replace('_', ' '):<30}{_f(v['value']):>6}  {ci}")
    if not arms:
        print("no arm files yet (data/features/spoiler_{arm}.csv)")
    Path(out).write_text(json.dumps(_clean(res), indent=1))
    print(f"-> {out}")
    return res


# ---- self-check ----

def _fake_answer(sev, exp, rng):
    rec = dict(blurb=sev == 0, end=None, turn=None, q4=None, conf=int(rng.integers(1, 4)), note="", t="")
    if sev:
        rec["end"] = sev == 3
        rec["turn"] = None if sev == 3 else sev == 2
        rec["q4"] = {0: "none", 1: str(rng.choice(["scene", "hint"])), 2: "shown", 3: "said"}[exp]
    return rec


def selftest():
    """Fake labels (two labelers, one half done) and two fake arms (pieces and whole-trailer) through score()."""
    assert abs(kappa([0, 1, 2, 3], [0, 1, 2, 3], weighted=True) - 1) < 1e-9
    assert abs(kappa([0, 1, 0, 1], [1, 0, 1, 0])) <= 1 and np.isnan(kappa([], []))
    rng = np.random.default_rng(1)
    p = pilot()
    gold = build_gold()
    pairs = gold["pairs"]
    assert len(pairs) == 80 and len({pair_key(r) for r in pairs}) == 80
    assert sorted(pd.Series([r["level"] for r in pairs]).value_counts().tolist()) == [20, 20, 20, 20]
    truth = {pair_key(r): (r["level"], int(rng.integers(0, 4))) for r in pairs}
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        a = {k: _fake_answer(s, e, rng) for k, (s, e) in truth.items()}
        b = {}
        for k, (s, e) in list(truth.items())[:50]:
            if rng.random() < 0.2:
                s, e = max(0, s - 1), min(3, e + 1)
            b[k] = _fake_answer(s, e, rng)
        b[pair_key(pairs[60])] = dict(blurb=False, end=None, conf=None)   # unfinished: ignored
        for n, labels in [("a", a), ("b", b)]:
            (d / f"spoiler_gold_{n}.json").write_text(json.dumps(dict(labeler=n, labels=labels)))
        pts = pd.read_csv(FEATURES / "plot_points.csv")
        rows = []
        for tid in sorted({r["trailer_id"] for r in pairs}) + sorted(p["mismatch"])[:3]:
            dur = pd.read_csv(FEATURES / "alignment" / f"{tid}.csv").t_end.max()
            src = p["mismatch"].get(tid, tid)
            kind = "mismatch" if tid in p["mismatch"] else "real"
            asks = [(src, int(q), kind) for q in pts[pts.imdb_id == src].point]
            asks += [(p["decoys"][tid]["film"], q, "decoy") for q in p["decoys"][tid]["points"]]
            for t0 in np.arange(0, dur, PIECE):
                for frm, q, kd in asks:
                    e = truth.get(f"{tid}:{q}", (0, 0))[1] if kd == "real" else 0
                    e = e if rng.random() < 0.3 else int(rng.random() < 0.05)
                    rows.append(dict(arm="fake", trailer_id=tid, points_from=frm, point=q, kind=kd, t0=float(t0),
                                     exposure=e, evidence=""))
        arm = pd.DataFrame(rows, columns=COLUMNS)
        arm.to_csv(d / "spoiler_fake.csv", index=False)
        whole = arm.groupby(["trailer_id", "points_from", "point", "kind"], as_index=False).exposure.max()
        whole = whole.assign(arm="fakewhole", t0=-1.0, evidence="")[COLUMNS]
        whole["exposure"] = (whole.exposure >= 2) * 2   # a yes/no arm
        whole.to_csv(d / "spoiler_fakewhole.csv", index=False)
        (d / "spoiler_broken.csv").write_text("trailer_id,point\ntt0,1\n")
        res = score(sorted(d.glob("spoiler_gold_*.json")), sorted(d.glob("spoiler_*.csv")), d / "scores.json",
                    boot=200, pairs=pairs)
        assert res["labelers"] == {"a": 80, "b": 50} and res["consensus_pairs"] == 50
        assert set(res["arms"]) == {"fake", "fakewhole"}
        assert res["arms"]["fakewhole"]["controls"]["no_footage"]["rate"] is None
        assert res["arms"]["fake"]["controls"]["no_footage"]["n"] > 0
        for r in res["arms"].values():
            assert r["gold"]["n_pairs"] == 50
            for k in METRICS:
                v = r["gold"][k]["value"]
                assert v is None or -1 <= v <= 1, (k, v)
        one = score([d / "spoiler_gold_a.json"], [], d / "one.json", boot=50, pairs=pairs)
        assert one["consensus_pairs"] == 80 and one["agreement"] == []
        score([], [], d / "none.json", boot=10, pairs=pairs)
    print("self-check ok")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pilot", action="store_true")
    ap.add_argument("--n", type=int, default=100)
    ap.add_argument("--gold", action="store_true", help="sample the human gold set from the pilot")
    ap.add_argument("--per-level", type=int, default=20)
    ap.add_argument("--per-trailer", type=int, default=2)
    ap.add_argument("--score", action="store_true", help="labeler agreement and every spoiler_{arm}.csv")
    ap.add_argument("--boot", type=int, default=1000)
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.pilot:
        p = build_pilot(a.n)
        PILOT.write_text(json.dumps(p, indent=1))
        print(f"-> {PILOT}: {len(p['trailers'])} trailers ({len(p['with_paras'])} with human paragraph timings), "
              f"{len(p['mismatch'])} mismatched")
    if a.gold:
        g = build_gold(a.per_level, a.per_trailer)
        GOLD.write_text(json.dumps(g, indent=1))
        lv = pd.Series([r["level"] for r in g["pairs"]]).value_counts().sort_index()
        print(f"-> {GOLD}: {len(g['pairs'])} pairs from {len({r['trailer_id'] for r in g['pairs']})} trailers, "
              f"per level {lv.to_dict()}")
    if a.score:
        score(boot=a.boot)
    if a.selftest:
        selftest()


if __name__ == "__main__":
    main()
