"""Do trailers avoid spoilers, or just the late part of the film?

plot_judge (--job paras) gave each paragraph of MovieNet's shot-aligned plot summary a spoiler level, 0 (setup)
to 3 (the ending), with its start and end time in the film (297 films). Each film shot takes the level of the
paragraph its midpoint falls in; shots outside every paragraph, and the first and last 1% of the film (logos,
credits), are left out. Then, per level:
  raw       share of shots the trailer used vs the average shot
  adjusted  picks vs the picks expected from position alone (the pick rate of all shots in the same twentieth
            of the film), so a late spoiler is compared with other late shots
Both with 95% intervals from resampling films. Per trailer: how many show at least one ending shot, against
what random picks of the same number of shots would give.

  python -m trailercut.spoiler_paras            # -> data/features/spoiler_paras.json
"""
import json

import numpy as np
import pandas as pd

from .paths import FEATURES

OUT = FEATURES / "spoiler_paras.json"
N_BOOT = 300
BINS = 20


def shot_levels():
    """Film shots of the judged films with the spoiler level of their paragraph and whether the trailer used them."""
    paras = pd.read_csv(FEATURES / "plot_paras.csv").dropna(subset=["level"])
    f = pd.read_parquet(FEATURES / "film_shots.parquet", columns=["imdb_id", "t_start", "t_end", "story_pos", "trailer_hits"])
    f = f[f.imdb_id.isin(paras.imdb_id) & f.story_pos.between(0.01, 0.99)].copy()
    mid = (f.t_start + f.t_end) / 2
    out = []
    for i, g in f.groupby("imdb_id"):
        pp = paras[paras.imdb_id == i].sort_values("t_start")
        k = np.clip(np.searchsorted(pp.t_start.values, mid[g.index].values, side="right") - 1, 0, None)
        inside = (mid[g.index].values >= pp.t_start.values[k]) & (mid[g.index].values <= pp.t_end.values[k])
        out.append(g.assign(level=np.where(inside, pp.level.values[k], np.nan)))
    f = pd.concat(out).dropna(subset=["level"])
    f["level"] = f.level.astype(int)
    f["hit"] = (f.trailer_hits > 0).astype(int)
    f["pbin"] = pd.cut(f.story_pos, BINS, labels=False)
    return f


def raw_lift(df):
    return df.groupby("level").hit.mean() / df.hit.mean()


def adjusted_lift(df):
    expected = df.pbin.map(df.groupby("pbin").hit.mean())
    return df.assign(e=expected).groupby("level").apply(lambda d: d.hit.sum() / d.e.sum(), include_groups=False)


def main():
    rng = np.random.default_rng(0)
    f = shot_levels()
    films = f.imdb_id.unique()
    by_film = {i: d for i, d in f.groupby("imdb_id")}
    boots = [pd.concat([by_film[i] for i in rng.choice(films, len(films))]) for _ in range(N_BOOT)]
    res = {"films": int(len(films)), "shots": int(len(f)), "picked_share": round(float(f.hit.mean()), 4), "levels": {}}
    for name, fn in [("raw", raw_lift), ("adjusted", adjusted_lift)]:
        obs, B = fn(f), pd.DataFrame([fn(b) for b in boots])
        for L in sorted(obs.index):
            res["levels"].setdefault(str(L), {"share_of_shots": round(float((f.level == L).mean()), 4)})[name] = {
                "lift": round(float(obs[L]), 3), "lo": round(float(B[L].quantile(0.025)), 3), "hi": round(float(B[L].quantile(0.975)), 3)}
    per = f.groupby("imdb_id").agg(n=("hit", "sum"), end_shots=("hit", lambda h: int(((f.loc[h.index, "level"] == 3) & (h == 1)).sum())),
                                   end_share=("level", lambda l: (l == 3).mean()))
    per = per[per.n > 0]
    res["trailers"] = {
        "n": int(len(per)),
        "with_an_ending_shot": round(float((per.end_shots > 0).mean()), 3),
        "with_an_ending_shot_if_random": round(float((1 - (1 - per.end_share) ** per.n).mean()), 3),
        "trailer_shots_from_endings": round(float(per.end_shots.sum() / per.n.sum()), 4),
        "film_shots_in_endings": round(float((f.level == 3).mean()), 4),
    }
    OUT.write_text(json.dumps(res, indent=2))
    print(f"{res['films']} films, {res['shots']:,} film shots, {res['picked_share']:.1%} picked")
    for L, v in res["levels"].items():
        print(f"  level {L}: raw {v['raw']['lift']:.2f}x [{v['raw']['lo']:.2f}, {v['raw']['hi']:.2f}]   "
              f"position held fixed {v['adjusted']['lift']:.2f}x [{v['adjusted']['lo']:.2f}, {v['adjusted']['hi']:.2f}]")
    t = res["trailers"]
    print(f"  trailers with an ending shot: {t['with_an_ending_shot']:.0%} (random picks: {t['with_an_ending_shot_if_random']:.0%})")
    print(f"-> {OUT}")


if __name__ == "__main__":
    main()
