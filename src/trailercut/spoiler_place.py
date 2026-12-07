"""Spoiler redo, timeline grounding arm: place each plot point on the film, then read exposure off the alignment.

Instead of asking a video model what a trailer shows, a text LLM (Qwen3-32B, thinking off) reads the film's
subtitles as numbered lines and says where each plot point (plot_points.csv) happens:
  scene    the line range of the scene where it happens (for a scene without words: the lines around it)
  payoff   the line range where the outcome happens or is said (can equal the scene)
  said     the one line where a character says outright what happens, or null (plus its first words, which
           snap the line number to the right line when the model is off by a few)
  in_dialogue  false when the moment itself has no words
Line numbers map back to film seconds through the subtitle times. Exposure of a point in a trailer then comes
from what we already measured, with no model looking at the trailer (spoiler_eval's scale):
  3 stated   a trailer speech segment aligned to the film's subtitles (dialogue_align) lands on the said line
  2 shown    a matched trailer shot (alignment csv) comes from inside the payoff span (+-5 s)
  1 glimpse  a matched trailer shot comes from inside the scene span only (+-15 s)
  0 absent   otherwise
Written in spoiler_eval's answer format as arm "place" (t0 = -1, one whole-trailer answer per point; evidence is
the matched film times or the said line). The baseline arm "place_base" puts point k of n at the middle of the
k-th n-th of the film, (k - 0.5)/n, with spans as wide as the LLM's median spans (or the whole n-th and its middle
third before any LLM placements exist), and goes through the same scoring and checks: what the LLM adds.

What this arm can and can't get wrong, honestly:
  - Decoys and mismatched pairs pass trivially. A trailer's matched shots and speech only ever land on its own
    film, so another film's points score 0 by construction. The rows are written so the arms line up, but they
    test nothing here. --check adds a control that does: the same spans shifted to random places in the film.
  - Its risks are placement errors (wrong scene, wrong line), events with no dialogue (a silent death is placed
    between lines, by guess), the alignment's own misses (an unmatched shot can't count), and spans so wide that
    any footage counts. A trailer can also state a point with lines from other scenes or a voiceover, which this
    arm misses (only the said line counts for 3).
  - The prompt says the points are listed in story order, so story-order monotonicity is partly by instruction;
    the paragraph checks are the ones that count.
  - Mismatched pilot trailers keep their real rows too (this arm can't be primed by the swap); spoiler_eval
    leaves those trailers out of the gold set anyway.
  - movienet_io.subtitles reads 19 of the 707 films' subtitles as empty (16 are UTF-16, 2 are frame-based
    MicroDVD, 1 is unreadable). This module reads all but the last, but dialogue_align used the old reader, so
    those 18 trailers never get a 3 until it's rerun with a fixed reader.

Prompt size: Qwen3-32B is 32,768 tokens native (YaRN to 128k is opt-in and static in transformers, which Qwen
says can hurt shorter inputs; plot_judge doesn't use it and neither does this). Each prompt is fitted to
32,768 - 1,600 (answer) tokens: lines are numbered as they are; if that's too long, consecutive lines less than
1 s apart are joined (up to 16, 30, 50 words), and only then are long lines cut. Minute marks ("[12 min]") sit
between lines so the model knows where it is.

Validation (--check), on the pilot films with MovieNet's shot-aligned plot paragraphs (plot_paras.csv) and
on all placed films for monotonicity. A point's placed time is the middle of its payoff span.
  in_para     share of placed times inside some paragraph (chance: the paragraphs' share of the film)
  text_para   each point matched to its paragraph by text (TF-IDF over the plot summary paragraphs, which the
              points were written from; confident matches only): share placed inside that paragraph, inside
              it or a neighbor, and the median distance in minutes (chance: that paragraph's share of the film)
  level       the point's level vs the level of the paragraph it lands in: exact agreement, quadratic kappa, and
              per point level the share landing in a paragraph of the same level (chance: time share)
  order       Spearman of point number vs placed time, per film
  shifted     exposure rates with every span moved to a random place in its film (widths kept), 20 draws:
              what the span widths alone would give

  # laptop: inputs (subtitles + points, a few MB for the pilot), copy up
  python -m trailercut.spoiler_place --inputs            # pilot films -> data/cache/spoiler_place/inputs.json
  python -m trailercut.spoiler_place --inputs --all      # every film with plot points and subtitles (707)
  python -m trailercut.spoiler_place --dry [--ids tt..]  # print one prompt and its token count, no model
  # cluster (hpc/spoiler_place.sbatch): per film cache, reruns resume
  python -m trailercut.spoiler_place [--shard 0 --shards 2] [--limit N] [--ids ..]
  python -m trailercut.spoiler_place --collect           # cache -> data/features/spoiler_place_points.csv
  # laptop
  python -m trailercut.spoiler_place --score [--all]     # -> data/features/spoiler_place.csv, spoiler_place_base.csv
  python -m trailercut.spoiler_place --check             # -> data/features/spoiler_place_check.json
Cache: data/cache/spoiler_place/{imdb_id}.json (raw answer, prompt tokens, seconds)
"""
import argparse
import json
import re
import time

import numpy as np
import pandas as pd
from rapidfuzz import fuzz
from tqdm import tqdm

from . import movienet_io as mn
from .paths import CACHE, FEATURES, MOVIENET, dropped

MODEL = "Qwen/Qwen3-32B"
PROMPT_VERSION = 1
OUT = CACHE / "spoiler_place"
INPUTS = OUT / "inputs.json"
POINTS_CSV = FEATURES / "spoiler_place_points.csv"
CHECK = FEATURES / "spoiler_place_check.json"
PILOT = FEATURES / "spoiler_pilot.json"

CTX = 32768                  # Qwen3-32B native context
MAX_NEW = 1600               # ~45 tokens per point, 12-13 points, plus slack
BUDGET = CTX - MAX_NEW - 64  # prompt tokens, chat template included
JOIN_GAP = 1.0               # s: consecutive subtitles closer than this may be joined into one numbered line
FITS = [(0, 0), (16, 0), (30, 0), (50, 0), (50, 30), (50, 18), (80, 10)]   # (join up to n words, cut lines at n words)
PAD_SCENE, PAD_PAYOFF, PAD_SAID = 15.0, 5.0, 1.0   # s around spans: a scene starts before its first line
N_SHIFT = 20

COLS = ["imdb_id", "point", "scene_t0", "scene_t1", "payoff_t0", "payoff_t1", "said_line", "said_t", "parse_ok",
        "said_t1", "in_dialogue"]
ANSWER = ["arm", "trailer_id", "points_from", "point", "kind", "t0", "exposure", "evidence"]


# ---------- inputs (laptop) ----------

def read_subs(imdb_id):
    """Subtitle lines (t_start, t_end, text). Like movienet_io.subtitles, but also reads the UTF-16 files."""
    path = MOVIENET / "subtitle" / f"{imdb_id}.srt"
    if not path.exists():
        return []
    b = path.read_bytes()
    raw = b.decode("utf-16" if b[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8-sig", errors="ignore").replace("\r", "")
    rows = []
    if "-->" not in raw:   # MicroDVD: {start frame}{end frame}line|line
        fps = mn.video_info()[imdb_id]["fps"]
        for m in re.finditer(r"^\{(\d+)\}\{(\d+)\}(.*)$", raw, re.M):
            text = re.sub(r"\s+", " ", re.sub(r"\{[^}]*\}", "", m.group(3)).replace("|", " ")).strip()
            if text:
                rows.append((round(int(m.group(1)) / fps, 2), round(int(m.group(2)) / fps, 2), text))
        return sorted(rows)
    for block in re.split(r"\n\s*\n", raw.strip()):
        lines = block.strip().split("\n")
        k = next((j for j, l in enumerate(lines) if "-->" in l), None)
        if k is None:
            continue
        a, b_ = lines[k].split("-->")[:2]
        try:
            t0, t1 = mn._sec(a), mn._sec(b_)
        except AttributeError:
            continue
        text = re.sub(r"<[^>]+>|\{[^}]*\}", "", " ".join(lines[k + 1:]))
        text = re.sub(r"\s+", " ", text).strip()
        if text:
            rows.append((round(t0, 2), round(t1, 2), text))
    return sorted(rows)


def fit_lines(subs, join, cut):
    """Join consecutive lines under JOIN_GAP apart up to `join` words (0: don't), cut lines at `cut` words (0: don't)."""
    out = []
    for t0, t1, text in subs:
        if join and out and t0 - out[-1][1] < JOIN_GAP and len(out[-1][2].split()) + len(text.split()) <= join:
            out[-1] = [out[-1][0], t1, out[-1][2] + " " + text]
        else:
            out.append([t0, t1, text])
    if cut:
        out = [[a, b, " ".join(t.split()[:cut]) + (" ..." if len(t.split()) > cut else "")] for a, b, t in out]
    return out


def render_subs(lines):
    out, last = [], -1
    for k, (t0, _, text) in enumerate(lines, 1):
        m = int(t0 // 60)
        if m != last:
            out.append(f"[{m} min]")
            last = m
        out.append(f"{k} {text}")
    return "\n".join(out)


HEAD = ("Film: {title}.\n\nYou will place these plot points of the film on its timeline, using its subtitles:\n"
        "{points}\n\nThe film's subtitles, one numbered line each (a line can join a few short subtitles). "
        "Marks like [12 min] give the time and are not lines.\n\n<subtitles>\n{subs}\n</subtitles>\n\n")
TASK = ("The plot points again, listed in story order:\n{points}\n\n"
        "For each plot point, say where it happens in the film, as subtitle line numbers:\n"
        "- scene: [first, last] lines of the scene where it happens. If that scene has no dialogue, the last line "
        "before it and the first line after it.\n"
        "- payoff: [first, last] lines where the outcome happens on screen or is said. Usually a few lines; it can "
        "equal the scene.\n"
        "- said: the one line where a character says outright what happens in this point (not just a hint), or "
        "null if no line does.\n"
        "- said_words: the first 3 to 6 words of that line, copied exactly, or null.\n"
        "- in_dialogue: true if the dialogue covers the moment itself, false if it happens without words (then "
        "scene and payoff are your best guess of the lines around it).\n"
        "If a point is only told about, not shown, place it where it is told.\n"
        "Answer with JSON only, one object per point, nothing else:\n"
        '[{{"point": 1, "scene": [a, b], "payoff": [c, d], "said": n, "said_words": "...", "in_dialogue": true}}, ...]')


def prompt(film, lines=None):
    pts = "\n".join(f"{p['point']}. {p['text']}" for p in film["points"])
    lines = film["lines"] if lines is None else lines
    return HEAD.format(title=film["title"], points=pts, subs=render_subs(lines)) + TASK.format(points=pts)


def counter():
    """Prompt tokens with Qwen3's tokenizer and chat template if it's around, else a conservative estimate."""
    try:
        from transformers import AutoTokenizer
        tok = AutoTokenizer.from_pretrained(MODEL)
        return lambda t: len(tok(tok.apply_chat_template([{"role": "user", "content": t}], tokenize=False,
                                                         add_generation_prompt=True, enable_thinking=False)).input_ids), "qwen3"
    except Exception:   # no tokenizer offline: ~3.3 characters per token for subtitle English, rounded up
        return lambda t: int(len(t) / 3.3) + 16, "estimate"


def pilot_ids():
    return json.loads(PILOT.read_text())["trailers"]


def all_ids():
    pts = set(pd.read_csv(FEATURES / "plot_points.csv").imdb_id)
    subs = {p.name.split(".")[0] for p in (MOVIENET / "subtitle").glob("*.srt")}
    return sorted((pts & subs) - dropped())


def build_inputs(ids):
    pts = pd.read_csv(FEATURES / "plot_points.csv")
    count, how = counter()
    out = json.loads(INPUTS.read_text()) if INPUTS.exists() else {}
    skipped = []
    for i in tqdm(ids, desc="inputs"):
        subs = read_subs(i)
        p = pts[pts.imdb_id == i].sort_values("point")
        if not len(subs) or not len(p):
            skipped.append(i)
            continue
        film = dict(title=mn.meta(i)["title"] or i, duration=mn.video_info()[i]["duration"],
                    points=[dict(point=int(r.point), level=int(r.level), text=r.text) for r in p.itertuples()])
        for join, cut in FITS:
            lines = fit_lines(subs, join, cut)
            n = count(prompt(film, lines))
            if n <= BUDGET:
                break
        film.update(lines=lines, join=join, cut=cut, n_tokens=n, n_subs=len(subs), fits=n <= BUDGET)
        out[i] = film
    OUT.mkdir(parents=True, exist_ok=True)
    INPUTS.write_text(json.dumps(out))
    n = pd.Series({i: f["n_tokens"] for i, f in out.items()})
    print(f"-> {INPUTS}: {len(out)} films (tokens by {how}: median {n.median():.0f}, max {n.max()}, "
          f"joined lines {sum(f['join'] > 0 for f in out.values())}, cut lines {sum(f['cut'] > 0 for f in out.values())}, "
          f"over budget {sum(not f['fits'] for f in out.values())}); skipped (no subtitles or points): {skipped}")


# ---------- model (cluster) ----------

class Placer:
    def __init__(self):
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer
        self.torch = torch
        self.tok = AutoTokenizer.from_pretrained(MODEL)
        self.model = AutoModelForCausalLM.from_pretrained(MODEL, torch_dtype=torch.bfloat16, device_map="auto",
                                                          attn_implementation="sdpa")

    def ask(self, text):
        """One prompt, greedy, thinking off. Batch 1: prompts are 5k to 31k tokens, padding would waste most of it."""
        chat = self.tok.apply_chat_template([{"role": "user", "content": text}], tokenize=False,
                                            add_generation_prompt=True, enable_thinking=False)
        inp = self.tok(chat, return_tensors="pt").to(self.model.device)
        with self.torch.no_grad():
            ids = self.model.generate(**inp, max_new_tokens=MAX_NEW, do_sample=False)
        return self.tok.decode(ids[0, inp["input_ids"].shape[1]:], skip_special_tokens=True), int(inp["input_ids"].shape[1])


def run(films, ids):
    OUT.mkdir(parents=True, exist_ok=True)
    done = lambda i: (OUT / f"{i}.json").exists() and json.loads((OUT / f"{i}.json").read_text()).get("prompt_version") == PROMPT_VERSION
    todo = [i for i in ids if not done(i)]
    print(f"{len(todo)} of {len(ids)} films to place")
    if not todo:
        return
    placer = Placer()
    for i in tqdm(todo, desc="place"):
        t = time.time()
        try:
            raw, n = placer.ask(prompt(films[i]))
        except placer.torch.cuda.OutOfMemoryError:   # skip, don't lose the shard; a rerun retries it
            placer.torch.cuda.empty_cache()
            print(f"{i}: out of memory ({films[i]['n_tokens']} tokens), skipped")
            continue
        (OUT / f"{i}.json").write_text(json.dumps(dict(model=MODEL, prompt_version=PROMPT_VERSION, raw=raw,
                                                       n_tokens=n, seconds=round(time.time() - t, 1))))


# ---------- collect ----------

def _span(v, n):
    """[a, b] line numbers (1-based) -> sorted 0-based indices, or None."""
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        v = [v, v]
    if not isinstance(v, (list, tuple)) or len(v) < 1:
        return None
    try:
        a, b = int(v[0]), int(v[-1])
    except (TypeError, ValueError):
        return None
    a, b = sorted((a, b))
    return (a - 1, b - 1) if 1 <= a and b <= n else None   # a line number past the film is a wrong answer, not a clip


def snap(said, words, lines, reach=8):
    """Move the said line to the nearby line its quoted first words actually match, if that's another line."""
    if not words or not isinstance(words, str):
        return said
    lo, hi = max(0, said - reach), min(len(lines), said + reach + 1)
    sc = [fuzz.partial_ratio(words.lower(), lines[j][2].lower()) for j in range(lo, hi)]
    best = lo + int(np.argmax(sc))
    return best if max(sc) >= 80 and sc[said - lo] < max(sc) else said


def parse(raw, film):
    m = re.search(r"\[.*\]", raw, re.S)
    try:
        ans = json.loads(m.group(0)) if m else []
    except json.JSONDecodeError:
        ans = []
    by = {}
    for o in ans if isinstance(ans, list) else []:
        if isinstance(o, dict) and str(o.get("point", "")).strip().isdigit():
            by.setdefault(int(o["point"]), o)
    lines, n, rows = film["lines"], len(film["lines"]), []
    for p in film["points"]:
        o = by.get(p["point"], {})
        sc, pay = _span(o.get("scene"), n), _span(o.get("payoff"), n)
        pay = pay or sc
        said = o.get("said")
        said = int(said) - 1 if isinstance(said, (int, float)) and not isinstance(said, bool) and 1 <= said <= n else None
        if said is not None:
            said = snap(said, o.get("said_words"), lines)
        rows.append(dict(point=p["point"],
                         scene_t0=lines[sc[0]][0] if sc else np.nan, scene_t1=lines[sc[1]][1] if sc else np.nan,
                         payoff_t0=lines[pay[0]][0] if pay else np.nan, payoff_t1=lines[pay[1]][1] if pay else np.nan,
                         said_line=said + 1 if said is not None else np.nan,
                         said_t=lines[said][0] if said is not None else np.nan,
                         parse_ok=sc is not None,
                         said_t1=lines[said][1] if said is not None else np.nan,
                         in_dialogue=o.get("in_dialogue") if isinstance(o.get("in_dialogue"), bool) else np.nan))
    return rows


def collect(films):
    rows = []
    for p in sorted(OUT.glob("tt*.json")):
        rec = json.loads(p.read_text())
        if rec.get("prompt_version") != PROMPT_VERSION or p.stem not in films:
            continue
        rows += [dict(imdb_id=p.stem, **r) for r in parse(rec["raw"], films[p.stem])]
    df = pd.DataFrame(rows, columns=COLS)
    df.to_csv(POINTS_CSV, index=False)
    print(f"-> {POINTS_CSV}: {df.imdb_id.nunique()} films, {len(df)} points, parsed {df.parse_ok.mean():.0%}, "
          f"said aloud {df.said_line.notna().mean():.0%}")


# ---------- placements as tables ----------

def durations(ids):
    vi = mn.video_info()
    return {i: vi[i]["duration"] for i in ids if i in vi}


def llm_places():
    return pd.read_csv(POINTS_CSV, dtype={"imdb_id": str}) if POINTS_CSV.exists() else None


def base_places(ids, llm=None):
    """Point k of n at (k - 0.5)/n of the film. Spans as wide as the LLM's median ones if there are any, else the
    k-th n-th (scene) and its middle third (payoff). Not said aloud."""
    pts = pd.read_csv(FEATURES / "plot_points.csv")
    pts = pts[pts.imdb_id.isin(ids)]
    dur = durations(ids)
    n = pts.groupby("imdb_id").point.transform("max")
    rows = pts[["imdb_id", "point"]].copy()
    d = rows.imdb_id.map(dur)
    mid = (rows.point - 0.5) / n * d
    if llm is not None and llm.parse_ok.any():
        ok = llm[llm.parse_ok.astype(bool)]
        ws, wp = float((ok.scene_t1 - ok.scene_t0).median()), float((ok.payoff_t1 - ok.payoff_t0).median())
        hs, hp = pd.Series(ws / 2, index=rows.index), pd.Series(wp / 2, index=rows.index)
    else:
        hs, hp = d / n / 2, d / n / 6
    rows["scene_t0"], rows["scene_t1"] = mid - hs, mid + hs
    rows["payoff_t0"], rows["payoff_t1"] = mid - hp, mid + hp
    rows["said_line"] = rows["said_t"] = rows["said_t1"] = np.nan
    rows["parse_ok"], rows["in_dialogue"] = True, np.nan
    return rows[COLS].dropna(subset=["scene_t0"])


# ---------- scoring (laptop) ----------

def hits(tid, shots):
    """A trailer's matched shots as film times, and its speech segments aligned to film subtitles."""
    a = pd.read_csv(FEATURES / "alignment" / f"{tid}.csv")
    a = a[a.matched.astype(bool) & ~a.blank.astype(bool)]
    s = shots.get(tid, pd.DataFrame(columns=["shot_idx", "t_start", "t_end"]))
    m = a[["t_start", "film_shot"]].merge(s.rename(columns={"t_start": "f0", "t_end": "f1"}),
                                          left_on="film_shot", right_on="shot_idx")
    sh = pd.DataFrame(dict(trailer_t=m.t_start, f0=m.f0, f1=m.f1))
    dpath = FEATURES / "dialogue_alignment" / f"{tid}.csv"
    d = pd.read_csv(dpath) if dpath.exists() else pd.DataFrame(columns=["t_start", "film_t_start", "film_t_end", "matched"])
    d = d[d.matched.astype(bool)]
    dl = pd.DataFrame(dict(trailer_t=d.t_start, f0=d.film_t_start, f1=d.film_t_end))
    return sh.reset_index(drop=True), dl.reset_index(drop=True)


def _over(h, t0, t1):
    return (h.f1 >= t0) & (h.f0 <= t1) if len(h) else pd.Series([], dtype=bool)


def hms(t):
    t = int(round(t))
    return f"{t // 3600}:{t % 3600 // 60:02d}:{t % 60:02d}" if t >= 3600 else f"{t // 60}:{t % 60:02d}"


def expose(pl, sh, dl, quote=None):
    """Exposure and evidence of one placed point, given the trailer's hits on the same film."""
    if pd.notna(pl.said_t) and len(dl):
        m = _over(dl, pl.said_t - PAD_SAID, pl.said_t1 + PAD_SAID)
        if m.any():
            r = dl[m].iloc[0]
            q = f' "{quote}"' if quote else ""
            return 3, f"said line {int(pl.said_line)}{q} at film {hms(r.f0)}, trailer {hms(r.trailer_t)}"
    if not pl.parse_ok or pd.isna(pl.scene_t0):
        return 0, "not placed"
    for e, (t0, t1, pad) in ((2, (pl.payoff_t0, pl.payoff_t1, PAD_PAYOFF)), (1, (pl.scene_t0, pl.scene_t1, PAD_SCENE))):
        m = _over(sh, t0 - pad, t1 + pad)
        if m.any():
            h = sh[m].drop_duplicates("f0").sort_values("f0").head(3)
            return e, "film " + ", ".join(hms(f) for f in h.f0) + " (trailer " + ", ".join(hms(t) for t in h.trailer_t) + ")"
    return 0, ""


def quote_of(films, i, line):
    """Where the point is said: the subtitle line number only. No dialogue text goes into committed outputs (the
    same rule as dialogue_align)."""
    if films is None or i not in films or pd.isna(line):
        return None
    return f"subtitle line {int(line)}"


def score(places, arm, trailers, pilot, films=None):
    """Answer rows for every trailer in `trailers` (its own points) plus the pilot's decoys and mismatches."""
    shots = {i: g[["shot_idx", "t_start", "t_end"]] for i, g in pd.read_parquet(
        FEATURES / "film_shots.parquet", columns=["imdb_id", "shot_idx", "t_start", "t_end"]).groupby("imdb_id")}
    by = {i: g.set_index("point") for i, g in places.groupby("imdb_id")}
    pts = pd.read_csv(FEATURES / "plot_points.csv").groupby("imdb_id").point.apply(list).to_dict()
    rows = []
    for tid in tqdm(trailers, desc=f"score {arm}"):
        if not (FEATURES / "alignment" / f"{tid}.csv").exists():
            continue
        sh, dl = hits(tid, shots)
        asks = [(tid, p, "real") for p in pts.get(tid, [])] if tid in by else []
        if tid in pilot["decoys"]:
            d = pilot["decoys"][tid]
            asks += [(d["film"], p, "decoy") for p in d["points"]]
        if tid in pilot["mismatch"]:
            asks += [(pilot["mismatch"][tid], p, "mismatch") for p in pts.get(pilot["mismatch"][tid], [])]
        for film, p, kind in asks:
            if film != tid:   # the trailer's hits live on its own film's timeline: nothing can land on another film's
                e, ev = 0, ""
            elif p not in by[film].index:
                e, ev = 0, "not placed"
            else:
                pl = by[film].loc[p]
                e, ev = expose(pl, sh, dl, quote_of(films, film, pl.said_line))
            rows.append(dict(arm=arm, trailer_id=tid, points_from=film, point=int(p), kind=kind, t0=-1,
                             exposure=int(e), evidence=ev))
    return pd.DataFrame(rows, columns=ANSWER)


def summarize(df, levels):
    r = df[df.kind == "real"].merge(levels, left_on=["points_from", "point"], right_on=["imdb_id", "point"], how="left")
    out = {"rows": int(len(df)), "trailers": int(df.trailer_id.nunique()),
           "real_exposure": {str(k): int(v) for k, v in r.exposure.value_counts().sort_index().items()},
           "spoiler_share": round(float(((r.level >= 2) & (r.exposure >= 2)).mean()), 4) if len(r) else None,
           "teased_share": round(float((r.exposure == 1).mean()), 4) if len(r) else None,
           "trailers_with_a_spoiler": round(float(r.assign(s=(r.level >= 2) & (r.exposure >= 2)).groupby("trailer_id").s.any().mean()), 4) if len(r) else None}
    for k in ("decoy", "mismatch"):
        c = df[df.kind == k]
        out[f"{k}_yes"] = round(float((c.exposure >= 1).mean()), 4) if len(c) else None
    out["by_level"] = {str(L): {str(e): round(float(v), 4) for e, v in g.exposure.value_counts(normalize=True).sort_index().items()}
                       for L, g in r.groupby("level")}
    return out


# ---------- checks against human paragraph timings ----------

def text_paras(ids):
    """Each point's paragraph of MovieNet's plot summary by text (TF-IDF), kept when the match is clear."""
    from sklearn.feature_extraction.text import TfidfVectorizer
    path = CACHE / "plot_judge" / "inputs.json"
    if not path.exists():
        return None
    pj = json.loads(path.read_text())
    pts = pd.read_csv(FEATURES / "plot_points.csv")
    rows = []
    for i in ids:
        paras = [p["text"] for p in pj.get(i, {}).get("paras", [])]
        pp = pts[pts.imdb_id == i]
        if len(paras) < 2 or not len(pp):
            continue
        v = TfidfVectorizer(stop_words="english", sublinear_tf=True).fit(paras + list(pp.text))
        sim = (v.transform(list(pp.text)) @ v.transform(paras).T).toarray()
        top = np.sort(sim, axis=1)
        for (_, r), s, t in zip(pp.iterrows(), sim, top):
            if t[-1] >= 0.15 and t[-1] - t[-2] >= 0.03:
                rows.append(dict(imdb_id=i, point=int(r.point), para=int(s.argmax())))
    return pd.DataFrame(rows)


def check_places(places, ids, tp):
    from scipy.stats import spearmanr
    from sklearn.metrics import cohen_kappa_score
    paras = pd.read_csv(FEATURES / "plot_paras.csv")
    lev = pd.read_csv(FEATURES / "plot_points.csv")[["imdb_id", "point", "level"]]
    dur = durations(places.imdb_id.unique())
    pl = places[places.parse_ok.astype(bool)].copy()
    pl["t"] = (pl.payoff_t0 + pl.payoff_t1) / 2
    pl = pl.merge(lev, on=["imdb_id", "point"])
    res = {"films": int(pl.imdb_id.nunique()), "points": int(len(pl)),
           "scene_width_s": round(float((pl.scene_t1 - pl.scene_t0).median()), 1),
           "payoff_width_s": round(float((pl.payoff_t1 - pl.payoff_t0).median()), 1)}
    rho = [spearmanr(g.point, g.t)[0] for _, g in pl.groupby("imdb_id") if len(g) >= 3 and g.t.nunique() > 1]
    res["order"] = {"films": len(rho), "median_rho": round(float(np.median(rho)), 3) if rho else None,
                    "share_rho_over_0.8": round(float(np.mean(np.array(rho) > 0.8)), 3) if rho else None}
    sub = pl[pl.imdb_id.isin(ids) & pl.imdb_id.isin(paras.imdb_id)]
    inside, chance, landed, same_chance = [], [], [], []
    for i, g in sub.groupby("imdb_id"):
        pp = paras[paras.imdb_id == i].dropna(subset=["level"]).sort_values("t_start")
        d = dur.get(i)
        lv = np.full(int(d) + 1, -1)   # 1 s grid: the level of the paragraph covering each second, -1 for none
        for r in pp.itertuples():
            lv[int(max(r.t_start, 0)):int(min(r.t_end, d)) + 1] = int(r.level)
        for r in g.itertuples():
            k = int(np.clip(r.t, 0, d))
            inside.append(lv[k] >= 0)
            chance.append((lv >= 0).mean())
            landed.append((r.level, lv[k]))
            same_chance.append((lv == r.level).sum() / max((lv >= 0).sum(), 1))
    L = pd.DataFrame(landed, columns=["point_level", "para_level"])
    L["same_chance"] = same_chance
    Lin = L[L.para_level >= 0]
    res["with_paras"] = {
        "films": int(sub.imdb_id.nunique()), "points": int(len(sub)),
        "in_para": round(float(np.mean(inside)), 3) if inside else None,
        "in_para_chance": round(float(np.mean(chance)), 3) if chance else None,
        "level_exact": round(float((Lin.point_level == Lin.para_level).mean()), 3) if len(Lin) else None,
        "level_exact_chance": round(float(Lin.same_chance.mean()), 3) if len(Lin) else None,
        "level_kappa_quadratic": round(float(cohen_kappa_score(Lin.point_level, Lin.para_level, weights="quadratic")), 3) if Lin.point_level.nunique() > 1 else None,
        "by_point_level": {str(k): {"n": int(len(g)), "same_level": round(float((g.point_level == g.para_level).mean()), 3),
                                    "same_level_chance": round(float(g.same_chance.mean()), 3),
                                    "landed": {str(a): int(b) for a, b in g.para_level.value_counts().sort_index().items()}}
                           for k, g in Lin.groupby("point_level")}}
    if tp is not None and len(tp):
        m = sub.merge(tp, on=["imdb_id", "point"])
        if len(m):
            hit, near, dist, ch = [], [], [], []
            for r in m.itertuples():
                g = paras[paras.imdb_id == r.imdb_id].set_index("para")
                a, b = g.loc[r.para, "t_start"], g.loc[r.para, "t_end"]
                nb = g.loc[[k for k in (r.para - 1, r.para, r.para + 1) if k in g.index]]
                hit.append(a <= r.t <= b)
                near.append(nb.t_start.min() <= r.t <= nb.t_end.max())
                dist.append(max(a - r.t, r.t - b, 0) / 60)
                ch.append((b - a) / dur[r.imdb_id])
            res["with_paras"]["text_para"] = {"points": int(len(m)), "in_its_para": round(float(np.mean(hit)), 3),
                                              "in_its_para_or_neighbor": round(float(np.mean(near)), 3),
                                              "chance": round(float(np.mean(ch)), 3),
                                              "median_miss_min": round(float(np.median(dist)), 2),
                                              "share_within_5_min": round(float(np.mean(np.array(dist) <= 5)), 3)}
    return res


def shifted(places, answers, rng):
    """Exposure rates (>= 1, >= 2) of real rows with every span moved to a random spot in its film, widths kept."""
    shots = {i: g[["shot_idx", "t_start", "t_end"]] for i, g in pd.read_parquet(
        FEATURES / "film_shots.parquet", columns=["imdb_id", "shot_idx", "t_start", "t_end"]).groupby("imdb_id")}
    real = answers[answers.kind == "real"]
    trailers = sorted(set(real.trailer_id) & set(places.imdb_id))
    dur = durations(trailers)
    any_, shown = [], []
    for tid in trailers:
        sh, _ = hits(tid, shots)
        g = places[(places.imdb_id == tid) & places.parse_ok.astype(bool)]
        for _ in range(N_SHIFT):
            off = rng.uniform(0, dur[tid], len(g))
            s0 = (g.scene_t0.values + off) % dur[tid]
            d0 = g.payoff_t0.values - g.scene_t0.values
            ws, wp = g.scene_t1.values - g.scene_t0.values, g.payoff_t1.values - g.payoff_t0.values
            for a, w, p0, pw in zip(s0, ws, s0 + d0, wp):
                e2 = _over(sh, p0 - PAD_PAYOFF, p0 + pw + PAD_PAYOFF).any() if len(sh) else False
                e1 = _over(sh, a - PAD_SCENE, a + w + PAD_SCENE).any() if len(sh) else False
                shown.append(e2)
                any_.append(e1 or e2)
    return {"draws": N_SHIFT, "any_ge1": round(float(np.mean(any_)), 4), "shown_ge2": round(float(np.mean(shown)), 4)}


def placements(scope):
    """{arm: placements}: the LLM's if collected, and the position baseline for the same films (else for `scope`)."""
    llm = llm_places()
    out = {}
    if llm is not None and len(llm):
        out["place"] = llm
    ids = sorted(set(llm.imdb_id)) if llm is not None and len(llm) else scope
    out["place_base"] = base_places(ids, llm)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--inputs", action="store_true", help="build data/cache/spoiler_place/inputs.json (laptop)")
    ap.add_argument("--all", action="store_true", help="every film with plot points and subtitles, not just the pilot")
    ap.add_argument("--shard", type=int, default=0)
    ap.add_argument("--shards", type=int, default=1)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--ids")
    ap.add_argument("--dry", action="store_true", help="print one prompt and its token count, no model")
    ap.add_argument("--collect", action="store_true")
    ap.add_argument("--score", action="store_true")
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    if a.inputs:
        return build_inputs(a.ids.split(",") if a.ids else all_ids() if a.all else pilot_ids())
    films = json.loads(INPUTS.read_text()) if INPUTS.exists() else None
    if a.collect:
        return collect(films)
    if a.score or a.check:
        pilot = json.loads(PILOT.read_text())
        scope = sorted(set(pilot["trailers"]) | (set(all_ids()) if a.all else set()))
        lev = pd.read_csv(FEATURES / "plot_points.csv")[["imdb_id", "point", "level"]]
        rep = json.loads(CHECK.read_text()) if CHECK.exists() else {}
        para_ids = sorted(set(pd.read_csv(FEATURES / "plot_paras.csv").imdb_id)) if a.all else pilot["with_paras"]
        tp = text_paras(para_ids) if a.check else None
        rng = np.random.default_rng(0)
        for arm, pl in placements(scope).items():
            path = FEATURES / f"spoiler_{arm}.csv"
            if a.score:
                ans = score(pl, arm, scope, pilot, films)
                ans.to_csv(path, index=False)
                s = summarize(ans, lev)
                print(f"-> {path}: {s['rows']} rows, {s['trailers']} trailers; real exposure {s['real_exposure']}, "
                      f"spoiler {s['spoiler_share']}, teased {s['teased_share']}, trailers with a spoiler "
                      f"{s['trailers_with_a_spoiler']}; decoy yes {s['decoy_yes']}, mismatch yes {s['mismatch_yes']}")
                rep.setdefault(arm, {})["score"] = s
            if a.check:
                c = check_places(pl, para_ids, tp)
                if path.exists():
                    c["shifted"] = shifted(pl, pd.read_csv(path), rng)
                rep.setdefault(arm, {})["check"] = c
                w = c["with_paras"]
                print(f"{arm}: {c['films']} films; spans scene {c['scene_width_s']} s, payoff {c['payoff_width_s']} s; "
                      f"order rho {c['order']['median_rho']}")
                print(f"  {w['films']} films with paragraphs: in a paragraph {w['in_para']} (chance {w['in_para_chance']}), "
                      f"level exact {w['level_exact']} (chance {w['level_exact_chance']}), kappa {w['level_kappa_quadratic']}")
                for L, v in w["by_point_level"].items():
                    print(f"    level {L} points ({v['n']}): land on level {L} {v['same_level']} (chance {v['same_level_chance']}), landed {v['landed']}")
                if "text_para" in w:
                    t = w["text_para"]
                    print(f"  own paragraph by text ({t['points']} points): inside {t['in_its_para']} (chance {t['chance']}), "
                          f"or a neighbor {t['in_its_para_or_neighbor']}, median miss {t['median_miss_min']} min, "
                          f"within 5 min {t['share_within_5_min']}")
                if "shifted" in c:
                    print(f"  spans shifted at random: any {c['shifted']['any_ge1']}, shown {c['shifted']['shown_ge2']}")
        rep["pads_s"] = dict(scene=PAD_SCENE, payoff=PAD_PAYOFF, said=PAD_SAID)
        CHECK.write_text(json.dumps(rep, indent=1))
        print(f"-> {CHECK}")
        return
    ids = a.ids.split(",") if a.ids else sorted(films)
    ids = ids[a.shard::a.shards][: a.limit or None]
    if a.dry:
        f = films[ids[0]]
        text = prompt(f)
        count, how = counter()
        print(text)
        print(f"\n[{ids[0]}: {count(text)} prompt tokens ({how}), {len(f['lines'])} lines from {f['n_subs']} subtitles, "
              f"join {f['join']}, cut {f['cut']}; budget {BUDGET}, answer up to {MAX_NEW}]")
        return
    run(films, ids)


if __name__ == "__main__":
    main()
