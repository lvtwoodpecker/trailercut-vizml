"""How much each part of a film's plot gives away, judged from text (Qwen3-32B).

Spoilers can't be judged from a trailer alone: the judge has to know the plot. The line between premise and
spoiler is the film's official blurb (MovieNet meta "overview"): what every viewer knows before watching.
Scale, 0 to 3:
  0  setup or premise, already implied by the blurb
  1  how the story develops, no big surprise
  2  a major turn: a death, a betrayal, a twist in the middle
  3  the ending or the final twist: how it resolves, who wins, who dies at the end
  (dramatic events that open the story and set it in motion count as setup)

Two jobs:
  paras   each paragraph of MovieNet's shot-aligned plot summary (annotation "story", 297 of our films) gets a
          level. The paragraph's position in the film is NOT given, so "late" can't stand in for "spoiler"
          (that's the proxy we're checking: final-act share).
  points  each full plot summary (meta "synopsis", 815 films) becomes ~12 plot points in story order, each with
          a level. av_judge --mode spoiler then asks which points a trailer piece shows.

Inputs are built on the laptop (MovieNet text, 4 MB) and copied up, so the cluster needs nothing else:
  python -m trailercut.plot_judge --inputs                 # -> cache/plot_judge/inputs.json
  python -m trailercut.plot_judge --job paras|points [--shard 0 --shards 2] [--limit N] [--ids ..]
  python -m trailercut.plot_judge --job paras --collect     # -> features/plot_paras.csv
  python -m trailercut.plot_judge --job points --dry        # print one prompt, no model
Cache: cache/plot_judge/{job}/{imdb_id}.json (per film; reruns resume)
"""
import argparse
import json
import re

import pandas as pd
from tqdm import tqdm

from .paths import CACHE, FEATURES, MOVIENET

MODEL = "Qwen/Qwen3-32B"
PROMPT_VERSION = 1
OUT = CACHE / "plot_judge"
INPUTS = OUT / "inputs.json"
N_POINTS = 12

SCALE = ("0 = setup or premise, already implied by the blurb; 1 = how the story develops, no big surprise; "
         "2 = a major turn: a death, a betrayal, a twist in the middle; "
         "3 = the ending or the final twist: how it resolves, who wins, who dies at the end. "
         "Dramatic events that open the story and set it in motion count as setup (0)")

PARA = ("Film: {title}.\nWhat the official blurb tells every viewer before they watch: {overview}\n\n"
        "One paragraph from a plot summary of the film:\n{text}\n\n"
        "How much does this paragraph give away beyond the blurb? " + SCALE + ".\n"
        "First write one short sentence saying what it reveals. Then, on a new line, give JSON: {{\"level\": n}}")

POINTS = ("Film: {title}.\nWhat the official blurb tells every viewer before they watch: {overview}\n\n"
          "Full plot summary:\n{synopsis}\n\n"
          "List the " + str(N_POINTS) + " most important plot points in story order. Write each as one short "
          "sentence someone could recognize on screen (who, what, where). Give each a spoiler level: how much it "
          "gives away beyond the blurb. " + SCALE + ".\n"
          "Answer with JSON only: [{{\"point\": \"...\", \"level\": n}}, ...]")


def build_inputs():
    """MovieNet text for our films: title, blurb, the shot-aligned summary paragraphs, the full summary."""
    ids = pd.read_parquet(FEATURES / "trailers.parquet").imdb_id
    out = {}
    for i in ids:
        meta = json.loads((MOVIENET / "meta" / f"{i}.json").read_text())
        ann = MOVIENET / "annotation" / f"{i}.json"
        story = (json.loads(ann.read_text()).get("story") or []) if ann.exists() else []
        out[i] = dict(title=meta.get("title") or i, overview=(meta.get("overview") or "").strip(),
                      synopsis=(meta.get("synopsis") or "").strip(),
                      paras=[dict(shot=s["shot"], t=s["duration"], text=s["description"].strip()) for s in story])
    OUT.mkdir(parents=True, exist_ok=True)
    INPUTS.write_text(json.dumps(out))
    print(f"-> {INPUTS}: {len(out)} films, {sum(bool(v['paras']) for v in out.values())} with paragraphs, "
          f"{sum(len(v['synopsis'].split()) > 50 for v in out.values())} with a full summary")


def prompts(job, film):
    if job == "paras":
        return [PARA.format(title=film["title"], overview=film["overview"] or "(none)", text=p["text"]) for p in film["paras"]]
    return [POINTS.format(title=film["title"], overview=film["overview"] or "(none)", synopsis=film["synopsis"])]


def has_input(job, film):
    return bool(film["paras"]) if job == "paras" else len(film["synopsis"].split()) > 50


def parse_level(text):
    m = re.search(r'"?level"?\s*[:：]\s*([0-3])', text)
    return int(m.group(1)) if m else None


def parse_points(text):
    m = re.search(r"\[.*\]", text, re.S)
    try:
        pts = json.loads(m.group(0)) if m else None
    except json.JSONDecodeError:
        return None
    ok = [dict(point=str(p["point"]), level=int(p["level"])) for p in (pts or [])
          if isinstance(p, dict) and "point" in p and str(p.get("level")) in "0123"]
    return ok or None


class Judge:
    def __init__(self):
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer
        self.torch = torch
        self.tok = AutoTokenizer.from_pretrained(MODEL, padding_side="left")
        self.model = AutoModelForCausalLM.from_pretrained(MODEL, torch_dtype=torch.bfloat16, device_map="auto")

    def ask(self, texts, max_new):
        """One batch of prompts, greedy, thinking off (Qwen3's chat template switch)."""
        chats = [self.tok.apply_chat_template([{"role": "user", "content": t}], tokenize=False,
                                              add_generation_prompt=True, enable_thinking=False) for t in texts]
        inp = self.tok(chats, return_tensors="pt", padding=True).to(self.model.device)
        with self.torch.no_grad():
            ids = self.model.generate(**inp, max_new_tokens=max_new, do_sample=False)
        return self.tok.batch_decode(ids[:, inp["input_ids"].shape[1]:], skip_special_tokens=True)


def collect(job, films):
    rows = []
    for p in sorted((OUT / job).glob("*.json")):
        rec = json.loads(p.read_text())
        if rec.get("prompt_version") != PROMPT_VERSION:
            continue
        if job == "paras":
            for k, (para, raw) in enumerate(zip(films[p.stem]["paras"], rec["raw"])):
                rows.append(dict(imdb_id=p.stem, para=k, t_start=para["t"][0], t_end=para["t"][1],   # seconds: map film shots by time
                                 level=parse_level(raw)))   # (our film shots were re-split, so MovieNet shot numbers drift)
        else:
            for k, pt in enumerate(parse_points(rec["raw"][0]) or []):
                rows.append(dict(imdb_id=p.stem, point=k + 1, level=pt["level"], text=pt["point"]))
    df = pd.DataFrame(rows)
    path = FEATURES / f"plot_{job}.csv"
    df.to_csv(path, index=False)
    lev = df.level
    print(f"-> {path}: {df.imdb_id.nunique()} films, {len(df)} rows, unparsed {lev.isna().sum()}, "
          f"levels {lev.value_counts().sort_index().to_dict()}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--inputs", action="store_true", help="build cache/plot_judge/inputs.json from MovieNet (laptop)")
    ap.add_argument("--job", choices=["paras", "points"], default="paras")
    ap.add_argument("--shard", type=int, default=0)
    ap.add_argument("--shards", type=int, default=1)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--ids")
    ap.add_argument("--collect", action="store_true")
    ap.add_argument("--dry", action="store_true", help="print the first film's first prompt, no model")
    a = ap.parse_args()
    if a.inputs:
        return build_inputs()
    films = json.loads(INPUTS.read_text())
    if a.collect:
        return collect(a.job, films)
    ids = a.ids.split(",") if a.ids else sorted(i for i, f in films.items() if has_input(a.job, f))
    ids = ids[a.shard::a.shards][: a.limit or None]
    if a.dry:
        print(prompts(a.job, films[ids[0]])[0])
        return
    out = OUT / a.job
    out.mkdir(parents=True, exist_ok=True)
    done = lambda i: (out / f"{i}.json").exists() and json.loads((out / f"{i}.json").read_text()).get("prompt_version") == PROMPT_VERSION
    todo = [i for i in ids if not done(i)]
    print(f"{len(todo)} of {len(ids)} films to judge ({a.job}, shard {a.shard}/{a.shards})")
    if not todo:
        return
    judge = Judge()
    max_new = 120 if a.job == "paras" else 900
    for i in tqdm(todo, desc=a.job):
        ps = prompts(a.job, films[i])
        raw = [r for b in range(0, len(ps), 8) for r in judge.ask(ps[b:b + 8], max_new)]   # a film's paragraphs, 8 at a time
        (out / f"{i}.json").write_text(json.dumps(dict(model=MODEL, prompt_version=PROMPT_VERSION, raw=raw)))


if __name__ == "__main__":
    main()
