"""Star features per film shot, from MovieNet's cast annotations (experiment, not in the default models).

MovieNet's annotation/<imdb_id>.json "cast" lists person boxes on the 3 keyframes of a shot. Each box
is either "detected" with an identity (an IMDb person id, or "others") or "annotated" with no identity
(pid null). Face boxes are always null in our copy, so areas use the body box. shot_idx is 0-based and
matches our film shot index (rows of shot/<imdb_id>.txt); checked by drawing boxes on keyframes.
meta/<imdb_id>.json "cast" is the billed cast in order.

Per film shot (0 when the shot has no box, which also covers shots MovieNet never annotated):
  lead_on      top-billed actor detected on any keyframe
  top3_on      any of the top 3 billed detected
  n_named      distinct named people detected
  star_area    largest body box of a top-3 actor, as a share of the frame
  star_share   for the named people in the shot, the highest share of the film's named shots they
               are in (how much of a "main character" is on screen; film-relative)
  person_on    any body box at all, named or not (control: a person vs a star)

Only films whose annotation has at least one named detection get rows.

  star_table() -> DataFrame[imdb_id, shot_idx, *STAR, person_on]
"""
import json
from collections import defaultdict

import numpy as np
import pandas as pd

from .paths import MOVIENET

STAR = ["lead_on", "top3_on", "n_named", "star_area", "star_share"]


def film_star(imdb_id):
    p = MOVIENET / "annotation" / f"{imdb_id}.json"
    if not p.exists():
        return None
    cast = json.load(open(p)).get("cast") or []
    named = [d for d in cast if str(d.get("pid") or "").startswith("nm")]
    if not named:
        return None
    billed = [c["id"] for c in (json.load(open(MOVIENET / "meta" / f"{imdb_id}.json")).get("cast") or [])]
    lead, top3 = billed[:1], set(billed[:3])

    pids = defaultdict(set)  # shot -> named pids
    area = defaultdict(float)  # shot -> largest top-3 body area share
    person = set()
    for d in cast:
        s = d["shot_idx"]
        person.add(s)
        pid = d.get("pid") or ""
        if not pid.startswith("nm"):
            continue
        pids[s].add(pid)
        if pid in top3 and d.get("body"):
            W, H = d["resolution"]
            x0, y0, x1, y1 = d["body"]["bbox"]
            a = max(0, min(x1, W) - max(x0, 0)) * max(0, min(y1, H) - max(y0, 0)) / (W * H)
            area[s] = max(area[s], a)

    shots_with = defaultdict(int)
    for ps in pids.values():
        for q in ps:
            shots_with[q] += 1
    share = {q: n / len(pids) for q, n in shots_with.items()}

    rows = []
    for s in person:
        ps = pids.get(s, set())
        rows.append(dict(shot_idx=s, lead_on=float(bool(lead) and lead[0] in ps), top3_on=float(bool(ps & top3)),
                         n_named=float(len(ps)), star_area=area.get(s, 0.0),
                         star_share=max((share[q] for q in ps), default=0.0), person_on=1.0))
    out = pd.DataFrame(rows)
    out.insert(0, "imdb_id", imdb_id)
    return out


def star_table(ids):
    parts = [t for t in (film_star(i) for i in ids) if t is not None]
    return pd.concat(parts, ignore_index=True)


def attach(df):
    """Left-join star features onto a shot table; keeps only films with named cast data.
    Shots without any box get 0."""
    st = star_table(df.imdb_id.unique())
    films = set(st.imdb_id)
    out = df[df.imdb_id.isin(films)].merge(st, on=["imdb_id", "shot_idx"], how="left")
    cols = STAR + ["person_on"]
    out[cols] = out[cols].fillna(0).astype(np.float32)
    return out.reset_index(drop=True)
