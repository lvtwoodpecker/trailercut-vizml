"""Sound vs picture: per-trailer speech features, the sync rate, and a check of the dialogue anchors.

A spoken line found in the film's subtitles (dialogue_align) places the trailer's sound at a film
moment. The picture alignment places the shot on screen at a film moment too. If the two are within
SYNC seconds, the line plays over its own scene; otherwise it is laid over footage from elsewhere
(voice-over, montage). Lines over unmatched pictures (title cards, new footage) are counted apart.

Per trailer (data/features/av_sync.csv, committed; also read by trailer_features as the "speech" group)
  speech_share     share of the trailer with transcribed speech
  words_per_min    transcribed words per minute of trailer
  lines_found      share of speech segments found in the film's subtitles
  sync_rate        of found lines over a matched picture, share within SYNC seconds
  n_lines_paired   found lines over a matched picture (sync_rate's denominator)
The Talk map (cluster.py MAPS["talk"]) also uses these, from the transcript (blank when the trailer has no lines):
  line_words       mean words per spoken line (Whisper segment): long sentences vs short punchy lines
  question_share   share of lines that end in a question mark
  talk_front       share of the talking time that falls in the trailer's first half
  talk_mood        mean VADER compound of the lines (-1 grim to +1 upbeat); English transcripts only
  quoted_share     lines_found, but blank when the film has no usable subtitles (unknown, not "all new lines")

Check against the hand labels (data/features/av_sync.json): for labeled shots with a source film shot
under a found line, how often the labeled shot's film time is within SYNC seconds of the line.

  python -m trailercut.av_sync
Writes figures/av_sync.png too.
"""
import json

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from . import movienet_io as mn
from .film_features import VADER
from .label_eval import load_gold
from .paths import CACHE, FEATURES, FIGURES
from .style import SPEECH

SYNC = 30


def trailer(imdb_id):
    al = pd.read_csv(FEATURES / "alignment" / f"{imdb_id}.csv")
    dl = pd.read_csv(FEATURES / "dialogue_alignment" / f"{imdb_id}.csv")
    asr = json.loads((CACHE / "trailer_asr" / f"{imdb_id}.json").read_text())
    dur = al.t_end.max()
    shots = mn.shots(imdb_id)
    film_t = ((shots.t_start + shots.t_end) / 2).values
    words = sum(len(s["words"]) for s in asr["segments"])
    paired = sync = 0
    for d in dl[dl.matched].itertuples():
        mid = (d.t_start + d.t_end) / 2
        row = al[(al.t_start <= mid) & (al.t_end > mid)]
        if len(row) and row.matched.iloc[0]:
            paired += 1
            sync += abs(film_t[int(row.film_shot.iloc[0])] - (d.film_t_start + d.film_t_end) / 2) <= SYNC
    lines_found = float(dl.matched.mean()) if len(dl) else 0.0
    return dict(imdb_id=imdb_id, speech_share=float((dl.t_end - dl.t_start).sum() / dur) if len(dl) else 0.0,
                words_per_min=words / dur * 60, lines_found=lines_found,
                sync_rate=sync / paired if paired else np.nan, n_lines_paired=paired,
                **talk(asr, dur), quoted_share=lines_found if len(mn.subtitles(imdb_id)) else np.nan)


def talk(asr, dur):
    """How the trailer talks, from its own transcript: line length, questions, when the talking happens, mood."""
    segs = [s for s in asr["segments"] if s["text"].strip()]
    if not segs:
        return dict(line_words=np.nan, question_share=np.nan, talk_front=np.nan, talk_mood=np.nan)
    st, en = np.array([s["start"] for s in segs]), np.array([s["end"] for s in segs])
    length = en - st
    mood = np.mean([VADER.polarity_scores(s["text"])["compound"] for s in segs]) if asr["language"] == "en" else np.nan
    return dict(line_words=float(np.mean([len(s["words"]) for s in segs])),
                question_share=float(np.mean([s["text"].strip().endswith("?") for s in segs])),
                talk_front=float(length[(st + en) / 2 < dur / 2].sum() / length.sum()) if length.sum() > 0 else np.nan,
                talk_mood=float(mood))


def label_check():
    gold = load_gold().drop_duplicates("key")
    gold = gold[gold.label.str.isdigit()]
    hits = n = 0
    for key, lab in zip(gold.key, gold.label):
        i, s = key.split(":")
        dl = pd.read_csv(FEATURES / "dialogue_alignment" / f"{i}.csv")
        al = pd.read_csv(FEATURES / "alignment" / f"{i}.csv")
        sh = al.iloc[int(s)]
        mid = (sh.t_start + sh.t_end) / 2
        line = dl[dl.matched & (dl.t_start <= mid) & (dl.t_end > mid)]
        if not len(line):
            continue
        fs = mn.shots(i).iloc[int(lab)]
        n += 1
        hits += abs((fs.t_start + fs.t_end) / 2 - (line.film_t_start.iloc[0] + line.film_t_end.iloc[0]) / 2) <= SYNC
    return dict(labeled_shots_under_found_line=n, line_within_sync_of_labeled_shot=hits / n if n else None)


def main():
    ids = sorted(p.stem for p in (FEATURES / "dialogue_alignment").glob("*.csv"))
    df = pd.DataFrame([trailer(i) for i in ids])
    df.round(4).to_csv(FEATURES / "av_sync.csv", index=False)
    paired = df[df.n_lines_paired >= 3]
    summary = dict(trailers=len(df), trailers_with_found_lines=int((df.lines_found > 0).sum()),
                   lines_paired=int(df.n_lines_paired.sum()),
                   pooled_sync_rate=float((df.sync_rate * df.n_lines_paired).sum() / df.n_lines_paired.sum()),
                   median_sync_rate_3plus=float(paired.sync_rate.median()), trailers_3plus=len(paired),
                   median_speech_share=float(df.speech_share.median()), median_words_per_min=float(df.words_per_min.median()),
                   sync_seconds=SYNC, labels=label_check())
    (FEATURES / "av_sync.json").write_text(json.dumps(summary, indent=2))

    fig, ax = plt.subplots(figsize=(5.2, 2.8))
    ax.hist(paired.sync_rate, bins=np.linspace(0, 1, 11), color=SPEECH, rwidth=0.9)
    ax.set_xlabel("share of film lines that play over their own scene")
    ax.set_ylabel("trailers")
    ax.set_title(f"Sound vs picture ({len(paired)} trailers with 3+ lines)", loc="left")
    ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    fig.savefig(FIGURES / "av_sync.png", dpi=150)
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
