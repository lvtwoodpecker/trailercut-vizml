# Design choices

Why the pipeline is built the way it is. Each entry: what we do, why, and what we gave up.
Code paths are under `src/trailercut/`. Numbers are from the 293-trailer run with CLIP ViT-B/32 unless an entry says otherwise.

## Data

**Core set = 293 films.** Films with MovieNet keyframes, synopsis-to-shot alignment and a trailer link.
The synopsis alignment places a shot in the story (synopsis paragraph).

**Film list = all 1,100 keyframe films** (`data/ids/films_1100.csv`, 993 with a MovieNet trailer link;
`paths.IDS`, `TRAILERCUT_FILMS` overrides). Time position in the film covers what `synopsis_pos` adds,
so new films get no synopsis feature (NaN) and we don't build an automatic synopsis alignment for them.
The 293 core films keep a `core` flag. `trailers` only downloads films that have a MovieNet link;
films without one get a trailer through `swap --set expand`. The data funnel figure now counts
keyframe films, then films with a MovieNet trailer link, then films with a working trailer (MovieNet's
or a replacement), then aligned trailers; the synopsis step is gone since it no longer filters films.

**Store IDs and features, not media.** The repo has YouTube IDs, an availability log
(`data/ids/trailer_status.csv`) and extracted features. Videos, keyframes and embeddings are
gitignored and rebuilt by `scripts/run_all.sh`. Keeps the repo small and avoids redistributing
copyrighted footage. Large derived tables that rebuild in about a minute (`film_shots.parquet`,
model predictions and SHAP) are also gitignored.

**Trailers at 360p.** CLIP sees 224 px and TransNetV2 sees 48x27, so higher resolution only costs disk.

**Dead links are replaced only if they align** (`recover.py`). Search YouTube for "Title (year)
official trailer", drop fan edits, reviews, clips, dubs (title in another language), subtitled
uploads (sub, subs, subtitled, untertitel, sottotitol, Korean and Chinese subtitle words), teasers, TV
spots, re-releases and anything outside 45 to 300 s, try official/theatrical titles and 90 to 180 s
videos first, then accept a candidate only if at least 25% of its shots match that film's keyframes. Title filtering alone isn't enough:
the 2nd search hit for *The Godfather Part II* is the *Godfather* anniversary trailer. Real trailers
have a median match share of ~58% and a wrong film should sit near the 5% false-match rate, so 25%
separates them with room on both sides. This needs the 5% impostor cutoff, not the label-picked one
(at 0.515, 79% of impostor scores still clear it), so `align` always saves
`impostor_threshold` next to the cutoff in use and `recover` reads that. Every replaced row has `source=search`, since searched
trailers can be re-release cuts and we may want to check whether they behave differently.
The film's own title is removed before the title filter runs: *Freddy vs. Jason* got zero candidates
because `vs.` tripped it. YouTube is asked for 20 results (it was 10), since the filter throws many out.

**A replacement must also cover the film** (`--min-span 0.2`). A scene clip of the right film aligns
perfectly but only to one stretch of it, so the 25% check passes it. The matched shots' story
positions (10th to 90th percentile) must span at least 20% of the film. The four MovieNet "trailers"
that were scene clips spanned 1% to 3%; every other trailer spans at least 30% (median 71%,
`trailer_audit.csv`), so 20% sits between them.

**`recover --ids` replaces a working trailer.** For a link that plays but is the wrong kind of video
(Scarface's was a VHS-quality TV spot with 0% of shots matched at the impostor cutoff). The old link is
never re-picked, its files are moved to `cache/replaced/{id}/` first, and they are put back if no
candidate passes the 25% check, so a failed search can't leave a film without a trailer.

**Trailer audit: rules only, hard vs soft flags** (`trailer_audit.py`). We want the film's original
theatrical trailer in its original language. Each trailer gets flags from its YouTube metadata
(fetched without downloading), its transcript and its alignment, all from fixed rules so the audit
reruns the same way. Hard flags mean the video isn't what we study and should be swapped: not a
trailer by its title, a home-video ad, a scene clip, a dub, a subtitled or foreign-market upload by
its title (subtitulado, legendado, VOSTFR, Sub.KOR, español, ...), or under 60 s (TV spots, teasers). Soft
flags (re-release title, under 360p, over 240 s) mean swap only if a better candidate exists. A dub
needs Whisper to be confident (p 0.8+) over 15+ s of speech. What we give up: rules can miss what a
person would catch (a re-cut with a clean title). The cutoffs are judgment calls, not tuned: theatrical
trailers mostly run 1.5 to 3 minutes, so 240 s leaves room for long ones while catching extended
previews and featurettes (as a soft flag, since some official trailers do run longer). For dubs,
Whisper's language guess is unreliable on a few words or on music, so a trailer is only flagged when
Whisper is at least 80% sure and has 15+ s of speech to go on. The `subtitled` flag came from
*12 Years a Slave*, whose link was the English trailer with Spanish subtitles: Whisper hears English,
so the `dub` flag can't catch burned-in subtitles. Six core titles had it (12 Years a Slave, Big, The
Usual Suspects, Star Trek, The Avengers, The Ides of March); Twelve Monkeys' is a real Spanish dub.

**Swaps in three steps: search, slow download, apply** (`swap.py`). Swapping 80+ trailers in one
`recover --ids` run hit YouTube's bot check. Splitting it means only the download step talks to
YouTube in bulk, and it can go slowly: one video at a time, a pause between requests (30 s default),
a stop after 3 bot checks in a row, and resume on the next run. Unavailable videos (removed, private,
region-locked) are written into the candidate list with the reason so later runs skip them without
asking YouTube again (`--recheck` retries them, e.g. from another region). Download walks down each
film's ranked candidates until one works. `apply` checks candidates in rank order (`swap.check`) and
keeps the old trailer if none passes.

**Swap check: span, then share or beats other films** (`swap.check`). A candidate passes if its
matched shots span 20% of the film and either 25% of its shots clear the impostor cutoff or it beats
other films on at least 45% of its non-blank shots (`beats_others`: share of shots that match this
film by more than 0.02 better than any of 5 random other films). The 25% rule alone rejected some
real trailers that match weakly overall (dark, grainy, heavily graded): the current *Bourne Identity*
link has 10% of shots at the impostor cutoff, and 17 of 293 current core trailers are under 25%
(in-session). Such trailers still match their own film far better than other films; another film's
trailer rarely does. On the core, 5% of real trailers score under 0.48 on `beats_others` and 1% of
wrong pairings over 0.58, so 0.45 sits below nearly all real trailers. What we give up: a wrong film
with a similar look (same series, same era) could beat 5 random films; the span rule and the review
page are the backstop. `TODO(why):` the 0.02 margin and 5 other films were not tuned. `apply --batch
--retry` judges candidates rejected in earlier runs again, so films rejected under the old rule get a
second look.

**Batch apply for hundreds of films** (`swap apply --batch`). Plain `apply` runs `trailer_prep` and
`embed trailer` per candidate, which reloads TransNetV2 and CLIP every time; fine for 80 films, slow
for the ~800 new ones. `--batch` works in rounds: every undecided film's next downloaded candidate
goes in place, shot detection and CLIP run once over all of them, then each film is aligned and
decided with the same checks. A rejected film tries its next candidate in the next round. Same
decisions, fewer model loads. A film whose check crashes (e.g. failed shot detection) counts as
rejected.

**Long jobs save per item and resume.** `trailers`, `recover`, `swap prepare` and both `swap apply`
modes write their logs after every film, and reruns skip what is already decided (from the status
and recovery logs, or the candidate list). These jobs can run for hours against YouTube; before
this the logs were only written at the end, so an interrupted run lost every decision it had made.
The backup of a film's original trailer in `cache/replaced/{id}/` is written once: a resumed run that
finds one doesn't overwrite it with a half-tried candidate. It is removed after a restore, and renamed
to `replaced/{id}.done-N` once a replacement is accepted (`recover.retire_backup`, called by
`recover`, `swap apply` and `swap apply --batch`), so the next swap of that film starts clean. Before
that fix an accepted swap left its backup in place. The next `backup()` took it for an interrupted run
and skipped moving the trailer's files aside; shot detection and embedding then saw finished files and
skipped too, so the next swap was checked against the old trailer's shots. That hit 22 of 25 swaps on
2026-12-02 (caught and redone). Plain `swap apply` also clears a film's derived files before each
candidate (`clear`), for the same reason: `trailer_prep` and `embed` skip files that exist.

**Films dropped on purpose** (`data/ids/dropped.csv`, `paths.dropped()`). Two films have no theatrical
trailer to study: Payback: Straight Up is the DVD director's cut of Payback, and its only trailer is a
DVD promo; Be There or Be Square has no trailer at all. They stay in `films_1100.csv` and the status
log (the record of what was tried) and are skipped from matching on. `align` leaves them out and
deletes their alignment and dialogue csvs, since later steps list films from those files;
`dialogue_align`, `trailer_sound`, `av_judge` (listing trailers and in `--collect`), the Trailer View's
mood cutoffs and the corpus figure skip them too, and `align_diagnostics` skips trailers with no
alignment file. What we give up: their cached files (transcripts, sound) stay on disk, and every new
step that lists films from a cache has to check `dropped()` itself.

**Status saves update only their own films** (`recover.save`). Each save used to rewrite all of
`trailer_status.csv` from the copy loaded at the start, so two jobs at once undid each other: an
overnight expand batch reverted 12 core swaps (a rerun picked the same trailers again). Now each save
reads the file again, replaces only the films it decided, writes to a side file and renames it, so a
reader never sees half a file. `swap download` also skips a film whose trailer in use is already one
of its candidates. What we give up: nothing locks the file, so two saves in the same instant could
still race; the window is one small write.

**New films: metadata first** (`swap prepare --set expand`). For films new to the dataset, MovieNet's
own link stays the first choice when its YouTube metadata looks like a clean trailer (alive, title
passes the filter, 60 to 240 s); only dead, flagged or missing links get a search. Nothing is
downloaded in `prepare`, and `download` fetches one pick per film by default. This keeps requests to
YouTube low (metadata requests count toward the rate limit too, so they are paced) and leaves no pile
of unused candidate videos on disk.

**Swaps are reviewed on a page, one film at a time** (`swap_review.py`, `curate.sh swap-review`).
Rules and alignment checks can miss what a person would catch (a re-cut with a clean title), so every
replaced trailer (`source=search`) also gets a look by eye. The first tool was contact sheets (`swap
sheet`: several films per image, 4 matched shot pairs each), but they were hard to read. The page shows
one film at a time: the old title struck through, the new title, link and channel, the new trailer
playable from the local file, and 8 of its best-matching shots (spread out, no two within 2 shots of
each other) next to the film keyframes they matched. Verdicts are `g`/`b`/`u` per film, kept in the
browser and exported as JSON per reviewer, like the label tool. Images are film frames, so the page
and `labels/swap_img/` are gitignored. Every core swap is on the page, but of the ~765 new films only
a random sample (`--new`, default 30): enough to estimate how often a new film's trailer is wrong
without watching hundreds. Films are sorted by the share of shots above the impostor cutoff, lowest
first, so the likeliest wrong trailers come up while the reviewer is still fresh.

**Audit flags are checked on a page too** (`audit_review.py`, `curate.sh audit-review`). The audit's
rules can flag a trailer that is fine (a clean official trailer with "4K" in the title) or miss one.
The page shows one flagged trailer at a time, playable, with its flags, what Whisper heard vs the
expected language and the film span, and a swap / keep verdict. `swap search` takes the audit's
`swap` rows overridden by any exported verdicts (`audit_review.decisions()`), so a person has the last
word without editing the audit file.

**Search appends to the candidate list** (`swap search`). A second search for a film adds new
candidates after its existing ones (ranks continue) instead of overwriting the list, so earlier
candidates and the record of what was tried and what is unavailable stay. With `--set expand` and no
`--ids` it searches the new films whose candidates are all tried or unavailable
(`swap.out_of_candidates()`).

**Low-match trailers were checked by eye** (`data/ids/trailer_review.csv`). The 15 lowest-match
trailers and the 3 weakest search replacements are all the right film. Low match comes from foreign
versions, TV spots, dark films and logos or credits, so they stay in the corpus.

**Keyframes as one zip per film** (`movienet.py --pack`). ~880 files instead of ~1.3M JPEGs, which
matters for inode quotas on the cluster. Readers accept either a folder or `path.zip::member` refs.

**Film metadata checked against IMDb** (`data/ids/imdb_meta.csv`, from IMDb's `title.basics`, the
free non-commercial dump). All 1,080 ids in use are real IMDb titles (1,077 films, 1 direct-to-video,
1 TV movie) except Force Majeure (2014), whose MovieNet id is gone from IMDb; it keeps that id as our key
and `imdb_current` points to the live one. Three fixes:
- **Titles and years.** MovieNet only gives a year inside the title, and it cuts 22 titles at a
  hyphen or colon ("X" for *X-Men*), losing the year. Those 22 take IMDb's title and year, and years
  written as "(TV Movie 2006)" are read too, so every film has a year. Other titles stay MovieNet's:
  the remaining differences are naming style (*Se7en* vs *Seven*). For 4 films MovieNet's year is a
  year off IMDb's (festival vs release year); we keep MovieNet's.
- **Genres.** MovieNet's genres are an older IMDb snapshot: for 175 films IMDb now lists a genre they
  lack (*Jaws*, *Aliens* and *The Silence of the Lambs* had no Horror). IMDb's dump only gives its top
  3, so `genres` is the union of MovieNet's list and IMDb's current 3, and `genres_movienet` keeps the
  original. Only genre slices and RQ2's genre controls use genres; the RQ1 model doesn't.
- **What we give up:** nothing ranks genres (IMDb lists them A to Z), so there is no main genre.
  `primary_genre` is just the alphabetically first one (true for every film): Thriller (363 films) is
  primary for 1, Romance (222) and Sci-Fi (182) for none, Drama for 220 of its 679. Error slices,
  TrailerScope and the genre check use every genre a film has; `cluster.py` still uses
  `primary_genre` for its genre NMI and its residualizing (see RQ2).
- **No main genre on purpose** (2026-12-03). IMDb publishes up to 3 genres A to Z with no primary
  field, and MovieNet's meta has only the list (plus `tmdb_id`). Options we looked at: TMDb's genre
  order (needs an API key and 1,080 outside calls, and TMDb doesn't say its order means primary), or
  the rarest tag as the "main genre" (offline, but it's our own rule). We kept all tags: each genre
  bar on TrailerScope is a rate ("of all thrillers, X% are Intense"), so a film should count in each of
  its genres. A main genre only matters when each film has to sit in one bucket (one dot color, a 100%
  composition), and the page no longer has one.
Film lengths match a listed runtime within 15% for all but 2 films (*Australia*, *The Hills Have
Eyes* 2006), probably shorter cuts; alignment doesn't depend on it.

## Trailer processing

**TransNetV2 for trailer shots.** Trailers cut fast (median shot 1.2 s) and use flashes and quick
dissolves that simple histogram detectors miss. MovieNet film shots come with the dataset, so only
trailers need detection.

**3 keyframes per shot at 25/50/75%.** Matches MovieNet's 3 keyframes per film shot, so trailer and
film shots are compared the same way. Avoids the first/last frames, which often sit on a transition.

**Per-trailer letterbox crop** (`embed.bar_box`). Many YouTube trailers are boxed and MovieNet
keyframes aren't; the black bars pull similarity down. Bars are found from the per-pixel max over all
of a trailer's frames: real bars stay black in every frame, dark scenes don't. Cropping per frame
was tried first and hurt dark films (*The Godfather* 0.65 to 0.60); per-trailer crop moved *Rebel
Without a Cause* from 32% to 43% matched with no loss elsewhere.

**Player box from the same bar test** (`player_box.py`, 2026-12-03). The same baked-in bars made the
Trailer View's player look bad: a wide film inside a 16:9 or 4:3 video, put in a fixed box, got
pillarbox bars on top of its own, so the picture sat small in a big black area. So for each trailer
we store the video's display shape (ffprobe) and the picture's box inside the frame, found like
`bar_box` (per-pixel max, threshold 20) but over the tiles of the site's thumbnail sheet; tiles for
missing frames are skipped. 497 of 1,080 trailers have bars baked in. The page sizes its box to the
picture and clips the bars off (see [viz_design.md](viz_design.md)). The tiles are 108 px tall, so the
box is only good to about 1% of the frame, and the step needs the site's sheets, so it runs after
`site_build` and `site_build` runs again to pick it up.

**Re-split likely missed cuts** (`resplit.py`). A trailer shot whose 3 keyframes disagree more than
99% of MovieNet film shots do (lowest keyframe cosine below `film_floor_1pct` in
`alignment_diagnostics.json`) likely spans a cut TransNetV2 missed. For those shots only, we take
TransNetV2's per-frame cut probabilities and split the shot once, at its most likely frame, if that
probability is at least 0.1 (TransNetV2's own cutoff is 0.5) and both halves are at least 6 frames.
Only suspect shots are touched, so the lower cutoff can't add cuts elsewhere.
0.1 is well below the default so the soft cuts TransNetV2 hesitates on (dissolves, flashes) still count, which is fine because only shots already flagged by their keyframes are considered; 6 frames (about a quarter second) keeps flash frames from becoming shots of their own. Neither was tuned. What we give up: at most one split per shot, so a shot hiding two
missed cuts stays partly merged. The shot table and keyframes are rewritten and the trailer's CLIP
embedding is removed, so `embed trailer` and everything after see the new shots. New keyframes and the
shot table are built in a side folder and swapped in, so an interrupted run never leaves keyframes
that don't match the shot table. The log records every
trailer checked (`shot_idx` -1 when nothing split) so reruns skip them.

TransNetV2's per-frame cut probabilities are cached per video (`cache/transnet/`, keyed on the
video's size so a swapped trailer gets its own entry), so `resplit` never runs the network again.
On a core-sized batch that took the re-split from about 4 h to 21 min. `trailer_prep --probs-only`
fills the cache with 4 workers, about 4x faster than `resplit`'s single process.

**Second split pass with CLIP, checked by eye before applying** (`resplit_clip.py`). Shots still
below the film floor after `resplit` get every frame embedded with CLIP. The shot is cut where two
neighboring frames are least alike, and each piece is checked and cut again the same way, up to 3
rounds, with pieces at least 6 frames long. This handles shots hiding more than one missed cut, which
`resplit` can't. It is split into propose, review and apply because CLIP both flags the glued shots
and picks the cut, so applying it would lower the below-floor share (3.4%) partly by construction;
that number can't tell us whether the cuts are real. A by-eye check of a sample (spread evenly over
`sim`, the similarity of the two frames at the cut, shown shuffled so the order doesn't hint at the
answer) is the independent measure, and the `sim` cutoff for `apply` is picked from it. Real shots
that change a lot (fast pans, flashes) also get cut, which is why a cutoff is needed at all. What we
give up: cuts above the cutoff stay unapplied, and hand-labeled trailers are skipped as in `resplit`.
The check found no cutoff to pick: of 48 sampled cuts with a verdict, 77% were real, and the share
stays flat around 80% at every `sim` cutoff (83% at 0.5, 79% at 0.7, 80% at 0.9;
`labels/split_review_ced.json`). `sim` doesn't separate real cuts from fake ones, so every proposal is
applied (`--max-sim 1.0`). What we give up: about 1 in 5 applied cuts splits a real shot in two,
and both halves likely match the same film shot. Applied on every trailer with proposals, glued
shots went from 3.4% (core) to 1.1% of 84,288 trailer shots, with the label cutoff and precision/recall
unchanged.
`TODO(why):` MAX_DEPTH 3 and the 6-frame minimum were not tuned.

## CLIP

**CLIP ViT-B/32, not the bigger H/14** (`backbone_trial.py`). B/32 runs at ~257 images/s on a laptop
GPU vs ~15 for L/14, which made iterating on alignment possible. The plan was to rerun final numbers
with H/14, the backbone Argaw et al. use. A trial on the 9 hand-labeled films, graded like
`label_eval`, settled it the other way: H/14 matches much worse (best F1 0.672 vs 0.893; the top
candidate is the labeled shot 70% of the time vs 94%), and "text card" tracks "night" just as much
(rho 0.55 vs 0.52). B/32 run through the same cluster path scores 0.891, so the gap is the model, not
the setup. Likely reason: bigger CLIP models encode meaning ("a man in a car at night") more than
exact appearance, so look-alike shots from the same scene collapse together, the same failure as the
copy-detection rerank. What we give up: H/14's better zero-shot concepts, which the trial didn't show
for the one we checked. L/14 (0.703) and DINOv2 (0.688), a model trained on images alone, land in the
same place, and turning the blank filter off (its cutoff was tuned on B/32) changes none of them.
Caches are keyed by backbone tag so runs never mix.

**No vision-language model on top** (`vlm_rerank.py`). Qwen2.5-VL asked "is this the same shot?" for
each of CLIP's 5 candidates picks the labeled shot about 70% of the time (7B or 32B, 1 or 3 frames)
vs 94% for CLIP. It does fix about half of CLIP's misses, but CLIP misses only 31 of 549 shots and the
VLM breaks about 30% of the 518 it gets right, so a blend tuned leave-one-film-out puts zero weight on
it. Same-shot is an exact-appearance question, which embeddings answer better than a model that
describes what it sees.

## Alignment (trailer shot to film shot)

**Shot similarity = mean over trailer keyframes of the max over film keyframes.** Each trailer frame
finds its best match among the film shot's 3 frames; averaging makes one lucky frame not enough.

**Explicit no-match.** A trailer shot only counts as matched above a threshold. Trailers contain
footage that isn't in the film (title cards, alternate takes, VFX shots, other films' logos), so
forcing every shot onto a film shot would create false labels.

**Impostor null (no longer sets the threshold).** Score each trailer shot against 3 *other* films;
the 95th percentile of those best scores (0.740) was the threshold before hand labels existed, i.e.
~5% of non-source shots would pass. 1% (0.786 to 0.81) was tried first, but contact sheets showed
matches between 0.72 and 0.79 were almost all correct, so 1% threw away real matches. `align` without
`--threshold` still uses the 5% rule.

**Blank masking.** Black frames and fades match blank frames in *any* film and pushed the 1%
threshold to 0.9975. Shots that look like a solid black/white/grey frame (CLIP similarity > 0.9) are
flagged on both sides: blank trailer shots are never matched and blank film shots are never candidates.

**Top-5 and margin are kept.** The null can't see the main real error, "right scene, wrong shot"
(shot/reverse-shot, coverage of the same moment). Top-5 candidates feed the hand-labeling tool, and
the margin to the best shot outside ±3 neighbors is saved as a confidence signal.

**Hand labels pick the threshold: best F1, now 0.515** (`label_tool.py`, `label_eval.py`). 10 trailers
sampled across decades, each shot labeled against its top-5 candidates (710 usable shots at first, one
labeler; a second labeler came later, see the end of this entry). The 0.74 impostor
cutoff had precision 0.90 but recall 0.60: it threw away 40% of real matches, which become false
negatives in the RQ1 labels. The best-F1 cutoff was 0.535 (precision 0.85, recall 0.91). After the
trailer swaps and the re-split, 639 labels are left and the best-F1 cutoff is 0.515 (precision 0.87,
recall 0.92, `alignment_eval.json`). The `align` stage of
`run_all.sh` re-runs `align --threshold` with `best_f1.threshold` from `alignment_eval.json` once labels exist. What we
give up: 79% of impostor scores clear 0.515, so the null no longer limits matches against the wrong
film, and the labels show most "same scene" and many "not in film" shots get matched too (see
`limitations.md`). The null's pass rate at `T` is still saved as `fpr`.
A second labeler (`gold_anonymous.json`, 9 trailers, 6 shared) agrees with the first on 81% of shared
shots (kappa 0.81). Pooled, the labels pick 0.46, but its F1 is no better than 0.515's (0.906 vs 0.905),
so 0.515 stays: a rerun at 0.46 would move every downstream number for no real gain. `run_all.sh align`
re-picks the cutoff from all `gold_*.json` files, so pin 0.515 before the next align rerun.

**Sequence smoothing tried and dropped** (`align.smooth`, `align_tune.py`). Idea: shots cut from the
same scene should land on nearby film shots, so match the whole trailer with Viterbi. A first version
penalized jumps between distant film shots and dropped real matches (32 to 23 on *The Shining*),
since trailers cut between scenes all the time. The kept version only rewards consecutive matches
that land within `tau` film shots and never penalizes a jump. Against the hand labels its best F1
(0.846) is still below raw best-match (0.879), so `align` doesn't use it. The function stays for
reference.

**Labels belong to one trailer** (`labels/label_trailers.csv`, `label_eval.load_gold`). Labels are
keyed `imdb_id:shot_idx`, so they only mean something for the trailer that was labeled. After a swap,
the same key points at a different shot of a different video. `label_trailers.csv` records the
`youtube_id` each labeled film had, and `load_gold` drops a film's labels when the status log now
shows another trailer. Miami Vice's trailer was swapped, so its 71 labels drop out (639 labels are
used now, `alignment_eval.json`), and so do the second labeler's Prometheus labels;
every step that reads labels (`label_eval`, `align_tune`, `align_diagnostics`, `av_sync`, `rerank`) goes
through `load_gold`. What we give up: those labels, unless that film is labeled again. `resplit` skips
hand-labeled trailers for the same reason: splitting a shot renumbers the ones after it. The second
labeler's Collateral labels use the shot numbers from before one of its shots was re-split, so they
were remapped to the current shots; the file as exported is kept in `labels/raw/`.

**Label tool copies its own images** (`label_tool.copy_images`). The page used to load images by
relative path from `data/`, which broke with per-film keyframe zips (`--pack`) and with
`TRAILERCUT_DATA` pointing elsewhere. It now copies the trailer keyframes and re-saves the film
candidates into gitignored `labels/img/`, so the page works from any data layout and the folder can be
handed to a labeler as is.

## Sound alignment (`trailer_asr.py`, `dialogue_align.py`, `av_sync.py`)

**Whisper on the trailer audio, word timestamps.** Trailer dialogue is cut from the film's soundtrack,
so a transcribed line can be looked up in the film's subtitles and placed in the film without looking
at pixels. faster-whisper `small` with voice activity detection, which skips music-only stretches; it
runs locally (~13 s per trailer), so it isn't on the cluster. Transcripts are copyrighted text and stay
in the gitignored cache; the committed `dialogue_alignment/*.csv` hold times and scores only.

**Fuzzy match to subtitle lines and runs of 2 to 3 lines.** Subtitles split sentences, so runs of
lines are candidates too; fuzzy scoring keeps small transcription errors from breaking a match. A
segment counts as found only with at least 3 words (short lines like "Get in here!" occur all over a
film), a score of at least 90, and a margin of at least 10 over the best match more than 30 s away
from it. These were set by reading matches on a few trailers, not tuned: real lines score 90 or more, while a line like "That's right, there's more" scored 84 against an unrelated subtitle; narration scores around 55 to 65.

**Every subtitle file is read** (`movienet_io.subtitles`, 2026-12-06). 18 of the films' MovieNet subtitle
files are UTF-16 and 3 are MicroDVD (frame numbers instead of times, converted with the film's frame rate);
read as UTF-8 SRT they came out empty, so those films looked like they had no subtitles. With them, 717
trailers have a line found in the film (was 700).

**Sync rate.** For each found line over a matched picture, is the picture's film shot within 30 s of
the line's film time? Yes means the line plays over its own scene; no means it was laid over other
footage (voice-over, montage). Lines over unmatched pictures (title cards, new footage) aren't
counted. Per trailer: `speech_share`, `words_per_min`, `lines_found`, `sync_rate`. 30 s stands in for "the same scene"; it was not tuned.

**Dialogue is not fused into shot matching.** The idea was to use a line's film time to fix or fill
in picture matches. Against the hand labels, a found line is within 30 s of the labeled source shot
only 59% of the time (93 labeled shots under a found line), far below the picture matcher's precision
(0.85). About half of trailer dialogue plays over a different scene, so the sound says little about
where the picture comes from. Dropped; dialogue stays a separate signal (sync rate, the sound track in
the Trailer View).

**Copy detection (SSCD) as a re-ranker: dropped** (`rerank.py`). CLIP matches what a frame shows, so
a look-alike shot elsewhere in the film can outscore the true source. SSCD is trained to find the same
image after crops, color edits and overlays, so it re-scored CLIP's top 20. On the hand labels it is
worse than CLIP alone (top pick right 71% vs 93%, best F1 0.71 vs 0.88), a CLIP + SSCD blend is too
(0.74), and SSCD as an accept/reject gate gave no F1 gain. With only 3 keyframes per film shot,
stricter visual matching doesn't help.

## Trailer sound (`trailer_sound.py`)

**AST trained on AudioSet, not a prompt-based audio-text model.** Each 10 s window of the trailer audio
gets AudioSet class probabilities from AST (`MIT/ast-finetuned-audioset-10-10-0.4593`); we keep 21
tags (music, speech, the 7 mood classes, orchestra, electronic, booms, whooshes, explosions, ...).
These classes were trained on human labels, mood included ("Scary music" is what raters heard), so
we don't have to trust how a text prompt like "dark music" lands. We checked them against genre before
using them: horror is 4.1x on scary music, drama 4.0x on sad, comedy 2.8x on funny, action 5.2x on
explosions. What we give up: only AudioSet's own classes, no free-form descriptions.

**Mood = the mood tag the trailer ranks highest on, as a percentile.** The tags' raw levels differ a lot
(some mood classes fire far more than others), so a raw argmax would give nearly every trailer the same
mood. Ranking each tag across trailers first asks "which mood is this trailer unusually high on".
"Exciting music" is left out: it does not separate action trailers from the rest (1.06x, p 1.0).
`boom_whoosh` (any window above 0.3) and `orchestra_clear` (above 0.2) are presence flags, since a
single boom matters more than the average level. The cutoffs were picked by looking at the share of
trailers per decade at 0.2, 0.3 and 0.5: at 0.5 almost nothing fires, so each tag uses the highest
cutoff that still fires in a readable share of trailers (0.3 for booms and whooshes, 0.2 for orchestra).

**Cuts on the sound.** A cut counts as on a hit with an audio onset (librosa) within 70 ms, compared
with the same cuts shifted by random offsets, so the lift is 1 when cuts ignore the sound. It came out
at 0.98 (median): with onsets this dense (speech, effects) the measure can't see sync. Kept as a
negative result; a beat tracker on music-only stretches is the next thing to try.

## Readable features

**Zero-shot concepts instead of raw embedding dimensions** (`concepts.py`). Shot scale uses MovieNet's
5 classes (ECU, CU, MS, FS, LS) as CLIP text prompts, plus a single `scale_width` summary; content uses
20 named concepts (explosion, gun, kiss, crowd, night, text card, ...). SHAP on these reads as
"close-ups of guns", which SHAP on embedding dimension 317 never can.

**Dialogue from film subtitles.** VADER sentiment and word rate of subtitles overlapping each film
shot. For trailer-level dialogue this is a proxy (it reads what the film says under the matched shots,
not what the trailer plays). The RQ2 "speech" group (below) is measured on the trailer's own audio;
the film-side dialogue features stay for RQ1, where the shot is a film shot.

**`visual_change` = 1 - cos(first, last keyframe).** A cheap stand-in for motion without optical flow.

**Act = classic 1/4, 1/2, 1/4 split of story position.** Simple and explainable; synopsis paragraph
position carries the finer story signal.

## RQ1 model (`model.py`)

**Label: `in_trailer` = at least one matched trailer shot points at this film shot.** 4.1% positive
at threshold 0.515 (3.8% at 0.535 before the swaps and re-split, 2.5% at 0.74).

**Logo and credit shots are dropped** (`model.EDGE`). Film shots in the first and last 1% of each film
are left out of training and scoring. The film's first shot counted as "used" in 23.5% of films vs a
2.5% base rate (measured in-session), because studio logos in the film match the same logos in the
trailer. Left in, they teach the model "the start of the film gets picked". The RQ1 page uses the same
filter. We give up any real picks from the first and last 1%. The Trailer View shows no score for
these shots (`viewer_export` joins model scores by shot).

**LightGBM.** Handles mixed-scale features, missing values (no subtitles, no synopsis paragraph) and
464K rows quickly, and TreeSHAP is exact and fast for it.

**Folds grouped by film.** Shots from the same film share look, cast and score; a random split would
let the model memorize films and inflate every metric.

**Metrics.** Average precision (PR-AUC) instead of accuracy or ROC-AUC because of the ~4% positive
rate. Pooled AP, mean per-film AP, and precision at trailer length (per film, top-k where k is the
number of shots the trailer used), which is the question a trailer editor actually faces.

**Baselines.** Random, position only, shot length only and CLIP only, so every gain is relative to
something simple.

**Shot length confound.** In-trailer shots are longer on average, partly because a longer shot gives
the editor more footage to sample, not because it's more "trailer-worthy". Reported as the
length-only baseline plus `ap_lenadj`, AP computed within shot-length quintiles and averaged.

**CLIP as one block.** The shot embedding is compressed with PCA (64 components, fit without labels)
and added as a group. Its SHAP values are summed into one "other appearance (CLIP)" value. The
readable-only vs readable+CLIP gap shows how much of trailerness our named features miss.

**Ablations drop one group at a time from the full model** and report the metric drop.

**Context and relative features exist but aren't in the default model.** `context` = how a shot looks
next to its film (`distinct`: distance from the film's mean embedding; `novelty`: distance from the 2
shots on each side; `recurrence`: best match more than 10 shots away). `relative` = within-film
percentile ranks of the editing, dialogue, scale, context and content features, since a "long" shot
means different things in different films. `model_tune.py` tried them, plus a lambdarank ranker and two
LightGBM settings, on the same folds: all within 0.003 precision at trailer length of the plain full
model, so `model.py` keeps the original groups. The RQ1 page still uses the relative ranks to bin shots.

**Star features aren't in the model** (`star_features.py`, `star_experiment.py`, 2026-12-04). "Who the
stars are" was one of the inputs an editor has and the model lacked, and MovieNet has cast boxes with
IMDb person ids for 565 of the films, so we tested it: lead on screen, top-3 on screen, number of named
people, the star's box area and a main-character share, added to the full and readable models on the same
folds and settings. Precision at trailer length moved by +0.0007 (95% interval -0.0019 to +0.0032, paired
by film), and a plain "a person is on screen" control did the same. Adding them would also cut the model
to about half the films, so they stay out and the run is kept as a negative result
(`star_experiment.json`). The Findings page shows it as its own card (`rq1_export.stars`,
`viz_design.md`): a negative result is still a result. What the test can't say: the boxes are body boxes on 3 keyframes per shot, an
unannotated shot and an empty one both read 0, and billing order stands in for stardom.

**Tolerance eval (`model_eval.py`).** The aligner can land one or two shots off the true source
(shot/reverse-shot, continuous coverage), which at shot level is a full miss. `model_eval` rescores the
saved out-of-fold predictions counting a pick as a hit if a used shot is within ±k film shots, to see
whether these near misses hide a better model. Random gets the same tolerance, because a wider window
also makes random hits more likely (at ±3, 21% of shots are near a used shot vs 4.1% exact); lift over
that base rate is the fair comparison. Result: lift drops as k grows, so near misses are not the story.

**EBM for the report's feature curves** (`model_ebm.py`). An explainable boosting machine learns one
curve per feature and adds them up, so the curves are the model, not an approximation of it after the
fact like SHAP on LightGBM. No pairwise interactions, so each effect is one curve. Same readable
features, folds and metrics as LightGBM. Out of fold, the EBM gets precision at trailer length 12.9%,
lift 2.38x, per-film AP 0.107 (`model_ebm.json`); LightGBM on the same readable features gets 14.0%,
lift 2.58x, and the full LightGBM with CLIP 15.0%, lift 2.77x (`model_eval.json`). So the glass box gives
up about 1 point of precision for curves you can read, close enough that we use them to explain
trailerness. LightGBM stays the main model (it also takes the CLIP block);
`figures/model_shapes.png` shows its binned SHAP for the same features. Curves
are drawn as odds multipliers on one shared log scale, clipped to where 98% of shots fall, since the
outermost bins hold a handful of shots and swing. It takes ~30 min, so it is an opt-in stage.

**Headline metric: per-film precision at trailer length, reported as lift over random.** Pooled AP
mixes films with different base rates (trailer length vs film shot count), so films with many used
shots dominate it. Per-film precision at trailer length asks each film the editor's question, and lift
makes it comparable across tolerances. Pooled AP stays in the tables as a secondary number.
The lift denominator is the films' mean positive rate, not the rate pooled over shots: precision is
averaged per film, so the base has to be too, or random scores 1.18x (short films have high positive
rates and count once each). Changed 2026-11-06; older logged lifts use the pooled rate.

**Locked test set** (`model_heldout.py`). `model.py` scores every film out of fold, but its settings
were picked by `model_tune` on those same folds. So 20% of films (grouped by film) are set aside before
anything is fit; each model trains once on the rest and is scored once on them. The test films are
pinned in `data/features/locked_test_films.csv` (written by the first run, 20% of films, seed 0), so a
swapped trailer or a dropped film doesn't redraw them: the 2026-12-02 rerun used the same 217. Until 2026-12-05 the
Findings page charted these models; it now charts the 5-fold cross-validation over all films and
quotes the locked test (14.5%) in a note. Both are the share of picks that made the trailer (precision at trailer length; the lift over
random stays in the table). The leak left is that the variants in `model_tune.json` (7 besides random,
all close) were compared on all films; `PARAMS` stayed the plain settings. Story position's gain is tested paired by film (t-test, Wilcoxon, film-bootstrap
interval on the lift difference), since a lift gap alone doesn't say whether it holds across films.
The page quoted the test on the same held-out films as its chart (+0.096, CI 0.013 to 0.181), not the
all-films one (+0.049), so the line and the bars agreed. Since then the held-out test has flipped
twice: +0.006 (p 0.90) after the 2026-12-02 swaps and drops, then +0.084 (CI 0.002 to 0.164, p 0.048)
after 16 more trailers were swapped on 2026-12-04. So the locked-test position result is fragile, not
settled: on 217 films a handful of trailers moves it. All films is the steady one: +0.082 (CI 0.043 to
0.121, p 6e-5). `rq1_export` still exports the held-out test; the page's line ("helps a little:
real, but small") is fixed text, so it now rests on the all-films test.

## RQ2 clustering (`cluster.py`)

**Features per trailer in 6 groups:** pacing, audio, story sampling, dialogue, visual, speech (from
`av_sync.csv`; dropped when that file is missing), plus the talk features (`TALK`, also from `av_sync.csv`).
Clustered on all of them (`ALL_COLS`, 61) and on 5 maps alone (`MAPS`): pacing, audio, story, visual, and
talk (shown as Dialogue), so we can tell which modality drives any structure. `cluster.py` also writes
`feature_groups.json`, every map's features with a label and a plain description, so the page lists the
same features the clustering used.

**k-means with k = 2..8 by silhouette, checked against HDBSCAN.** k-means for interpretable centroids;
HDBSCAN as a check on whether density-based structure exists at all. Talk is fixed at k = 2
(`FIXED_K`), but since 2026-12-06 the silhouette picks 2 for every map anyway (talk's residual space is a
tie, 3 ahead by 0.002).

**One talk map instead of separate dialogue and speech maps** (2026-12-03). Neither old map had real
groups. Their silhouette was flat from k = 2 to 8 (dialogue 0.36 to 0.40, speech 0.28 to 0.30), so
dialogue took k = 8 only because 8 is the top of the range, and speech took 5. They also partly measured
the same thing, how much the trailer talks (words per shot vs words per minute: Spearman 0.40), and the
two maps agreed only at ARI 0.16.

**Talk is how the trailer talks, from its own transcript** (2026-12-06). 8 features (`TALK`, computed
in `av_sync.py`): `speech_share`, `words_per_min`, words per line (`line_words`), share of lines that
are questions (`question_share`), share of the talking in the first half (`talk_front`), mood of the
words (`talk_mood`, VADER, English transcripts only), share of lines quoted from the film
(`quoted_share`) and `sync_rate`. Before this the map was `speech_share` and `words_per_min` only: it
split cleanly (silhouette 0.48) but was close to a scatter of those two numbers. Widened because UMAP on
two features does nothing a plain scatter doesn't. What it costs: silhouette 0.48 to 0.18, so Dialogue is no
longer the clearest split. Two rules carry over from the 2-feature map. Film-side numbers that are
unknown stay unknown: `dlg_words_per_shot` is NaN when the film has no usable subtitles (it was 0
until 2026-12-03, which read as "no dialogue" and pushed those trailers toward the quiet group), and
`quoted_share` is `lines_found` but blank when the film has no subtitles; `cluster.prep` fills the
median, so missing pushes neither way. The film-subtitle mood numbers (`dlg_*`) and `lines_found` stay
in "all" only.

**Stability:** refit on 50 bootstrap 80% subsamples and compare to the full-data labels with ARI.

**Genre/era with a baseline:** NMI with primary genre and decade, compared against the 95th percentile
of NMI with shuffled labels. Without the null, any NMI looks like agreement. Two catches found later:
`primary_genre` is the alphabetically first genre, not a main one, and NMI comes out tiny for a
2-group split even when genre matters (all features: NMI 0.064, yet 26% of comedies vs 83% of horror
films are Intense). So the genre question is answered by the genre check below, not by NMI.

**Residualized clustering is computed but not shown** (`cluster_res_*`, `umap_res_*`). `cluster.py`
regresses one-hot `primary_genre` and decade out of the features (ridge) and re-clusters the rest.
TrailerScope showed it as "Genre and Decade: Removed" until 2026-12-03, then dropped it: it confused
people, its genre and decade bars were flat by construction, and since it only controls for one
alphabetical genre it doesn't test whether the styles are just genre. `TODO(why):` whether to switch
the residualizing to all genre flags or drop it from `cluster.py`.

**Genre check: can genre and decade guess the style?** A logistic regression predicts a trailer's
style from its genre tags (every IMDb genre with 30+ films, as flags), its decade, or both;
cross-validated AUC (macro for the old 5 and 8 group dialogue and speech views). AUC is on the same 0.5 to 1 scale for any
number of groups, unlike NMI, and the flags use every genre instead of the alphabetical first. Plain
accuracy against always guessing the bigger group is reported beside it. Numbers in `results.md`
(2026-12-03; run on the All labels before the talk rerun, 95.7% the same; not rerun after the 2026-12-06
refit, which moved 18 trailers' All style). Read: genre and decade
shape the styles but don't reduce to them.

**Style names from what is left after the overall tag level** (TrailerScope). The 20 picture-tag scores
move together (mean pairwise correlation 0.38), so a cluster high on one is high on all, and raw
differences only say "more of everything". Names come from each style's tags after taking out the
trailer's overall tag level, plus the other feature groups: Intense leans night, scream, explosion,
creature, space and gun, Light-hearted leans laugh, interior, daytime outdoor and crowd. The old name
"Action-heavy" fit the raw tags, but fight leans Light-hearted once the level is out.

**Cluster numbers stay put across reruns** (`keep_numbering`). k-means numbers its clusters
arbitrarily, and TrailerScope names them by number ("cluster 1 = fast cuts"), so a rerun could swap
the names onto the wrong groups. Each new labeling is matched to the previous `clusters.csv` with a
Hungarian assignment on the films they share; new clusters beyond the old count get fresh numbers.

**Current read** (1,080 trailers, `cluster_report.json`, full refit 2026-12-06): every map has 2
groups. Clusters are stable (ARI 0.90 to 0.97) but weakly separated (silhouette 0.09 for all, 0.18 to
0.29 for the maps), and HDBSCAN finds no clumps in any map. Primary-genre NMI beats the null in every map
but audio (0.006 vs 0.007) and stays small (largest 0.064, all); pacing follows decade (NMI 0.115). For
how much genre and decade shape the styles, see the genre check above.

## Model judges (`av_judge.py`, `plot_judge.py`)

**Spoilers are judged from text first** (`plot_judge.py`, Qwen3-32B). A trailer alone can't say what
is a spoiler: the judge has to know the plot. The line between premise and spoiler is the film's
official blurb (MovieNet's "overview"), what every viewer knows before watching; levels run 0 (setup)
to 3 (the ending). Job `paras` rates each paragraph of MovieNet's shot-aligned plot summary (297
films) without telling the model where in the film it sits, so "late" can't stand in for "spoiler":
that is the proxy being checked (final-act share). Paragraphs keep their start and end times, so film
shots map to them by time, not by MovieNet shot numbers. Job `points` turns each full synopsis (815
films) into ~12 leveled plot points; `av_judge --mode spoiler` then asks which points a trailer piece
shows. Inputs are built on the laptop (4 MB of MovieNet text), so the cluster needs nothing else. 32B
in bf16 is ~64 GB of weights, so H200 only.

**The craft prompt shows its JSON shape** (`av_judge --mode craft`, prompt v2). Craft asks for each
10 s piece's role in the trailer, the mood of the music and of the picture, whether they clash, up to
3 genres and the title if recognized. On the v1 pilot (3 trailers) 13 of 44 answers came back as prose
('The role is "setup". The music is tense.') or values without keys. v2 ends with the one-line shape,
and `parse_craft` also reads the prose forms ('the contrast is 0', 'the genres seem to be X and Y',
'I recognize this as "..."') and keeps a piece if any of role, music or picture parses (v1 needed the
role). Each mode has its own prompt version (`MODES`); answers from an older version are redone and
left out of the csv.

**The video spoiler judge is off the site** (2026-12-05, `SPOILER_JUDGE_ON = False` in `rq1_export` and
`viewer_export`). It failed the checks against matched footage (`results.md`, 2026-12-05): pieces that
claim an ending point use no more late-film footage than other pieces, pieces with no film footage at all
still claim a point two thirds of the time, and it disagrees with the shot-based paragraph measure (kappa
-0.08). It reads the plot list, not the picture. The flag keeps the code so a redo can switch it back on;
the shot-based measure (`spoiler_paras`) stays the site's answer.

**Planned redo: how much story a trailer reveals, not how much harm.** The literature has no validated
spoiler severity scale and the enjoyment effects are small and contested (`related_work.md`, section 6),
so the claim is about revealed story. Each plot point gets two separate scores:
- severity: L0 premise (implied by the blurb), L1 development, L2 major turn (an irreversible change, or a
  hidden identity or motive revealed), L3 ending (resolves the central question)
- exposure: E0 absent, E1 glimpse (footage from the scene, outcome can't be inferred), E2 shown (the outcome
  is on screen), E3 stated (in dialogue or a title card)

A spoiler is L2 or higher with E2 or higher; E1 is reported separately as "teased". Footage seconds are not
the score. Controls, each with a bar to pass: decoy points from another film (under 5% yes), pieces with no
film footage (under 10% yes; the old run said yes 67% of the time), mismatched film and trailer pairs (under
5% yes; catches answering from memory), and a human gold set of 60 to 100 (trailer, point) pairs, stratified,
labeled by both teammates with a 5-question rubric (blurb check, severity tree, does the footage come from this
moment, could someone who only saw the trailer answer the plot question, confidence). Agreement target 0.6+:
quadratic-weighted kappa for severity, Cohen's kappa for exposure.

Candidate setups, compared on a 100-trailer pilot:
- timeline grounding: a text LLM places each point on the film (its scene span and its payoff span) from the
  subtitles (707 of 814 films have them), then exposure comes from the trailer's shot matches and dialogue
  alignment
- Qwen3.6-35B-A3B in vLLM with the transcript and the matched keyframes, a yes/no per point with decoys
  mixed in (about 0.3 GPU-h for the pilot, 1 to 2 GPU-h for all)
- Qwen3-Omni-30B-A3B for audio (optional)
- Gemini through Google's API on the public YouTube links, clipped to the pieces (Flash free tier for the
  pilot, Gemini 4 Neon about $9 to $12; the whole run $16 to $75 depending on setup)

The old run was slow mostly because of batch-1 Hugging Face `generate` and re-encoding every piece, not the
model size, so a vLLM setup should be much faster.

## Viz pages

The Trailer View and RQ1 page decisions moved to [viz_design.md](viz_design.md), with the shared
viz design system.

**Across genres on the Findings page** (`rq1_export.genre_card`, `rq1.json` `genres.card`, 2026-12-06).
Eight big genres (Comedy, Drama, Action, Adventure, Family, Romance, Sci-Fi, Horror; `CARD_GENRES`), a film
counted in each of its genres, and two measures in their own units: cuts per minute (every trailer as a dot
over a box of the middle half, whiskers 10th to 90th percentile, all trailers' median as a dashed line) and
music mood (each trailer's strongest AudioSet mood from `trailer_sound.py`, as 100% stacked bars). Not one
primary genre per film: `primary_genre` is just the first IMDb tag (listed A to Z), so it says nothing
about the film. Why this replaced the 2026-12-05 version (a 15-genre heatmap of 8 trait shares, the shape
of a trailer and conflict in the middle by genre): two heatmap columns ("intense" and "action on screen")
were 0.99 correlated, and the shape charts rested on video-model answers that barely vary (`results.md`
2026-12-05).
The two charts were picked from a since-deleted gallery of about 50 genre charts. The eight genres are the
most common, best-loved ones. The older `genres` keys (`measures`, `groups`,
`shape`) are still written, so a page reading the old format keeps working; no page draws them now.
Caveat, still true: genres differ in decade mix (Action and Sci-Fi skew newer), so a genre gap is partly
an era gap (booms or whooshes keeps about half its genre effect once decade is taken out; in-session).

## Pipeline structure

**Staged rebuild vs curation.** `scripts/run_all.sh` only rebuilds outputs from the current inputs, in
named stages, so a change downstream reruns just the stages after it. Steps that change the inputs (dead-link recovery, the trailer audit and swaps,
label pages, variant comparisons against the labels) live in `scripts/curate.sh` and are run on purpose:
they change what every later number is computed from, and the trailer steps are slow under YouTube's
rate limits, so a full rebuild never triggers them.

**`run_all.sh` is a menu, not a run-everything script.** With no arguments it lists the stages and
runs nothing; you name the ones to run. Stages are run on purpose and several take hours (downloads,
shot detection, embeddings, the model), so a bare call shouldn't start all of them. `rq2` (trailer
features, clustering, case studies) and `ebm` are only run when named: RQ2 is a separate part of the
project, and the EBM is slow. Two things moved so the core stages don't need `rq2`: `figures` (data
funnel, alignment and story figures, `summary.json`) is now in `rq1`, and `viewer_export` computes the
Trailer View's loudness and cut curves itself instead of reading `trailer_curves.json` (cached per
trailer in `cache/curves/`, recomputed when the trailer's shot table changes, so a swap or re-split
can't leave stale curves). The script keeps the name `run_all.sh` for now.

## Dataset release (`release.py`)

**Links and annotations only.** `data/release/` holds one table per film (the trailer link in use,
its YouTube title, channel and length, and how well it matches the film: trailer shots, match share,
film span), trailer shot boundaries,
the picture and dialogue alignments, sync features and the hand labels, plus a dataset card. Left
out: videos, frames, audio and transcripts, which are copyrighted (transcripts are the film's
dialogue), and MovieNet's own keyframes, subtitles and annotations, which are research-only under
MovieNet's terms; film shot indices point into MovieNet's shot annotations instead. Labeler names are
replaced by `labeler_1`, `labeler_2`, ... so a public file carries no personal names. The folder is
gitignored and rebuilt from committed files (YouTube titles, channels and lengths come from the
metadata cache and the candidate logs). The annotations are released under CC BY-NC 4.0: non-commercial, to match MovieNet's research-only terms that the alignment depends on.

**The release table has no swap history.** `trailers.csv` lists only the link in use; MovieNet's old
link, whether and why it was replaced, audit flags and review notes stay in `data/ids/` and are not
released. An earlier version had the before and after link per film with reasons; the release only
needs the trailer each film's annotations were made on, and how we got there is our own provenance.

**Card numbers come from the outputs; every build is checked.** The dataset card's numbers (films,
trailer shots, labels, precision/recall and cutoff, glued-shot share) are filled from
`alignment_eval.json`, `alignment_diagnostics.json` and the built tables, so a rebuild can't leave a
stale number in the card. `check()` fails the build if any table has a text column (transcript,
subtitle, words) or a file path, or if the tables disagree (same films in the trailer, shot and
alignment tables, one shot row per alignment row, unique films, YouTube URLs). The card's `configs`
list one config per table so the Hugging Face viewer shows each one. `--push USER/NAME` uploads the
folder to a dataset repo, private unless `--public`, so a push can be looked at before anyone else sees it.

## Dropped from the proposal

- **0.9 alignment accuracy on augmented film shots.** It measured robustness to crops and color
  grading, not correctness on real trailers. Replaced by hand labels.
- **Spoiler stretch goals.** Final-act share started as the only spoiler measure, labeled as a proxy.
  The plot judge's leveled paragraphs (`spoiler_paras`) now test it: the raw avoidance of ending shots
  is all position. The video judge (`av_judge --mode spoiler`) ran but failed its validity checks and is
  off the site; a redo is planned (Model judges, above).
