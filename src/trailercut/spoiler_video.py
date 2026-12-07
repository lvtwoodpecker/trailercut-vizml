"""Spoiler redo, video arm: Qwen3.6-35B-A3B watches each 30 s trailer piece and rates how exposed each plot
point is (spoiler_eval.py has the shared design, pilot, controls and answer format).

Per piece the model gets:
  video      the piece's frames at 2 fps, at most 360x640, no sound (the model has no audio input)
  transcript what Whisper heard in the piece (trailer_asr; large-v3 if it's there, else small), in place of sound
  keyframes  up to 3 stills of the film shots the piece's footage is matched to (data/features/alignment), read in
             place from the MovieNet keyframes (folder or one zip per film), never copied
  blurb      the film's official blurb (MovieNet meta "overview", as plot_judge reads it), so it knows the premise
  points     the film's plot points (plot_points.csv) plus 4 decoys from another film (spoiler_pilot.json),
             shuffled per piece with letter ids, so list order says nothing about story order (the old run picked
             early numbers). Mismatch trailers get the assigned other film's title, blurb and points instead.
It answers JSON (vLLM structured outputs, thinking off): one sentence on what the piece shows and says, then
per letter an exposure 0-3 on the rubric (0 nothing from that moment; 1 footage from the scene, outcome can't be
told; 2 the outcome is on screen; 3 dialogue or on-screen text says it) and a few words of evidence; 0 when unsure.
Pieces start at the same t0s as av_judge (0, 30, 60, ...), so the two runs line up.

Ablations (each its own arm, cache and csv): --without video transcript keyframes title
  arm "qwen36" -> data/features/spoiler_video.csv; e.g. --without transcript -> arm "qwen36-notranscript",
  data/features/spoiler_video-notranscript.csv

Trailers: --pilot (default) the 100 pilot trailers, mismatch ones judged on their assigned film's points;
--all every trailer with plot points on its own points, plus a mismatch run for 10% of them (the pilot's 10 pairs
and a seeded sample of the rest); non-pilot trailers get 4 decoys picked by the same rule, seeded by the trailer id.

Cache: cache/spoiler_video/{arm}/{imdb_id}.json (mismatch runs: {imdb_id}__as_{other}.json), one per trailer,
written when the trailer is done, so reruns resume. Answers from an older PROMPT_VERSION are redone.
The csv is the common answer format (spoiler_eval.COLUMNS): one row per (trailer, point, piece), letters mapped
back to (points_from, point); points the model left out of a piece get no row (counted in the printout).

Laptop (no GPU, no vLLM):
  python -m trailercut.spoiler_video --dry [--ids tt0032138,tt0080745] [--exact]   # one piece's full input
  python -m trailercut.spoiler_video --selftest                                    # parser + collect on fakes
  python -m trailercut.spoiler_video --collect [--without ...]                     # cache -> csv
Cluster (own vLLM env; the module runs as):
  python -m trailercut.spoiler_video [--pilot | --all] [--shard 0 --shards 2] [--limit N] [--ids tt..]
  # once: vLLM venv (.venv-vllm), weights, an inputs check
  sbatch --export=NONE --account=<account> hpc/setup_vllm.sbatch
  # pilot (100 trailers), then ablations, then (if the pilot passes its bars) everything
  sbatch --export=NONE --array=0 --time=01:30:00 --account=<account> hpc/spoiler_video.sbatch
  sbatch --export=NONE,SV_WITHOUT=transcript --array=0 --time=01:30:00 --account=<account> hpc/spoiler_video.sbatch
  sbatch --export=NONE,SV_SET=all,SV_SHARDS=2 --array=0-1 --account=<account> hpc/spoiler_video.sbatch
  # laptop: answers and csvs down
  rsync -av <netid>@<dtn node>:<checkout>/data/cache/spoiler_video/ data/cache/spoiler_video/
  rsync -av <netid>@<dtn node>:<checkout>/data/features/spoiler_video*.csv data/features/
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path

import numpy as np
import pandas as pd

from .paths import CACHE, FEATURES, MOVIENET, TRAILERS, dropped
from .spoiler_eval import COLUMNS, PIECE, PILOT

# FP8 (fine-grained, block 128) on every GPU, so answers don't depend on which node a shard lands on; the BF16
# repo (Qwen/Qwen3.6-35B-A3B, ~72 GB) only fits an H200. SPOILER_VIDEO_MODEL overrides.
MODEL = os.environ.get("SPOILER_VIDEO_MODEL", "Qwen/Qwen3.6-35B-A3B-FP8")
ARM = "qwen36"
PROMPT_VERSION = 1
FPS = 2
MAX_H, MAX_W = 360, 640
KEYFRAMES = 3
MAX_TOKENS = 1400        # 16 points x ~40 tokens + the sentence; a cut-off answer is salvaged point by point
OUT = CACHE / "spoiler_video"
ASR = [CACHE / "trailer_asr_large-v3", CACHE / "trailer_asr"]   # first one that has the trailer
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
INPUTS_ON = ("video", "transcript", "keyframes", "title")

RUBRIC = ("0 = nothing from that moment is in this piece\n"
          "1 = footage from that scene, but you can't tell how it turns out\n"
          "2 = the outcome is on screen\n"
          "3 = dialogue, a voiceover or on-screen text says it")


# ---------------------------------------------------------------- inputs

@lru_cache(None)
def points_table():
    pts = pd.read_csv(FEATURES / "plot_points.csv")
    return {i: dict(zip(g.point.astype(int), g.text)) for i, g in pts.groupby("imdb_id")}


@lru_cache(None)
def film_text(imdb_id):
    """Title and official blurb: plot_judge's inputs.json if it's there (the cluster has it), else MovieNet meta."""
    inputs = CACHE / "plot_judge" / "inputs.json"
    if inputs.exists():
        d = _inputs().get(imdb_id)
        if d:
            return d["title"], d["overview"]
    meta = json.loads((MOVIENET / "meta" / f"{imdb_id}.json").read_text())
    return meta.get("title") or imdb_id, (meta.get("overview") or "").strip()


@lru_cache(None)
def _inputs():
    return json.loads((CACHE / "plot_judge" / "inputs.json").read_text())


@lru_cache(None)
def pilot_plan():
    return json.loads(PILOT.read_text())


@lru_cache(None)
def _genres():
    meta = pd.read_csv(FEATURES / "clusters.csv", usecols=["imdb_id", "genres"]).set_index("imdb_id")
    return {i: set(str(g).split("|")) for i, g in meta.genres.items()}


def decoys_for(tid):
    """The pilot's decoys; outside the pilot the same rule (another film sharing a genre, 4 of its points at
    random), seeded by the trailer id."""
    d = pilot_plan()["decoys"].get(tid)
    if d:
        return d["film"], [int(p) for p in d["points"]]
    rng = np.random.default_rng(int(hashlib.sha256(tid.encode()).hexdigest()[:8], 16))
    pts, g = points_table(), _genres()
    all_ids = sorted(pts)
    pool = [j for j in all_ids if j != tid and g.get(j, set()) & g.get(tid, set())] or [j for j in all_ids if j != tid]
    j = str(rng.choice(pool))
    return j, sorted(int(p) for p in rng.choice(sorted(pts[j]), 4, replace=False))


def point_set(tid, as_film=None):
    """[(points_from, point, kind, text)]: the film's points (or as_film's, kind mismatch) plus the decoys."""
    film = as_film or tid
    kind = "mismatch" if as_film else "real"
    pts = points_table()
    items = [(film, p, kind, t) for p, t in sorted(pts[film].items())]
    dfilm, dpts = decoys_for(tid)
    items += [(dfilm, p, "decoy", pts[dfilm][p]) for p in dpts]
    return items


def lettered(items, tid, t0):
    """Shuffle per piece (deterministic) and give letters: {letter: item}."""
    seed = int(hashlib.sha256(f"{tid}:{t0}:{PROMPT_VERSION}".encode()).hexdigest()[:8], 16)
    order = np.random.default_rng(seed).permutation(len(items))
    assert len(items) <= len(LETTERS), f"{tid}: {len(items)} points, more than {len(LETTERS)} letters"
    return {LETTERS[k]: items[j] for k, j in enumerate(order)}


def ffmpeg():
    from .av_judge import ffmpeg as f
    return f()


def probe(path):
    """(duration s, width, height) of the trailer's video stream."""
    out = subprocess.run([ffmpeg().replace("ffmpeg", "ffprobe"), "-v", "error", "-select_streams", "v:0",
                          "-show_entries", "stream=width,height:format=duration", "-of", "json", str(path)],
                         capture_output=True, text=True, check=True).stdout
    d = json.loads(out)
    s = d["streams"][0]
    return float(d["format"]["duration"]), int(s["width"]), int(s["height"])


def piece_starts(dur):
    """av_judge's pieces: every PIECE s, minus a last sliver under 0.5 s."""
    n = max(1, int(np.ceil(dur / PIECE)))
    return [k * PIECE for k in range(n) if not (k and dur - k * PIECE < 0.5)]


def out_size(w, h):
    """Scale down (never up) to fit MAX_W x MAX_H, even sizes."""
    s = min(1.0, MAX_W / w, MAX_H / h)
    return max(2, int(round(w * s / 2)) * 2), max(2, int(round(h * s / 2)) * 2)


def frames(path, t0, size):
    """The piece's frames at FPS as uint8 (T, H, W, 3), decoded into memory (nothing written to disk)."""
    W, H = size
    raw = subprocess.run([ffmpeg(), "-v", "error", "-ss", str(t0), "-t", str(PIECE), "-i", str(path),
                          "-vf", f"fps={FPS},scale={W}:{H}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3)


def video_meta(n):
    """What vLLM's Qwen3-VL processor needs to use our frames as they are (no resampling) and time them."""
    return dict(fps=float(FPS), duration=n / FPS, total_num_frames=n, frames_indices=list(range(n)),
                video_backend="opencv", do_sample_frames=False)


@lru_cache(None)
def asr_words(tid):
    """[(start, word)] from the best transcript there is, and which one it was."""
    for d in ASR:
        p = d / f"{tid}.json"
        if p.exists():
            segs = json.loads(p.read_text())["segments"]
            words = [(w["start"], w["word"]) for s in segs for w in (s.get("words") or [])]
            if not words:   # a transcript without word times: whole segments by their start
                words = [(s["start"], s["text"]) for s in segs]
            return words, d.name
    return [], None


def piece_transcript(tid, t0):
    words, _ = asr_words(tid)
    return " ".join(w for s, w in words if t0 <= s < t0 + PIECE).strip()


@lru_cache(None)
def alignment(tid):
    p = FEATURES / "alignment" / f"{tid}.csv"
    return pd.read_csv(p) if p.exists() else None


def piece_shots(tid, t0):
    """Up to KEYFRAMES film shots the piece's matched trailer shots point to: most overlap x score first, then
    put back in trailer order."""
    al = alignment(tid)
    if al is None:
        return []
    m = al[al.matched.astype(bool) & (al.t_end > t0) & (al.t_start < t0 + PIECE)].copy()
    if m.empty:
        return []
    m["w"] = (np.minimum(m.t_end, t0 + PIECE) - np.maximum(m.t_start, t0)) * m.score
    best = m.sort_values("w", ascending=False).drop_duplicates("film_shot").head(KEYFRAMES)
    return [int(s) for s in best.sort_values("t_start").film_shot]


def keyframe(film, shot):
    """The shot's middle keyframe, read in place (folder or zip), scaled down to fit MAX_W x MAX_H."""
    from .movienet_io import keyframe_paths, open_image
    im = open_image(keyframe_paths(film, shot)[1]).convert("RGB")
    W, H = out_size(*im.size)
    return im if (W, H) == im.size else im.resize((W, H))


# ---------------------------------------------------------------- prompt

def prompt_parts(tid, t0, t1, film, key, transcript, n_keyframes, use):
    """The user turn as chat content parts (text / {"type": "video"} / {"type": "image"}), in order."""
    title, blurb = film_text(film)
    head = (f'This is a piece of a trailer for the film "{title}"' if use["title"] else "This is a piece of a movie trailer")
    parts = [f"{head}, from {t0:.0f} s to {t1:.0f} s of the trailer.\n\n"
             f"What the film's official blurb tells every viewer before they watch:\n{blurb or '(none)'}\n\n"]
    if use["video"]:
        parts += [f"The piece, {FPS} frames per second, no sound:\n", {"type": "video"}, "\n\n"]
    if use["transcript"]:
        parts += ["What is said in the piece (automatic transcript, can have errors): "
                  + (f'"{transcript}"' if transcript else "(no speech)") + "\n\n"]
    if use["keyframes"]:
        if n_keyframes:
            parts += ["Stills from the film shots this piece's footage was matched to (automatic matching, can be "
                      "wrong):\n"] + [{"type": "image"} for _ in range(n_keyframes)] + ["\n\n"]
        else:
            parts += ["None of this piece's footage was matched to a shot of the film.\n\n"]
    shown = [name for name, on in (("frames", "video"), ("transcript", "transcript"), ("stills", "keyframes")) if use[on]]
    parts += ["Story moments, in no particular order:\n"
              + "\n".join(f"{k}. {v[3]}" for k, v in key.items()) + "\n\n"
              "For each moment, rate how much THIS piece exposes it, judging only from what is in the piece "
              f"({', '.join(shown)}), not from what you know about the film:\n" + RUBRIC + "\n"
              "If you are unsure, answer 0. Logos, title cards, credits and critic quotes expose nothing unless their "
              "text states the moment.\n\n"
              'Answer as JSON: "seen": one sentence on what the piece shows and says; then "points", for every '
              'letter, "exposure" (0 to 3) and "evidence": a few words on what is seen or said that exposes it '
              '(an empty string when exposure is 0).']
    return parts


def render(parts, tokenizer=None):
    """The full prompt string. With the model's tokenizer, through its chat template (thinking off); without
    (laptop --dry), the same template written out."""
    content = [p if isinstance(p, dict) else {"type": "text", "text": p} for p in parts]
    if tokenizer is not None:
        return tokenizer.apply_chat_template([{"role": "user", "content": content}], tokenize=False,
                                             add_generation_prompt=True, enable_thinking=False)
    pad = {"video": "<|vision_start|><|video_pad|><|vision_end|>", "image": "<|vision_start|><|image_pad|><|vision_end|>"}
    body = "".join(pad.get(c["type"]) or c["text"] for c in content)
    return f"<|im_start|>user\n{body}<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n"


def schema(letters):
    ans = {"type": "object", "properties": {"exposure": {"type": "integer", "enum": [0, 1, 2, 3]},
                                            "evidence": {"type": "string"}},
           "required": ["exposure", "evidence"], "additionalProperties": False}
    return {"type": "object",
            "properties": {"seen": {"type": "string"},
                           "points": {"type": "object", "properties": {k: ans for k in letters},
                                      "required": list(letters), "additionalProperties": False}},
            "required": ["seen", "points"], "additionalProperties": False}


# ---------------------------------------------------------------- parsing

_ENTRY = re.compile(r'"([A-Z])"\s*:\s*\{\s*(?:"exposure"\s*:\s*([0-3])\s*,\s*"evidence"\s*:\s*"((?:[^"\\]|\\.)*)"'
                    r'|"evidence"\s*:\s*"((?:[^"\\]|\\.)*)"\s*,\s*"exposure"\s*:\s*([0-3]))')


def parse(text, letters):
    """{letter: (exposure, evidence)} for every point the answer covers; {} if none. Valid JSON first; a cut-off
    or broken answer is salvaged entry by entry (only complete entries count). Letters not asked are ignored."""
    letters = set(letters)
    out = {}
    try:
        d = json.loads(text)
        pts = d.get("points", d) if isinstance(d, dict) else {}
        for k, v in (pts.items() if isinstance(pts, dict) else []):
            if k in letters and isinstance(v, dict) and v.get("exposure") in (0, 1, 2, 3) and not isinstance(v.get("exposure"), bool):
                out[k] = (int(v["exposure"]), str(v.get("evidence") or "").strip())
        if out:
            return out
    except (json.JSONDecodeError, TypeError, ValueError):
        pass
    for m in _ENTRY.finditer(text or ""):
        k = m.group(1)
        if k not in letters or k in out:
            continue
        exp, ev = (m.group(2), m.group(3)) if m.group(2) is not None else (m.group(5), m.group(4))
        try:
            ev = json.loads(f'"{ev}"')
        except json.JSONDecodeError:
            pass
        out[k] = (int(exp), ev.strip())
    return out


def seen(text):
    m = re.search(r'"seen"\s*:\s*"((?:[^"\\]|\\.)*)"', text or "")
    return m.group(1) if m else ""


# ---------------------------------------------------------------- build pieces

def arm_name(without):
    return ARM + "".join(f"-no{x}" for x in sorted(without))


def csv_path(without):
    return FEATURES / ("spoiler_video" + "".join(f"-no{x}" for x in sorted(without)) + ".csv")


MISMATCH_SHARE = 0.10   # in --all, this share of trailers also gets a run on another film's points


def all_mismatch(all_ids):
    """The mismatch control for --all: the pilot's 10 pairs plus a seeded sample of the other trailers, up to
    MISMATCH_SHARE of all of them, each judged on another sampled trailer's points (a cycle, so nobody gets their
    own). Depends only on the full id list, so every shard agrees."""
    mm = dict(pilot_plan()["mismatch"])
    rest = sorted(i for i in all_ids if i not in mm)
    n = max(0, round(MISMATCH_SHARE * len(all_ids)) - len(mm))
    pick = list(np.random.default_rng(0).permutation(rest)[:n])
    mm.update({a: pick[(k + 1) % len(pick)] for k, a in enumerate(pick)} if len(pick) > 1 else {})
    return mm


def jobs(ids, all_mode, all_ids=None):
    """[(trailer, as_film or None)]. Pilot: mismatch trailers are judged on their assigned film's points only.
    All: every trailer on its own points, plus the mismatch sample (all_mismatch) as extra runs."""
    out = []
    if all_mode:
        mm = all_mismatch(all_ids or ids)
        for i in ids:
            out.append((i, None))
            if i in mm:
                out.append((i, mm[i]))
        return out
    mm = pilot_plan()["mismatch"]
    for i in ids:
        out.append((i, mm[i]) if i in mm else (i, None))
    return out


def cache_file(arm, tid, as_film):
    return OUT / arm / (f"{tid}__as_{as_film}.json" if as_film else f"{tid}.json")


def build_trailer(tid, as_film, use, tokenizer=None, only_first=False):
    """Every piece's model input and bookkeeping for one trailer."""
    dur, w, h = probe(TRAILERS / f"{tid}.mp4")
    size = out_size(w, h)
    film = as_film or tid
    out = []
    for t0 in piece_starts(dur)[: 1 if only_first else None]:
        t1 = min(t0 + PIECE, dur)
        key = lettered(point_set(tid, as_film), tid, t0)
        fr = frames(TRAILERS / f"{tid}.mp4", t0, size) if use["video"] else None
        if fr is not None and len(fr) < 2:   # a sliver the decoder gave nothing for
            continue
        shots = piece_shots(tid, t0) if use["keyframes"] else []
        ims, kept = [], []
        for s in shots:   # stills of the trailer's own film, also in mismatch runs
            try:
                ims.append(keyframe(tid, s))
                kept.append(s)
            except (OSError, KeyError) as e:   # a keyframe missing from the folder or zip: one still fewer
                print(tid, f"keyframe of shot {s} unreadable:", type(e).__name__, e)
        shots = kept
        tx = piece_transcript(tid, t0) if use["transcript"] else ""
        parts = prompt_parts(tid, t0, t1, film, key, tx, len(ims), use)
        mm = {}
        if fr is not None:
            mm["video"] = [(fr, video_meta(len(fr)))]
        if ims:
            mm["image"] = ims
        out.append(dict(t0=t0, key=key, shots=shots, n_frames=0 if fr is None else len(fr), frame_size=list(size),
                        transcript=tx, parts=parts, prompt=render(parts, tokenizer), mm=mm))
    return out


# ---------------------------------------------------------------- token estimate (laptop)

def _grid(h, w, factor=32, min_px=0, max_px=None, t=1):
    hb, wb = max(factor, round(h / factor) * factor), max(factor, round(w / factor) * factor)
    if max_px and t * hb * wb > max_px:
        s = (t * h * w / max_px) ** 0.5
        hb, wb = max(factor, int(h / s // factor) * factor), max(factor, int(w / s // factor) * factor)
    elif t * hb * wb < min_px:
        s = (min_px / (t * h * w)) ** 0.5
        hb, wb = int(np.ceil(h * s / factor)) * factor, int(np.ceil(w * s / factor)) * factor
    return hb // factor, wb // factor


def estimate_tokens(piece, tokenizer=None):
    """Input tokens: text (tokenizer if given, else ~3.6 chars a token) + video (Qwen3-VL: 16 px patches, 2x2
    merge, 2 frames per step, a short timestamp per step) + stills (each counted as 2 frames)."""
    text = piece["prompt"]
    nt = len(tokenizer(text)["input_ids"]) if tokenizer is not None else int(len(text) / 3.6)
    nv = 0
    for fr, _ in piece["mm"].get("video", []):
        t, h, w = len(fr), fr.shape[1], fr.shape[2]
        steps = int(np.ceil(t / 2))
        gh, gw = _grid(h, w, min_px=4096, max_px=25165824, t=steps * 2)
        nv += steps * (gh * gw + 6)
    ni = sum(np.prod(_grid(im.size[1], im.size[0], min_px=65536, max_px=16777216)) for im in piece["mm"].get("image", []))
    return dict(text=nt, video=int(nv), images=int(ni), total=int(nt + nv + ni))


# ---------------------------------------------------------------- model

class Judge:
    def __init__(self, without):
        import torch
        from vllm import LLM
        gb = torch.cuda.get_device_properties(0).total_memory / 2**30
        small = gb < 80   # L40S (48 GB): FP8 weights ~37 GB leave little room, so fewer sequences at once
        if small and "FP8" not in MODEL:
            raise SystemExit(f"{MODEL} (BF16, ~72 GB) doesn't fit a {gb:.0f} GB GPU; use the FP8 repo")
        print(f"GPU {torch.cuda.get_device_name(0)} {gb:.0f} GB, model {MODEL}")
        self.llm = LLM(model=MODEL, max_model_len=12288, max_num_seqs=6 if small else 24,
                       max_num_batched_tokens=12288 if small else 32768,
                       gpu_memory_utilization=0.92 if small else 0.90,
                       # sizes for vLLM's memory profiling: our real maximum, not the processor's (much larger)
                       limit_mm_per_prompt={
                           "video": 0 if "video" in without else
                           {"count": 1, "num_frames": PIECE * FPS, "width": MAX_W, "height": MAX_H},
                           "image": 0 if "keyframes" in without else
                           {"count": KEYFRAMES, "width": MAX_W, "height": MAX_H}},
                       mm_processor_cache_gb=0,   # every piece is new: nothing to reuse
                       seed=0)
        self.tok = self.llm.get_tokenizer()

    def rate(self, pieces):
        from vllm import SamplingParams
        from vllm.sampling_params import StructuredOutputsParams
        reqs = [dict(prompt=p["prompt"], multi_modal_data=p["mm"]) if p["mm"] else dict(prompt=p["prompt"]) for p in pieces]
        # greedy: a judge should give the same answer twice; the JSON shape is enforced, so no prose to parse
        sps = [SamplingParams(temperature=0, max_tokens=MAX_TOKENS,
                              structured_outputs=StructuredOutputsParams(json=schema(list(p["key"]))))
               for p in pieces]
        outs = self.llm.generate(reqs, sps, use_tqdm=False)
        return [o.outputs[0].text if o.outputs else "" for o in outs]


def run(todo, arm, use, without, batch):
    """Judge trailers in batches (all their pieces in one vLLM call), building the next batch's frames on CPU
    while the GPU works, and saving each trailer as soon as its batch is back."""
    from tqdm import tqdm
    judge = Judge(without)
    (OUT / arm).mkdir(parents=True, exist_ok=True)
    groups = [todo[k:k + batch] for k in range(0, len(todo), batch)]

    def build(group):
        built = {}
        with ThreadPoolExecutor(min(8, os.cpu_count() or 4)) as ex:
            futs = {job: ex.submit(build_trailer, job[0], job[1], use, judge.tok) for job in group}
            for job, f in futs.items():
                try:
                    built[job] = f.result()
                except Exception as e:   # a broken video loses that trailer this run; it's retried next run
                    print(job[0], "build failed:", type(e).__name__, e)
        return built

    bad = total = 0
    with ThreadPoolExecutor(1) as pre:
        nxt = pre.submit(build, groups[0]) if groups else None
        for g in tqdm(range(len(groups)), desc=f"judge {arm}"):
            built = nxt.result()
            nxt = pre.submit(build, groups[g + 1]) if g + 1 < len(groups) else None
            flat = [(job, p) for job, ps in built.items() for p in ps]
            try:
                raws = judge.rate([p for _, p in flat])
            except Exception as e:   # one bad batch: try its pieces one at a time
                print("batch failed, piece by piece:", type(e).__name__, e)
                raws = []
                for _, p in flat:
                    try:
                        raws += judge.rate([p])
                    except Exception as e2:
                        print("piece failed:", type(e2).__name__, e2)
                        raws.append("")
            res = {}
            for (job, p), raw in zip(flat, raws):
                got = parse(raw, p["key"])
                total += 1
                bad += len(got) < len(p["key"])
                res.setdefault(job, []).append(dict(
                    t0=p["t0"], key={k: list(v[:3]) for k, v in p["key"].items()}, shots=p["shots"],
                    n_frames=p["n_frames"], frame_size=p["frame_size"], n_keyframes=len(p["mm"].get("image", [])),
                    transcript_chars=len(p["transcript"]), raw=raw))
            for job, pieces in res.items():
                tid, as_film = job
                cache_file(arm, tid, as_film).write_text(json.dumps(dict(
                    model=MODEL, arm=arm, prompt_version=PROMPT_VERSION, without=sorted(without), trailer=tid,
                    as_film=as_film, asr=asr_words(tid)[1], pieces=pieces)))
    print(f"pieces with a point missing from the answer: {bad} of {total}")


# ---------------------------------------------------------------- collect

def collect(without, out_csv=None, cache_dir=None):
    """Cache -> csv in the common answer format. Re-parses the raw answers, so parser fixes apply."""
    arm = arm_name(without)
    cache_dir = cache_dir or OUT / arm
    rows, pieces, missing, asked = [], 0, 0, 0
    drop = dropped()
    for p in sorted(Path(cache_dir).glob("*.json")):
        rec = json.loads(p.read_text())
        if rec.get("prompt_version") != PROMPT_VERSION or rec["trailer"] in drop:
            continue
        for c in rec["pieces"]:
            pieces += 1
            got = parse(c["raw"], c["key"])
            asked += len(c["key"])
            missing += len(c["key"]) - len(got)
            for k, (exp, ev) in sorted(got.items()):
                pf, pt, kind = c["key"][k]
                rows.append(dict(arm=arm, trailer_id=rec["trailer"], points_from=pf, point=int(pt), kind=kind,
                                 t0=c["t0"], exposure=exp, evidence=ev if exp else ""))
    df = pd.DataFrame(rows, columns=COLUMNS)
    if len(df):
        df = df.sort_values(["trailer_id", "kind", "points_from", "point", "t0"]).reset_index(drop=True)
    out_csv = out_csv or csv_path(without)
    df.to_csv(out_csv, index=False)
    print(f"-> {out_csv}: {df.trailer_id.nunique() if len(df) else 0} trailers, {pieces} pieces, {len(df)} rows; "
          f"point answers missing {missing} of {asked}")
    return df


# ---------------------------------------------------------------- dry run and self-test

def dry(ids, use, exact):
    tok = None
    if exact:   # the real chat template and token counts (downloads only the tokenizer files)
        from transformers import AutoTokenizer
        tok = AutoTokenizer.from_pretrained(MODEL)
    for tid, as_film in jobs(ids, all_mode=False):
        p = build_trailer(tid, as_film, use, tok, only_first=True)[0]
        print("=" * 100)
        print(f"{tid}" + (f" judged as {as_film} (mismatch)" if as_film else "") + f", piece t0={p['t0']}")
        print("-" * 100)
        print(p["prompt"])
        print("-" * 100)
        fr = p["mm"].get("video", [(None, None)])[0][0]
        print(f"frames: {p['n_frames']}" + (f" of {fr.shape[2]}x{fr.shape[1]}" if fr is not None else "")
              + f"; keyframes: {len(p['mm'].get('image', []))} (film shots {p['shots']}"
              + f", {[im.size for im in p['mm'].get('image', [])]}); transcript from {asr_words(tid)[1]}")
        print("tokens:", estimate_tokens(p, tok), "(exact text count)" if tok else "(text estimated)")
        print("letters ->", {k: f"{v[2]} {v[0]}#{v[1]}" for k, v in p["key"].items()})
        # the letter map round-trips: a fake answer that names every letter comes back as (points_from, point)
        fake = json.dumps(dict(seen="x", points={k: dict(exposure=LETTERS.index(k) % 4, evidence=k) for k in p["key"]}))
        got = parse(fake, p["key"])
        back = {(p["key"][k][0], p["key"][k][1]): e for k, (e, _) in got.items()}
        want = {(v[0], v[1]): LETTERS.index(k) % 4 for k, v in p["key"].items()}
        print("letters map back:", "ok" if back == want and len(back) == len(p["key"]) else f"MISMATCH {back} vs {want}")


def selftest():
    key = {"A": ["tt1", 3, "real"], "B": ["tt9", 2, "decoy"], "C": ["tt1", 1, "real"]}
    full = '{"seen": "A man runs.", "points": {"A": {"exposure": 2, "evidence": "he falls"}, "B": {"exposure": 0, "evidence": ""}, "C": {"exposure": 3, "evidence": "says \\"I\'m home\\""}}}'
    assert parse(full, key) == {"A": (2, "he falls"), "B": (0, ""), "C": (3, 'says "I\'m home"')}, parse(full, key)
    cut = full[:full.index('"C"') + 20]   # cut off mid-entry: A and B survive
    assert parse(cut, key) == {"A": (2, "he falls"), "B": (0, "")}, parse(cut, key)
    flipped = '{"points": {"B": {"evidence": "x", "exposure": 1}}}'   # keys in the other order, A and C missing
    assert parse(flipped, key) == {"B": (1, "x")}
    assert parse('{"points": {"A": {"exposure": 7, "evidence": ""}, "Z": {"exposure": 1, "evidence": ""}}}', key) == {}
    assert parse("", key) == {} and parse("not json at all", key) == {}
    assert parse('{"points": {"A": {"exposure": true, "evidence": ""}}}', key) == {}
    with tempfile.TemporaryDirectory() as tmp:
        d = Path(tmp) / "arm"
        d.mkdir()
        rec = dict(model=MODEL, arm=ARM, prompt_version=PROMPT_VERSION, without=[], trailer="tt1", as_film=None,
                   pieces=[dict(t0=0, key=key, raw=full), dict(t0=30, key=key, raw=cut), dict(t0=60, key=key, raw="")])
        (d / "tt1.json").write_text(json.dumps(rec))
        mm = dict(rec, trailer="tt2", as_film="tt1",
                  pieces=[dict(t0=0, key={"A": ["tt1", 3, "mismatch"], "B": ["tt9", 2, "decoy"]},
                               raw='{"seen": "", "points": {"A": {"exposure": 1, "evidence": "a door"}, "B": {"exposure": 0, "evidence": "ignored"}}}')])
        (d / "tt2__as_tt1.json").write_text(json.dumps(mm))
        (d / "old.json").write_text(json.dumps(dict(rec, prompt_version=PROMPT_VERSION - 1)))   # skipped
        df = collect([], out_csv=Path(tmp) / "out.csv", cache_dir=d)
        assert list(df.columns) == COLUMNS
        assert len(df) == 3 + 2 + 2, len(df)
        r = df[(df.trailer_id == "tt1") & (df.t0 == 0) & (df.point == 1)].iloc[0]
        assert (r.points_from, r.kind, r.exposure) == ("tt1", "real", 3)
        r = df[(df.trailer_id == "tt2") & (df.kind == "mismatch")].iloc[0]
        assert (r.points_from, r.point, r.exposure, r.evidence) == ("tt1", 3, 1, "a door")
        assert df[(df.trailer_id == "tt2") & (df.kind == "decoy")].evidence.fillna("").eq("").all()   # 0 -> no evidence
        assert not ((df.trailer_id == "tt1") & (df.t0 == 60)).any()   # empty answer: no rows
    print("selftest ok: parser (valid, cut off, flipped keys, missing, out of range, junk) and collect (letters -> "
          "points, mismatch, decoys, old prompt versions skipped)")


# ---------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--all", action="store_true", help="every trailer with plot points (default: the pilot)")
    ap.add_argument("--pilot", action="store_true", help="the 100 pilot trailers (the default)")
    ap.add_argument("--ids", help="comma-separated trailer ids (pilot rules: a mismatch trailer stays mismatched)")
    ap.add_argument("--shard", type=int, default=0)
    ap.add_argument("--shards", type=int, default=1)
    ap.add_argument("--limit", type=int, default=0, help="first N trailers of this shard")
    ap.add_argument("--batch", type=int, default=8, help="trailers per vLLM call")
    ap.add_argument("--without", nargs="*", default=[], choices=INPUTS_ON, help="ablate inputs (own arm and csv)")
    ap.add_argument("--collect", action="store_true")
    ap.add_argument("--dry", action="store_true", help="print one piece's full input per trailer, no model")
    ap.add_argument("--exact", action="store_true", help="with --dry: real chat template and token counts")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    without = sorted(set(a.without))
    use = {x: x not in without for x in INPUTS_ON}
    if a.selftest:
        return selftest()
    if a.collect:
        return collect(without)
    pts = points_table()
    if a.ids:
        ids = a.ids.split(",")
    elif a.all:
        ids = sorted(i for i in pts if i not in dropped() and (TRAILERS / f"{i}.mp4").exists())
    else:
        ids = list(pilot_plan()["trailers"])
    if a.dry:
        mm = pilot_plan()["mismatch"]
        ids = ids if a.ids else [ids[0], next(i for i in ids if i in mm)]   # one real, one mismatch
        return dry(ids, use, a.exact)
    todo_jobs = jobs(ids[a.shard::a.shards][: a.limit or None], a.all and not a.ids, all_ids=ids)
    arm = arm_name(without)

    def done(job):
        f = cache_file(arm, *job)
        return f.exists() and json.loads(f.read_text()).get("prompt_version") == PROMPT_VERSION

    todo = [j for j in todo_jobs if not done(j)]
    print(f"{len(todo)} of {len(todo_jobs)} trailers to judge (arm {arm}, shard {a.shard}/{a.shards})")
    if todo:
        run(todo, arm, use, without, a.batch)


if __name__ == "__main__":
    main()
