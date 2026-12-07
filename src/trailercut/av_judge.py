"""What a trailer piece makes you feel, what job it does, and what it gives away, judged from picture and sound
together (Qwen2.5-Omni).

Qwen2.5-Omni takes a video with its audio track as one input. Each trailer is cut into pieces (CHUNK seconds,
per mode); the model writes one sentence about the piece (so it looks and listens first), then JSON.

Modes, each with its own cache, so they can be compared on the same pieces:
  av       30 s, picture and sound: how strongly the piece makes a viewer feel each of EMOTIONS (0 to 3)
  video    30 s, picture only, same question: what the sound adds
  craft    10 s, picture and sound: the piece's job in the trailer (ROLES), the mood of the music and of the
           picture and whether they clash, up to 3 genres the movie seems to be, and the title if recognized
  spoiler  30 s, picture and sound: which of the film's plot points (plot_judge --job points) the piece shows,
           and how much it gives away beyond the premise (0 to 3, the plot_judge scale). Only films with points.

Checks without labels (see docs/design.md): genre (fear highest in horror, ...), agreement with trailer_sound's
AudioSet moods and the CLIP concepts; craft genres against IMDb genres; spoiler against plot_judge's
paragraph levels through the matched film shots.

Cache: cache/av_judge/{mode}/{imdb_id}.json (per piece: the raw answer; reruns resume)
Writes data/features/av_judge_{mode}.csv: av/video one row per trailer (mean per emotion); craft/spoiler one
row per piece.

  python -m trailercut.av_judge [--mode av|video|craft|spoiler] [--shard 0 --shards 4] [--limit N] [--ids tt..]
  python -m trailercut.av_judge --collect [--mode av]      # cache -> csv only
  python -m trailercut.av_judge --dry [--mode craft] [--ids tt..]   # build one input, no model
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import pandas as pd
from tqdm import tqdm

from .paths import CACHE, FEATURES, TRAILERS, dropped

MODEL = "Qwen/Qwen2.5-Omni-7B"
EMOTIONS = ["fear", "tension", "excitement", "sadness", "joy", "humor", "romance", "awe"]
ROLES = ["logo", "setup", "conflict", "montage", "climax", "title", "credits", "button", "other"]
MOODS = ["tense", "sad", "happy", "epic", "romantic", "playful", "dark"]
GENRES = ["Drama", "Thriller", "Action", "Comedy", "Adventure", "Crime", "Romance", "Sci-Fi", "Mystery", "Fantasy",
          "Horror", "Biography", "War", "History", "Family", "Music", "Sport", "Western", "Musical"]   # IMDb genres in our films
SYSTEM = ("You are Qwen, a virtual human developed by the Qwen Team, Alibaba Group, capable of perceiving "
          "auditory and visual inputs, as well as generating text and speech.")   # the model card's system prompt

# craft v2: v1 had no JSON shape, and on the pilot (3 trailers) 13 of 44 answers came back as prose ("The role is
# "setup". The music is tense.") or values with no keys; v2 shows the shape, and the parser also reads the prose form.
# av/video v2: v1 showed the format as {"fear": 0, ...} and the model copied the zeros back on 2 of 5 pilot trailers
# (Hitchcock thrillers rated 0 tension). Now: placeholders instead of numbers, a meaning for each score, and one
# sentence about the piece first so it looks and listens before scoring.
FEEL = ("This is part of a movie trailer. Using everything you {senses}, first write one short sentence about "
        "{describe}. Then, on a new line, rate how strongly it makes a viewer feel each "
        "emotion: 0 = not at all, 1 = a little, 2 = clearly, 3 = strongly. Give the ratings as JSON with "
        "exactly these keys, each a whole number from 0 to 3: "
        + "{" + ", ".join(f'"{e}": n' for e in EMOTIONS) + "}")
CRAFT = ("This is a 10-second piece of a movie trailer. Using everything you see and hear (picture, music, voices, "
         "sound effects), first write one short sentence about what happens and how it sounds. Then, on a new line, "
         "answer as JSON with exactly these keys:\n"
         '"role": the job this piece does in the trailer, one of: "logo" (a studio or distributor logo), "setup" '
         '(introduces the characters, place or premise), "conflict" (the problem or threat shows up, things get '
         'worse), "montage" (a quick string of shots from different scenes), "climax" (the biggest, most intense '
         'moments), "title" (the movie\'s title on screen), "credits" (cast names, release date, critic quotes or '
         'other text cards), "button" (a short joke or shock after the title), "other";\n'
         '"music": the mood of the music, one of: "none", ' + ", ".join(f'"{m}"' for m in MOODS) + ";\n"
         '"picture": the mood of what you see, one of: "neutral", ' + ", ".join(f'"{m}"' for m in MOODS) + ";\n"
         '"contrast": 0 if the music fits the picture (or there is no music), 1 if it is a bit off, 2 if it clearly '
         "goes against it (for example a cheerful song over violence);\n"
         '"genres": a list of up to 3 genres this movie seems to be, from: ' + ", ".join(GENRES) + ";\n"
         '"recognized": the movie\'s title if you recognize the movie, otherwise null.\n'
         'Write the JSON on one line, in this shape, and nothing after it: '
         '{"role": "...", "music": "...", "picture": "...", "contrast": n, "genres": ["..."], "recognized": null}')
SPOILER = ("This is part of a trailer for the movie {title}. The movie's plot points, in story order:\n{points}\n\n"
           "Using everything you see and hear, first write one short sentence about what happens in this piece. Then, "
           'on a new line, give JSON with two keys: "shows": the numbers of the plot points this piece shows or gives '
           'away (an empty list if none), and "level": how much this piece gives away about the story beyond its '
           "premise: 0 = setup or premise, 1 = how the story develops, no big surprise, 2 = a major turn (a death, a "
           "betrayal, a twist in the middle), 3 = the ending or the final twist. Shape: "
           '{{"shows": [n, ...], "level": n}}')

MODES = {   # chunk seconds, audio in, prompt version, answer length
    "av": dict(chunk=30, audio=True, version=2, max_new=160),
    "video": dict(chunk=30, audio=False, version=2, max_new=160),
    "craft": dict(chunk=10, audio=True, version=2, max_new=220),
    "spoiler": dict(chunk=30, audio=True, version=1, max_new=160),
}
OUT = CACHE / "av_judge"
POINTS = CACHE / "plot_judge" / "points"


def plot_points(imdb_id):
    """The film's plot points from plot_judge (None if it has none yet)."""
    from .plot_judge import PROMPT_VERSION as PV, parse_points
    p = POINTS / f"{imdb_id}.json"
    if not p.exists():
        return None
    rec = json.loads(p.read_text())
    return parse_points(rec["raw"][0]) if rec.get("prompt_version") == PV else None


def prompt_for(mode, imdb_id=None):
    if mode in ("av", "video"):   # .replace, not .format: the JSON has braces
        return (FEEL.replace("{senses}", "see and hear (picture, music, voices, sound effects)" if mode == "av" else "see")
                .replace("{describe}", "what happens and how it sounds" if mode == "av" else "what happens"))
    if mode == "craft":
        return CRAFT
    from .plot_judge import INPUTS
    title = json.loads(INPUTS.read_text())[imdb_id]["title"]
    pts = "\n".join(f"{k + 1}. {p['point']}" for k, p in enumerate(plot_points(imdb_id)))   # levels not shown: the model judges on its own
    return SPOILER.format(title=title, points=pts)


def ffmpeg():
    if shutil.which("ffmpeg") is None:
        import static_ffmpeg
        static_ffmpeg.add_paths()
    return "ffmpeg"


def duration(path):
    out = subprocess.run([ffmpeg().replace("ffmpeg", "ffprobe"), "-v", "error", "-show_entries", "format=duration",
                          "-of", "csv=p=0", str(path)], capture_output=True, text=True).stdout
    return float(out.strip() or 0)


def pieces(path, tmp, chunk):
    """Cut the trailer into chunk-second mp4 pieces (picture and sound) in tmp."""
    d = duration(path)
    n = max(1, int(np.ceil(d / chunk)))
    out = []
    for k in range(n):
        if k and d - k * chunk < 0.5:   # a last sliver of a few frames: the video readers reject it
            break
        p = Path(tmp) / f"{k:03d}.mp4"
        subprocess.run([ffmpeg(), "-v", "error", "-y", "-ss", str(k * chunk), "-t", str(chunk), "-i", str(path),
                        "-vf", "scale=-2:360", "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", "-ac", "1",
                        str(p)], check=True)
        if p.exists() and p.stat().st_size > 2000:   # a last sliver can come out empty
            out.append((k * chunk, p))
    return out


def wav16k(path):
    """The piece's audio as 16 kHz mono float32, read with ffmpeg. qwen-omni-utils' own audio loader
    hands librosa an audioread object, which librosa 1.0 no longer accepts."""
    raw = subprocess.run([ffmpeg(), "-v", "error", "-i", str(path), "-ac", "1", "-ar", "16000", "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def _json(text, brackets=r"\{.*\}"):
    m = re.search(brackets, text, re.S)
    try:
        return json.loads(m.group(0)) if m else {}
    except json.JSONDecodeError:
        return {}


def parse_feel(text):
    """The 8 ratings from an answer. JSON first; failing that, "emotion": n pairs anywhere in the text: the
    model often drops the braces, uses full-width commas or writes Fear: 3 (a sixth of the av answers, nearly
    half the picture-only ones)."""
    d = _json(text)
    if not all(e in d for e in EMOTIONS):
        d = {k.lower(): int(v) for k, v in re.findall(r'"?(' + "|".join(EMOTIONS) + r')"?\s*[:：]\s*(\d)', text, re.I)}
    vals = {e: d.get(e) for e in EMOTIONS}
    return vals if all(isinstance(v, (int, float)) and 0 <= v <= 3 for v in vals.values()) else None


def _word(d, text, key, allowed):
    v = d.get(key)
    if not isinstance(v, str):
        m = re.search(r'"?' + key + r'"?\s*[:：]\s*"?([A-Za-z-]+)', text)
        # or in prose: 'The role is "setup".', 'the music is probably epic'
        m = m or re.search(r"\b" + key + r"(?: mood)? (?:is|seems to be|sounds)\s+(?:probably |mostly |quite |very |a |an )?\"?([A-Za-z-]+)", text, re.I)
        v = m.group(1) if m else None
    v = (v or "").strip().lower()
    return v if v in allowed else None


def parse_craft(text):
    """role, music, picture, contrast, genres, recognized (each None or empty if unreadable); None if none of
    role, music and picture is readable."""
    d = _json(text)
    role = _word(d, text, "role", ROLES)
    c = d.get("contrast")
    if not isinstance(c, int):
        m = re.search(r'"?contrast"?\s*(?:[:：]|is)\s*([0-2])\b', text, re.I)   # also prose: "the contrast is 0"
        c = int(m.group(1)) if m else None
    g = d.get("genres")
    if not isinstance(g, list):
        m = re.search(r'"?genres"?\s*[:：]\s*\[([^\]]*)\]', text)
        g = re.findall(r"[A-Za-z-]+", m.group(1)) if m else []
        if not g:   # prose: "The genres seem to be Crime and Thriller."
            m = re.search(r"\bgenres?\b([^.\n]*)", text, re.I)
            g = re.findall(r"[A-Za-z-]+", m.group(1)) if m else []
    low = {x.lower(): x for x in GENRES}
    rec = d.get("recognized")
    if "recognized" not in d:
        m = re.search(r'"?recognized"?\s*[:：]\s*"([^"]+)"', text)
        m = m or re.search(r'\b(?:I recognize (?:this|it) as|The movie is)\s+"([^"]+?)\.?"', text)
        rec = m.group(1) if m else None
    music, picture = _word(d, text, "music", ["none"] + MOODS), _word(d, text, "picture", ["neutral"] + MOODS)
    if role is None and music is None and picture is None:
        return None
    return dict(role=role, music=music, picture=picture, contrast=c if c in (0, 1, 2) else None,
                genres=[low[x.lower()] for x in g if isinstance(x, str) and x.lower() in low][:3],
                recognized=rec if isinstance(rec, str) and rec.strip().lower() not in ("", "null", "none") else None)


def parse_spoiler(text):
    d = _json(text)
    lv, shows = d.get("level"), d.get("shows")
    if not isinstance(lv, int):
        m = re.search(r'"?level"?\s*[:：]\s*([0-3])', text)
        lv = int(m.group(1)) if m else None
    if not isinstance(shows, list):
        # the model often writes a tuple, "shows": (5, 6, 7), instead of a JSON list
        m = re.search(r'"?shows"?\s*[:：]\s*[\[(]([^\])]*)[\])]', text)
        shows = [int(x) for x in re.findall(r"\d+", m.group(1))] if m else None
    if lv not in (0, 1, 2, 3) or shows is None:
        return None
    return dict(level=lv, shows=[int(x) for x in shows if str(x).isdigit()])


PARSE = {"av": parse_feel, "video": parse_feel, "craft": parse_craft, "spoiler": parse_spoiler}
parse = parse_feel   # old name


def build_inputs(proc, piece, mode, prompt):
    """The model input for one piece: frames (2 per second), the prompt, and with audio the piece's own
    audio tied to its video so the model hears it in step with the frames."""
    from qwen_omni_utils import process_mm_info
    import transformers.processing_utils as pu
    audio = MODES[mode]["audio"]
    conv = [{"role": "system", "content": [{"type": "text", "text": SYSTEM}]},
            {"role": "user", "content": [{"type": "video", "video": str(piece), "fps": 2.0, "max_pixels": 360 * 640},
                                         {"type": "text", "text": prompt}]}]
    text = proc.apply_chat_template(conv, add_generation_prompt=True, tokenize=False)
    _, images, videos = process_mm_info(conv, use_audio_in_video=False)   # frames only; the audio comes next
    audios = [wav16k(piece)] if audio else None
    # transformers 5 needs to know which video an audio clip belongs to; 4.x pairs them on its own
    tie = dict(audio_from_video_indices=[0]) if audio and isinstance(proc, getattr(pu, "OmniModalProcessorMixin", ())) else {}
    return proc(text=text, audio=audios, images=images, videos=videos, return_tensors="pt", padding=True,
                use_audio_in_video=audio, **tie)


class Judge:
    def __init__(self, mode):
        import torch
        from transformers import Qwen2_5OmniForConditionalGeneration, Qwen2_5OmniProcessor
        self.torch, self.mode = torch, mode
        self.model = Qwen2_5OmniForConditionalGeneration.from_pretrained(MODEL, torch_dtype=torch.bfloat16, device_map="auto")
        # The speech generator (talker) stays loaded: generate() in transformers 5 reads talker.codec_pad_token
        # even for text-only answers, so disable_talker() makes it crash. generation_mode="text" never runs it;
        # it only costs ~2 to 3 GB of GPU memory.
        self.proc = Qwen2_5OmniProcessor.from_pretrained(MODEL)
        import inspect
        self.v5 = "generation_mode" in inspect.getsource(type(self.model).generate)

    def rate(self, piece, prompt):
        cfg = MODES[self.mode]
        inp = build_inputs(self.proc, piece, self.mode, prompt).to(self.model.device).to(self.model.dtype)
        # text only: transformers 5 asks for generation_mode="text", 4.x for return_audio=False
        text_only = dict(generation_mode="text") if self.v5 else dict(return_audio=False)
        with self.torch.no_grad():
            ids = self.model.generate(**inp, use_audio_in_video=cfg["audio"], thinker_max_new_tokens=cfg["max_new"],
                                      thinker_do_sample=False, **text_only)
        ids = ids[0] if isinstance(ids, tuple) else ids
        return self.proc.batch_decode(ids[:, inp["input_ids"].shape[1]:], skip_special_tokens=True)[0]


def collect(mode):
    """Cache -> csv. Answers are re-parsed from the raw text, so parser fixes apply to old answers."""
    rows, bad, total = [], 0, 0
    for p in sorted((OUT / mode).glob("*.json")):
        if p.stem in dropped():
            continue
        rec = json.loads(p.read_text())
        if rec.get("prompt_version") != MODES[mode]["version"]:
            continue   # judged with an older prompt
        parsed = [(c["t0"], PARSE[mode](c["raw"])) for c in rec["pieces"]]
        total += len(parsed)
        bad += sum(r is None for _, r in parsed)
        ok = [(t0, r) for t0, r in parsed if r]
        if mode in ("av", "video"):
            if ok:
                rows.append(dict(imdb_id=p.stem, pieces=len(ok), **{e: float(np.mean([r[e] for _, r in ok])) for e in EMOTIONS}))
            continue
        levels = {k + 1: pt["level"] for k, pt in enumerate(plot_points(p.stem) or [])} if mode == "spoiler" else {}
        for t0, r in ok:
            row = dict(imdb_id=p.stem, t0=t0, **r)
            if mode == "craft":
                row["genres"] = "|".join(r["genres"])
            else:
                row["points_level"] = max((levels.get(s, -1) for s in r["shows"]), default=-1)   # -1: shows no point
                row["shows"] = "|".join(map(str, r["shows"]))
            rows.append(row)
    df = pd.DataFrame(rows)
    if mode in ("av", "video"):
        df = df.round(3)
    df.to_csv(FEATURES / f"av_judge_{mode}.csv", index=False)
    print(f"-> {FEATURES / f'av_judge_{mode}.csv'} ({df.imdb_id.nunique() if len(df) else 0} trailers, "
          f"{len(df)} rows); unparsed pieces {bad} of {total}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=list(MODES), default="av")
    ap.add_argument("--shard", type=int, default=0)
    ap.add_argument("--shards", type=int, default=1)
    ap.add_argument("--limit", type=int, default=0, help="first N trailers of this shard (a pilot)")
    ap.add_argument("--ids")
    ap.add_argument("--collect", action="store_true")
    ap.add_argument("--dry", action="store_true", help="build the model input for one trailer's first piece, no model")
    a = ap.parse_args()
    cfg = MODES[a.mode]
    if a.collect:
        return collect(a.mode)
    ids = a.ids.split(",") if a.ids else sorted(p.stem for p in TRAILERS.glob("tt*.mp4") if p.stem not in dropped())
    if a.mode == "spoiler":
        ids = [i for i in ids if plot_points(i)]   # films whose plot summary became plot points
    if a.dry:
        from transformers import Qwen2_5OmniProcessor
        proc, tid = Qwen2_5OmniProcessor.from_pretrained(MODEL), (ids[0] if ids else None)
        if tid is None:
            return print(f"no trailers to build for {a.mode} (spoiler needs plot_judge --job points first)")
        with tempfile.TemporaryDirectory() as tmp:
            _, piece = pieces(TRAILERS / f"{tid}.mp4", tmp, cfg["chunk"])[0]
            prompt = prompt_for(a.mode, tid)
            inp = build_inputs(proc, piece, a.mode, prompt)
            print(prompt, f"\n\n{tid} {a.mode}: {inp['input_ids'].shape[1]} input tokens, audio in: {'input_features' in inp}")
        return
    ids = ids[a.shard::a.shards][: a.limit or None]
    (OUT / a.mode).mkdir(parents=True, exist_ok=True)
    done = lambda i: (OUT / a.mode / f"{i}.json").exists() and \
        json.loads((OUT / a.mode / f"{i}.json").read_text()).get("prompt_version") == cfg["version"]
    todo = [i for i in ids if not done(i)]   # answers from an older prompt are redone
    print(f"{len(todo)} of {len(ids)} trailers to judge ({a.mode}, shard {a.shard}/{a.shards})")
    if not todo:
        return
    judge = Judge(a.mode)
    bad = 0
    for i in tqdm(todo, desc=f"judge {a.mode}"):
        prompt = prompt_for(a.mode, i)
        with tempfile.TemporaryDirectory(dir=os.environ.get("TMPDIR")) as tmp:
            try:
                rec = []
                for t0, p in pieces(TRAILERS / f"{i}.mp4", tmp, cfg["chunk"]):
                    try:
                        raw = judge.rate(p, prompt)
                    except Exception as e:   # one unreadable piece loses that piece, not the whole trailer
                        print(i, f"piece at {t0}s failed:", type(e).__name__, e)
                        raw = ""
                    rec.append(dict(t0=t0, raw=raw))
                    bad += PARSE[a.mode](raw) is None
            except Exception as e:   # one broken video shouldn't stop the shard; it gets retried next run
                print(i, "failed:", type(e).__name__, e)
                continue
        (OUT / a.mode / f"{i}.json").write_text(json.dumps(dict(model=MODEL, chunk=cfg["chunk"], prompt_version=cfg["version"], pieces=rec)))   # saved per trailer
    print("answers that couldn't be read:", bad)


if __name__ == "__main__":
    main()
