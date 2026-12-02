"""What a trailer makes you feel, judged from picture and sound together (Qwen2.5-Omni).

Qwen2.5-Omni takes a video with its audio track as one input. Each trailer is cut into CHUNK-second
pieces; for each piece the model rates EMOTIONS from 0 (not at all) to 3 (strongly) as JSON. A trailer's
score per emotion is the mean over its pieces.

Modes, each with its own cache, so they can be compared on the same pieces:
  av      picture and sound (the main run)
  video   picture only (the audio track is not given), to measure what the sound adds

Checks without labels (see docs/design.md): genre (fear highest in horror, humor in comedy, ...), and
agreement with trailer_sound's AudioSet moods and the CLIP concepts.

Cache: cache/av_judge/{mode}/{imdb_id}.json (per piece: ratings and the raw answer; reruns resume)
Writes data/features/av_judge_{mode}.csv (one row per trailer, mean rating per emotion)

  python -m trailercut.av_judge [--mode av|video] [--shard 0 --shards 4] [--limit N] [--ids tt..,tt..]
  python -m trailercut.av_judge --collect [--mode av]      # cache -> csv only
  python -m trailercut.av_judge --dry [--ids tt..]         # build one input, no model (checks the setup)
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

from .paths import CACHE, FEATURES, TRAILERS

MODEL = "Qwen/Qwen2.5-Omni-7B"
CHUNK = 30
EMOTIONS = ["fear", "tension", "excitement", "sadness", "joy", "humor", "romance", "awe"]
SYSTEM = ("You are Qwen, a virtual human developed by the Qwen Team, Alibaba Group, capable of perceiving "
          "auditory and visual inputs, as well as generating text and speech.")   # the model card's system prompt
# v2: v1 showed the format as {"fear": 0, ...} and the model copied the zeros back on 2 of 5 pilot trailers
# (Hitchcock thrillers rated 0 tension). Now: placeholders instead of numbers, a meaning for each score, and one
# sentence about the piece first so it looks and listens before scoring.
PROMPT_VERSION = 2
PROMPT = ("This is part of a movie trailer. Using everything you {senses}, first write one short sentence about "
          "{describe}. Then, on a new line, rate how strongly it makes a viewer feel each "
          "emotion: 0 = not at all, 1 = a little, 2 = clearly, 3 = strongly. Give the ratings as JSON with "
          "exactly these keys, each a whole number from 0 to 3: "
          + "{" + ", ".join(f'"{e}": n' for e in EMOTIONS) + "}")
SENSES = {"av": "see and hear (picture, music, voices, sound effects)", "video": "see"}
DESCRIBE = {"av": "what happens and how it sounds", "video": "what happens"}
prompt_for = lambda mode: PROMPT.replace("{senses}", SENSES[mode]).replace("{describe}", DESCRIBE[mode])   # not .format: the JSON has braces
OUT = CACHE / "av_judge"


def ffmpeg():
    if shutil.which("ffmpeg") is None:
        import static_ffmpeg
        static_ffmpeg.add_paths()
    return "ffmpeg"


def duration(path):
    out = subprocess.run([ffmpeg().replace("ffmpeg", "ffprobe"), "-v", "error", "-show_entries", "format=duration",
                          "-of", "csv=p=0", str(path)], capture_output=True, text=True).stdout
    return float(out.strip() or 0)


def pieces(path, tmp):
    """Cut the trailer into CHUNK-second mp4 pieces (picture and sound) in tmp."""
    n = max(1, int(np.ceil(duration(path) / CHUNK)))
    out = []
    for k in range(n):
        p = Path(tmp) / f"{k:03d}.mp4"
        subprocess.run([ffmpeg(), "-v", "error", "-y", "-ss", str(k * CHUNK), "-t", str(CHUNK), "-i", str(path),
                        "-vf", "scale=-2:360", "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", "-ac", "1",
                        str(p)], check=True)
        if p.exists() and p.stat().st_size > 2000:   # a last sliver can come out empty
            out.append(p)
    return out


def wav16k(path):
    """The piece's audio as 16 kHz mono float32, read with ffmpeg. qwen-omni-utils' own audio loader
    hands librosa an audioread object, which librosa 1.0 no longer accepts."""
    raw = subprocess.run([ffmpeg(), "-v", "error", "-i", str(path), "-ac", "1", "-ar", "16000", "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def parse(text):
    """The 8 ratings from an answer. JSON first; failing that, "emotion": n pairs anywhere in the text: the
    model often drops the braces, uses full-width commas or writes Fear: 3 (a sixth of the av answers, nearly
    half the picture-only ones)."""
    m = re.search(r"\{.*\}", text, re.S)
    try:
        d = json.loads(m.group(0)) if m else {}
    except json.JSONDecodeError:
        d = {}
    if not all(e in d for e in EMOTIONS):
        d = {k.lower(): int(v) for k, v in re.findall(r'"?(' + "|".join(EMOTIONS) + r')"?\s*[:：]\s*(\d)', text, re.I)}
    vals = {e: d.get(e) for e in EMOTIONS}
    return vals if all(isinstance(v, (int, float)) and 0 <= v <= 3 for v in vals.values()) else None


def build_inputs(proc, piece, mode):
    """The model input for one piece: frames (2 per second), the prompt, and in "av" mode the piece's own
    audio tied to its video so the model hears it in step with the frames."""
    from qwen_omni_utils import process_mm_info
    import transformers.processing_utils as pu
    audio = mode == "av"
    conv = [{"role": "system", "content": [{"type": "text", "text": SYSTEM}]},
            {"role": "user", "content": [{"type": "video", "video": str(piece), "fps": 2.0, "max_pixels": 360 * 640},
                                         {"type": "text", "text": prompt_for(mode)}]}]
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

    def rate(self, piece):
        audio = self.mode == "av"
        inp = build_inputs(self.proc, piece, self.mode).to(self.model.device).to(self.model.dtype)
        # text only: transformers 5 asks for generation_mode="text", 4.x for return_audio=False
        text_only = dict(generation_mode="text") if self.v5 else dict(return_audio=False)
        with self.torch.no_grad():
            ids = self.model.generate(**inp, use_audio_in_video=audio, thinker_max_new_tokens=160, thinker_do_sample=False, **text_only)
        ids = ids[0] if isinstance(ids, tuple) else ids
        return self.proc.batch_decode(ids[:, inp["input_ids"].shape[1]:], skip_special_tokens=True)[0]


def collect(mode):
    rows = []
    for p in sorted((OUT / mode).glob("*.json")):
        rec = json.loads(p.read_text())
        if rec.get("prompt_version") != PROMPT_VERSION:
            continue   # judged with an older prompt
        ok = [r for r in (parse(c["raw"]) for c in rec["pieces"]) if r]   # re-parsed, so parser fixes apply to old answers
        if ok:
            rows.append(dict(imdb_id=p.stem, pieces=len(ok), **{e: float(np.mean([c[e] for c in ok])) for e in EMOTIONS}))
    df = pd.DataFrame(rows).round(3)
    df.to_csv(FEATURES / f"av_judge_{mode}.csv", index=False)
    print(f"-> {FEATURES / f'av_judge_{mode}.csv'} ({len(df)} trailers)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=list(SENSES), default="av")
    ap.add_argument("--shard", type=int, default=0)
    ap.add_argument("--shards", type=int, default=1)
    ap.add_argument("--limit", type=int, default=0, help="first N trailers of this shard (a pilot)")
    ap.add_argument("--ids")
    ap.add_argument("--collect", action="store_true")
    ap.add_argument("--dry", action="store_true", help="build the model input for one trailer's first piece, no model")
    a = ap.parse_args()
    if a.collect:
        return collect(a.mode)
    if a.dry:
        from transformers import Qwen2_5OmniProcessor
        proc, tid = Qwen2_5OmniProcessor.from_pretrained(MODEL), (a.ids.split(",")[0] if a.ids else "tt0032138")
        with tempfile.TemporaryDirectory() as tmp:
            piece = pieces(TRAILERS / f"{tid}.mp4", tmp)[0]
            for mode in SENSES:
                inp = build_inputs(proc, piece, mode)
                print(f"{tid} {mode}: {inp['input_ids'].shape[1]} input tokens, audio in: {'input_features' in inp}")
        return
    ids = a.ids.split(",") if a.ids else sorted(p.stem for p in TRAILERS.glob("tt*.mp4"))
    ids = ids[a.shard::a.shards][: a.limit or None]
    (OUT / a.mode).mkdir(parents=True, exist_ok=True)
    done = lambda i: (OUT / a.mode / f"{i}.json").exists() and \
        json.loads((OUT / a.mode / f"{i}.json").read_text()).get("prompt_version") == PROMPT_VERSION
    todo = [i for i in ids if not done(i)]   # answers from an older prompt are redone
    print(f"{len(todo)} of {len(ids)} trailers to judge ({a.mode}, shard {a.shard}/{a.shards})")
    if not todo:
        return
    judge = Judge(a.mode)
    bad = 0
    for i in tqdm(todo, desc=f"judge {a.mode}"):
        with tempfile.TemporaryDirectory(dir=os.environ.get("TMPDIR")) as tmp:
            try:
                rec = []
                for k, p in enumerate(pieces(TRAILERS / f"{i}.mp4", tmp)):
                    raw = judge.rate(p)
                    rec.append(dict(t0=k * CHUNK, raw=raw, ratings=parse(raw)))
                    bad += rec[-1]["ratings"] is None
            except Exception as e:   # one broken video shouldn't stop the shard; it gets retried next run
                print(i, "failed:", type(e).__name__, e)
                continue
        (OUT / a.mode / f"{i}.json").write_text(json.dumps(dict(model=MODEL, chunk=CHUNK, prompt_version=PROMPT_VERSION, pieces=rec)))   # saved per trailer
    print("answers that weren't valid JSON:", bad)


if __name__ == "__main__":
    main()
