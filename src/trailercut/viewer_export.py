"""Export compact per-trailer JSON for the D3 views in viz/.

One file per trailer so the page loads only what it shows, plus an index for the picker.
Model predictions and SHAP are included when model.py has been run; the view works without them.
They are joined by shot, so logo/credit shots at the film's edges (skipped by the model) have no score.
Trailer speech segments come with their film position when dialogue_align matched them to a subtitle
(text included: viz/data is local and gitignored).
Each film and trailer shot also gets the average color of its middle keyframe, so the view can draw
the film as a "movie barcode" (cached in cache/shot_colors/, ~1 ms per keyframe).
Loudness and cut curves are computed here too (cached in cache/curves/, recomputed when the trailer's
shot table changes), so the views don't need the RQ2 step (trailer_features).
Each speech segment carries its VADER sentiment, and each trailer its sound per 10 s window
(trailer_sound's cache): music probability and the window's mood when one stands out (above that
mood's 90th percentile over every window of every trailer), for the Trailer View's sound chart.
What a video model (Qwen2.5-Omni, av_judge) made of each trailer piece rides along under `judge`: per 10 s
piece its job in the trailer and the mood of its music and picture, per 30 s piece how strongly it makes a
viewer feel each emotion and, once that run is in, which of the film's plot points it gives away.

Outputs (gitignored, rebuilt in seconds)
  viz/data/index.json        one entry per trailer: id, title, year, genre, shots, match rate
  viz/data/{imdb_id}.json    trailer shots + matches, audio/cut curves, film shots with trailerness
                             and grouped SHAP, named-feature detail for the shots worth hovering

  python -m trailercut.viewer_export [--detail 60]
"""
import argparse
import json

import numpy as np
import pandas as pd
from tqdm import tqdm

from . import movienet_io as mn
from .model import GROUPS
from .paths import CACHE, FEATURES, IDS_DIR, ROOT, dropped

OUT = ROOT / "viz" / "data"
COLORS = CACHE / "shot_colors"
GROUP_ORDER = ["position", "dialogue", "scale", "content", "editing", "clip"]


def r(x, n=3):
    if x is None:
        return None
    x = float(x)  # numpy float32 NaN is not a Python float, so convert before checking
    return None if np.isnan(x) else round(x, n)


def avg_color(ref):
    try:
        im = mn.open_image(ref)
        im.draft("RGB", (40, 24))  # JPEG decode at reduced size; plenty for a mean color
        rgb = np.asarray(im.convert("RGB").resize((8, 5))).reshape(-1, 3).mean(0)
        return "#%02x%02x%02x" % tuple(int(v) for v in rgb)
    except (OSError, KeyError):
        return None


def shot_colors(imdb_id, n_film, n_trailer):
    path = COLORS / f"{imdb_id}.json"
    if path.exists():
        c = json.loads(path.read_text())
        if len(c["film"]) == n_film and len(c["trailer"]) == n_trailer:
            return c
    frames = CACHE / "trailer_frames" / imdb_id
    c = dict(film=[avg_color(mn.keyframe_paths(imdb_id, s)[1]) for s in range(n_film)],
             trailer=[avg_color(frames / mn.keyframe_name(s, 1)) for s in range(n_trailer)])
    COLORS.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(c))
    return c


def curve(imdb_id):
    """Loudness (dB) and cut counts on a 100-bin grid over the trailer, for the sound track and strip.
    Cached in cache/curves/, keyed on the shot table so a re-split or swap recomputes it."""
    from .trailer_features import GRID, audio
    shots_csv = FEATURES / "trailer_shots" / f"{imdb_id}.csv"
    path = CACHE / "curves" / f"{imdb_id}.json"
    stamp = shots_csv.stat().st_mtime
    if path.exists():
        c = json.loads(path.read_text())
        if c.get("stamp") == stamp:
            return c
    sh = pd.read_csv(shots_csv)
    try:
        _, rms = audio(imdb_id, sh.t_end.max())
        rms_list = np.round(rms, 2).tolist()
    except Exception:
        rms_list = []
    c = dict(rms_db=rms_list,
             cuts=np.histogram(sh.trailer_pos, bins=GRID, range=(0, 1))[0].tolist(), stamp=stamp)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(c))
    return c


def load_model_outputs():
    preds, shap = FEATURES / "model_preds.parquet", FEATURES / "model_shap.parquet"
    if not preds.exists() or not shap.exists():
        print("no model outputs yet; exporting without trailerness/SHAP")
        return None, None
    return pd.read_parquet(preds), pd.read_parquet(shap)


def shap_groups(shap):
    cols = {g: [c for c in (GROUPS[g] or []) if c in shap.columns] for g in GROUP_ORDER if g != "clip"}
    cols["content"] = [c for c in shap.columns if c.startswith("c_")]
    out = pd.DataFrame({g: shap[c].sum(1, min_count=1) for g, c in cols.items()})
    out["clip"] = shap["clip"]
    return out[GROUP_ORDER], cols


MOOD_CUT = {}


def trailer_json(imdb_id, curves, films, preds, shap, n_detail):
    al = pd.read_csv(FEATURES / "alignment" / f"{imdb_id}.csv")
    m = mn.meta(imdb_id)
    out = dict(
        id=imdb_id, title=m["title"], year=m["year"], genres=m["genres"],
        duration=r(al.t_end.max(), 2),
        curves=curves.get(imdb_id),
        # [t_start, t_end, matched, film_shot or -1, score, blank]
        shots=[[r(s.t_start, 2), r(s.t_end, 2), int(s.matched), int(s.film_shot) if s.matched else -1,
                r(s.score), int(s.blank)] for s in al.itertuples()],
    )
    f = films[films.imdb_id == imdb_id]
    runtime = f.t_end.max()
    colors = shot_colors(imdb_id, len(f), len(al))
    out["shot_colors"] = colors["trailer"]
    film = dict(n=len(f), runtime=r(runtime, 1), story_pos=[r(x) for x in f.story_pos], shot_len=[r(x, 2) for x in f.shot_len],
                # shot extent as a fraction of runtime, for the barcode
                start=[r(x / runtime, 5) for x in f.t_start], end=[r(x / runtime, 5) for x in f.t_end],
                color=colors["film"], in_trailer=f.in_trailer.astype(int).tolist())
    if preds is not None:
        rows = preds.imdb_id.values == imdb_id
        p = preds[rows]
        groups, cols, raw = shap[0][rows], shap[1], shap[2][rows]
        film["trailerness"] = [r(x, 4) for x in p.full]
        film["trailerness_readable"] = [r(x, 4) for x in p.readable]
        film["shap_groups"] = GROUP_ORDER
        film["shap"] = [[r(x) for x in row] for row in groups.values]
        # named features (value + SHAP) only for shots someone will hover: used in the trailer or ranked high
        pick = set(np.flatnonzero(f.in_trailer.values)) | set(np.argsort(-np.nan_to_num(p.full.values, nan=-1))[:n_detail])
        feats = [c for g in GROUP_ORDER if g != "clip" for c in cols[g]]
        film["detail_features"] = feats
        film["detail"] = {int(i): [[r(f[c].values[i]), r(raw[c].values[i])] for c in feats] for i in sorted(pick)}
    out["film"] = film
    out["speech"] = speech(imdb_id, runtime)
    out["sound"] = sound(imdb_id, MOOD_CUT)
    out["judge"] = judge(imdb_id)
    return out


def mood_cutoffs():
    """90th percentile of each mood tag over every 10 s window of every trailer."""
    from .trailer_sound import MOODS, OUT as SOUND, TAGS
    if not SOUND.exists():
        return {t: 0.0 for t in MOODS}
    w = [np.array(json.loads(p.read_text()).get("windows") or np.zeros((0, len(TAGS)))) for p in SOUND.glob("*.json") if p.stem not in dropped()]
    w = np.concatenate([x for x in w if len(x)])
    return {t: float(np.percentile(w[:, TAGS.index(t)], 90)) for t in MOODS}


def sound(imdb_id, cut):
    """{win: seconds per window, music: [probability], mood: [mood name or null]}, or None."""
    from .trailer_sound import OUT as SOUND, TAGS, WIN
    p = SOUND / f"{imdb_id}.json"
    w = json.loads(p.read_text()).get("windows") if p.exists() else None
    if not w:
        return None
    mood = []
    for row in w:
        ratio = {t: row[TAGS.index(t)] / c for t, c in cut.items() if c > 0}
        best = max(ratio, key=ratio.get)
        mood.append(best.removesuffix(" music").lower() if ratio[best] >= 1 else None)
    return dict(win=WIN, music=[r(x[0], 2) for x in w], mood=mood)


# the spoiler judge failed its validity checks (docs/results.md, 2026-12-05): no spoil lane, no plot point text
SPOILER_JUDGE_ON = False
PLOT_POINTS = {}   # imdb_id -> [[point text, level 0 to 3], ...] in story order (plot_points.csv), filled in main


def judge(imdb_id):
    """The video model's answers per trailer piece (av_judge's cache, re-read with its parsers), or None.
      craft  {win: 10, pieces: [[t0, role, music mood, picture mood, contrast 0-2, [genres], recognized title]]}
      feel   {win: 30, names: [8 emotions], pieces: [[t0, [8 scores 0-3]]]}
      spoil  {win: 30, points: [[text, level]], pieces: [[t0, [plot point numbers, from 1], level 0-3]]}
    A piece whose answer couldn't be read keeps only its t0. A part is left out when its run has no answer
    for this trailer (or one from an older prompt)."""
    from .av_judge import EMOTIONS, MODES, OUT as JUDGE, PARSE

    def pieces(mode):
        p = JUDGE / mode / f"{imdb_id}.json"
        rec = json.loads(p.read_text()) if p.exists() else None
        if not rec or rec.get("prompt_version") != MODES[mode]["version"]:
            return None
        return rec["chunk"], [(c["t0"], PARSE[mode](c["raw"])) for c in rec["pieces"]]

    out = {}
    if c := pieces("craft"):
        out["craft"] = dict(win=c[0], pieces=[[t0] + ([a["role"], a["music"], a["picture"], a["contrast"], a["genres"],
                                                         a["recognized"]] if a else []) for t0, a in c[1]])
    if c := pieces("av"):
        out["feel"] = dict(win=c[0], names=EMOTIONS, pieces=[[t0] + ([[a[e] for e in EMOTIONS]] if a else []) for t0, a in c[1]])
    pts = PLOT_POINTS.get(imdb_id)
    if SPOILER_JUDGE_ON and pts and (c := pieces("spoiler")):
        out["spoil"] = dict(win=c[0], points=pts,
                            pieces=[[t0] + ([[k for k in a["shows"] if 1 <= k <= len(pts)], a["level"]] if a else []) for t0, a in c[1]])
    return out or None


def speech(imdb_id, runtime):
    """[t_start, t_end, matched, film position of the matched line (0 to 1) or null, text,
    words as [start, end, word], VADER sentiment of the line] per segment."""
    from .film_features import VADER
    csv, asr = FEATURES / "dialogue_alignment" / f"{imdb_id}.csv", CACHE / "trailer_asr" / f"{imdb_id}.json"
    if not csv.exists() or not asr.exists():
        return []
    segs = json.loads(asr.read_text())["segments"]
    return [[r(d.t_start, 2), r(d.t_end, 2), int(d.matched), r(d.film_t_start / runtime, 4) if d.matched else None,
             segs[d.seg_idx]["text"], [[w["start"], w["end"], w["word"]] for w in segs[d.seg_idx]["words"]],
             r(VADER.polarity_scores(segs[d.seg_idx]["text"])["compound"])]
            for d in pd.read_csv(csv).itertuples()]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--detail", type=int, default=60, help="top-ranked film shots per film with feature detail")
    ap.add_argument("--ids", nargs="*", default=None, help="only these films; their index.json entries are replaced")
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    global MOOD_CUT
    MOOD_CUT = mood_cutoffs()
    pp = FEATURES / "plot_points.csv"
    if SPOILER_JUDGE_ON and pp.exists():   # the film's plot points, for what the spoiler run says each trailer piece gives away
        for i, g in pd.read_csv(pp).sort_values(["imdb_id", "point"]).groupby("imdb_id"):
            PLOT_POINTS[i] = [[t, int(lv)] for t, lv in zip(g.text, g.level)]
    curves = {}  # computed here (cached per trailer), so the views don't depend on the RQ2 feature step
    films = pd.read_parquet(FEATURES / "film_shots.parquet")
    preds, shap = load_model_outputs()
    if preds is not None:
        # the model skips logo/credit shots at the film's edges; join on shot so rows line up, edges get no score
        key = films[["imdb_id", "shot_idx"]]
        preds = key.merge(preds.drop(columns=["shot_len", "in_trailer"]), how="left", on=["imdb_id", "shot_idx"])
        shap = key.merge(shap, how="left", on=["imdb_id", "shot_idx"])
        shap = (*shap_groups(shap), shap)
    index = []
    yt = dict(pd.read_csv(IDS_DIR / "trailer_status.csv", dtype=str)[["imdb_id", "youtube_id"]].values)
    # per-trailer order stats (trailer_features), so the page can place one trailer among all of them
    tf = FEATURES / "trailers.parquet"
    order = (pd.read_parquet(tf, columns=["imdb_id", "order_corr", "story_mean", "first_act_share", "final_act_share"])
             .set_index("imdb_id") if tf.exists() else pd.DataFrame())
    for i in tqdm(sorted(set(films.imdb_id) & set(a.ids)) if a.ids else sorted(films.imdb_id.unique())):
        curves[i] = curve(i)
        d = trailer_json(i, curves, films, preds, shap, a.detail)
        d["yt"] = yt.get(i)   # the page plays the trailer from YouTube (the video we downloaded)
        (OUT / f"{i}.json").write_text(json.dumps(d, separators=(",", ":"), allow_nan=False))
        matched = [s[2] for s in d["shots"]]
        o = order.loc[i] if i in order.index else None
        index.append(dict(id=i, title=d["title"], year=d["year"], genre=(d["genres"] or [""])[0],
                          shots=len(matched), match_rate=r(np.mean(matched)),
                          **({} if o is None else dict(order=r(o.order_corr), mean_pos=r(o.story_mean),
                                                       first=r(o.first_act_share), last=r(o.final_act_share)))))
    if a.ids and (OUT / "index.json").exists():   # keep every other film's entry
        done = {d["id"] for d in index}
        index = sorted([d for d in json.loads((OUT / "index.json").read_text()) if d["id"] not in done] + index,
                       key=lambda d: d["id"])
    (OUT / "index.json").write_text(json.dumps(index, separators=(",", ":")))
    print(len(index), "trailers ->", OUT)

if __name__ == "__main__":
    main()
