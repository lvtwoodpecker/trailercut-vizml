"""A page for the trailers no person has looked at yet, most doubtful first.

The swap review page with a different list: any film, on MovieNet's link or a search pick, whose
trailer in use has no by-eye verdict. A trailer counts as checked if a person marked it keep on the
audit review page (and it is still the trailer the audit saw), good on a swap review page, or right
film in data/ids/trailer_review.csv (and the film is still on MovieNet's link). Verdicts filled in
without looking (reviewer `rest` or `auto`) don't count.

The queue, in order (weakest matches first inside each part):
  1. swapped in after the audit ran (only the automatic check has seen them)
  2. search picks with a hard audit flag
  3. the weakest matches of the rest (--weak, share of shots above the impostor cutoff)
  4. a random sample of the new films left (--sample), to estimate how often a trailer is wrong
With --all, every other unchecked trailer follows as part 5.

Same keys as the swap review page (g good, b bad, u unsure). Export saves
labels/swap_review_<name>_pending.json, which the swap steps read like any swap review export: bad
ones get a new search. Run it again after moving the export into labels/ and the checked ones drop out.

  python -m trailercut.pending_review [--weak 0.25] [--sample 40] [--all]
"""
import argparse
import json

import pandas as pd

from . import movienet_io as mn
from .paths import FEATURES, IDS_DIR, LABELS
from .release import youtube_meta
from .swap_review import HTML, pairs, share

PAGE = LABELS / "pending_review.html"
HARD = {"not_trailer", "ad", "clip", "dub", "subtitled", "short"}   # as on the audit review page
NOT_BY_EYE = {"rest", "auto", "auto2"}   # exports filled in by rule, not by a person watching


def checked(status, audit):
    """Films whose trailer in use has a person's verdict."""
    same = {i for i in status.index if audit.youtube_id.get(i) == status.youtube_id[i]}
    early = pd.read_csv(IDS_DIR / "trailer_review.csv", dtype=str)   # most of these trailers were replaced since
    done = set(early.imdb_id[early.verdict == "right film"]) & set(status.index[status.source != "search"])
    for p in sorted(LABELS.glob("audit_review_*.json")) + sorted(LABELS.glob("swap_review_*.json")):
        d = json.loads(p.read_text())
        if d.get("reviewer") in NOT_BY_EYE:
            continue
        ok = "keep" if p.name.startswith("audit") else "g"
        done |= {i for i, v in d.get("verdicts", {}).items() if v == ok and (ok == "g" or i in same)}
    return done


def queue(weak, n_sample, everything=False):
    status = pd.read_csv(IDS_DIR / "trailer_status.csv", dtype=str)
    status = status[status.status == "ok"].set_index("imdb_id")
    dropped = IDS_DIR / "dropped.csv"
    if dropped.exists():
        status = status.drop(pd.read_csv(dropped, dtype=str).imdb_id, errors="ignore")
    status = status[[(FEATURES / "alignment" / f"{i}.csv").exists() for i in status.index]]
    f = pd.read_csv(IDS_DIR / "films_1100.csv", dtype=str)
    core = set(f.imdb_id[f.core == "1"])
    audit = pd.read_csv(IDS_DIR / "trailer_audit.csv", dtype=str).fillna("").set_index("imdb_id")
    from .audit_review import decisions
    todo = status.drop(checked(status, audit) | (set(decisions()) & set(status.index[status.source != "search"])),
                       errors="ignore").copy()   # originals already marked for a swap are not asked about again
    todo["share"] = [share(i) for i in todo.index]
    todo["flags"] = [audit["flags"].get(i, "") if audit.youtube_id.get(i) == todo.youtube_id[i] else "" for i in todo.index]
    todo["why"] = ""
    after_audit = pd.Series([audit.youtube_id.get(i) != todo.youtube_id[i] for i in todo.index], index=todo.index)
    todo.loc[after_audit, "why"] = "1 swapped in after the audit"
    hard = todo["flags"].map(lambda x: bool(set(x.split()) & HARD))
    todo.loc[(todo.why == "") & (todo.source == "search") & hard, "why"] = "2 search pick with a hard audit flag"
    todo.loc[(todo.why == "") & (todo.share < weak), "why"] = "3 weak match"
    rest = todo[(todo.why == "") & ~todo.index.isin(core)]
    todo.loc[rest.sample(min(n_sample, len(rest)), random_state=0).index, "why"] = "4 random sample of new films"
    left = (todo.why == "").sum()
    if everything:
        todo.loc[todo.why == "", "why"] = "5 the rest"
    return todo[todo.why != ""].sort_values(["why", "share"]), core, left, len(status) - len(todo)


def main(weak, n_sample, everything):
    todo, core, left, done = queue(weak, n_sample, everything)
    films = pd.read_csv(IDS_DIR / "films_1100.csv", dtype=str).set_index("imdb_id").youtube_id
    meta = youtube_meta()
    items = []
    for r in todo.itertuples():
        i, old = r.Index, films.get(r.Index)
        old = old if isinstance(old, str) else ""
        new = meta.get(r.youtube_id, {})
        mine = r.source != "search"
        items.append(dict(id=i, film=mn.meta(i)["title"] + ("" if i in core else " (new film)"),
                          old="MovieNet's own link, never replaced" if mine else
                          meta.get(old, {}).get("title") or ("dead link" if old else "no MovieNet link"),
                          old_url="" if mine or not old else f"https://www.youtube.com/watch?v={old}",
                          new=new.get("title") or r.title, channel=new.get("channel") or "",
                          url=f"https://www.youtube.com/watch?v={r.youtube_id}", pairs=pairs(i), share=r.share,
                          flags=r.flags, why=f"{r.why[2:]}, {round(r.share * 100)}% of shots match strictly"))
    html = HTML.replace("__ITEMS__", json.dumps(items))
    for a, b in [("'swaprev'", "'pendingrev'"), ("swap_review_${who}.json", "swap_review_${who}_pending.json"),
                 ("<title>Trailer swaps</title>", "<title>Unchecked trailers</title>"),
                 ("the new trailer", "the trailer")]:
        assert a in html, a
        html = html.replace(a, b)
    PAGE.write_text(html)
    print(todo.why.value_counts().sort_index().to_string())
    print(f"{len(items)} trailers -> {PAGE} ({done} already checked or marked for a swap, {left} unchecked ones left off the page)")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--weak", type=float, default=0.25, help="strict match share below which a trailer is queued")
    ap.add_argument("--sample", type=int, default=40, help="random sample of the remaining new films")
    ap.add_argument("--all", action="store_true", help="also every other unchecked trailer, after the queue")
    a = ap.parse_args()
    main(a.weak, a.sample, a.all)
