# Data dictionary

Every file the pipeline writes that someone downstream reads, with its columns. "C" = committed
(not gitignored), "G" = gitignored (rebuilt by the pipeline). Files marked "not written yet" come from
steps that haven't produced a committed output so far.

## IDs and logs (`data/ids/`)

**`core_films_293.csv`** (C): the 293 core films (the pipeline's film list before `films_1100.csv`; still used for keyframes in `run_all.sh data`).
`imdb_id`, `youtube_id` (MovieNet's original trailer link).

**`films_1100.csv`** (C): all 1,100 MovieNet films with keyframes. `imdb_id`, `youtube_id` (MovieNet's
trailer link; empty for the 107 films without one), `core` (1 for the 293 core films, else 0). The
pipeline's film list (`paths.IDS`; `TRAILERCUT_FILMS` overrides).

**`imdb_meta.csv`** (C): one row per MovieNet film (all 1,100), from IMDb `title.basics` (non-commercial
datasets), used by `movienet_io.meta`. `imdb_id` (MovieNet's, our key), `imdb_current` (IMDb's live id;
differs for Force Majeure), `title_type` (`movie`, `video`, `tvMovie`, `tvMiniSeries`), `title` and `year` (only for the 26 films whose MovieNet title is cut short and has no
year, else empty), `genres_imdb` (IMDb's current genres, up to 3, `|`-separated).

**`trailer_status.csv`** (C): one row per film with a trailer in use (1,082: the 293 core films and
789 new ones, added by `swap apply --set expand`; the 2 films in `dropped.csv` keep their rows).
`imdb_id`, `youtube_id` (link actually used), `status` (`ok` / `unavailable` / `error`), `duration` (s),
`title` (YouTube title), `error` (first line of the yt-dlp error, up to 200 chars), `source` (`movienet`
or `search`). `duration` and `title` are empty when the video was already on disk. All rows are `ok`.
Core: 146 `movienet`, 147 `search` (49 dead links; Scarface, four scene clips and Mulholland Drive's dub
replaced with `recover --ids`; 77 flagged trailers swapped with `swap apply`, then 12 more in the
retry, then more after the 2026-12-02 audit review). New films: 322 `movienet`, 467 `search`. Saves re-read the file and replace only the films
they decided, so two jobs can run at once.

**`dropped.csv`** (C, kept by hand): films taken out of the dataset on purpose. `imdb_id`, `reason`.
Read through `paths.dropped()`; every step from matching on skips them (`align` deletes their
alignment and dialogue csvs). Now Payback: Straight Up (the DVD director's cut) and Be There or Be
Square (no trailer exists).

**`trailer_recovery.csv`** (C): every candidate tried by `recover` (dead links, `--ids`) or `swap apply`, appended across runs and after every film (1,411 rows for 940 films). `swap apply` reads it to skip films already decided.
`imdb_id`, `rank` (search order among filtered results, 0-based), `youtube_id`, `title`, `channel`,
`duration` (s, from search results), `match_share` (fraction of non-blank shots matched to the film,
empty if download or alignment failed; `recover` sets it to 0 when the matched shots span under
`--min-span`, default 0.2, of the film), `accepted` (`match_share` at least `--min-match`, default
0.25, and for `swap apply` a span of at least 0.2).

**`trailer_review.csv`** (C): eye check of low-match and recovered trailers. `imdb_id`, `verdict`
(`right film` or `replaced`), `reason` (free text: foreign version, TV spot, dark film, ...; may be empty).

**`trailer_audit.csv`** (C, `trailer_audit`): one row per trailer in use, most flags first.
`imdb_id`, `film` (MovieNet title), `youtube_id`, `source`, `yt_title` (YouTube title, or the title
logged at download if YouTube refused the metadata request), `channel`, `duration` (s), `height`
(best available picture height, px), `language` (Whisper's guess), `expected_language` (from the
film's first production country; empty if not in the lookup), `span` (10th to 90th percentile of
matched shots' `film_story_pos`), `flags` (space-separated, below), `n_flags`, `swap` (any hard flag).
Hard flags: `not_trailer` (title says TV spot, teaser, clip, scene, featurette, Blu-ray, review, ...),
`ad` (transcript sells a home-video edition), `clip` (span under 0.2), `dub` (confident spoken language,
p at least 0.8 with over 15 s of speech, differs from the expected one), `subtitled` (title says
burned-in subtitles or a foreign-market upload: subtitulado, legendado, VOSTFR, Sub.KOR, español, ...),
`short` (under 60 s). Soft
flags: `rerelease` (anniversary, restoration, 4K, ... or a year in the title 3+ years from the film's),
`low_res` (under 360p), `long` (over 240 s). The committed file was written before the alignment was
rerun for the four replaced scene clips, so their rows still show the old `span` and `clip` flag.

**`swap_candidates.csv`** (C, `swap search`): ranked replacement candidates for the audit's `swap` films
whose link is still MovieNet's (overridden by `labels/audit_review_*.json`). A new search appends after a
film's existing candidates, ranks continuing, and skips ones already listed. `imdb_id`, `rank` (0 = first choice: official/theatrical titles,
then 90 to 180 s, then search order), `youtube_id`, `title`, `channel`, `duration` (s, from search),
`unavailable` (YouTube's reason when a download showed the video is gone, private or region-locked;
empty otherwise; `download --recheck` retries these), `source` (`search`; only on rows added since search
appends). The committed list has 122 candidates for 12 films: the core retry search, run when a search
still replaced the list (the first 551 candidates for 83 films were overwritten).

**`swap_downloads.csv`** (C, `swap download`): one row per video attempted. `imdb_id`, `youtube_id`,
`status` (`ok` / `error`), `error` (first line of the yt-dlp error). Bot-check errors are retried on
the next run. The committed log has 83 films downloaded.

**`expand_candidates.csv`** (C, `swap prepare --set expand`): first-choice trailers for films new to the
dataset, same columns as `swap_candidates.csv` plus `source` (`movienet` for MovieNet's own link kept
as rank 0, `search` for search picks ranked from 1). Appended per film. The committed file has 798
films: 349 keep MovieNet's link, 449 have a search pick. Rio Bravo and The Theory of Everything, whose picks
all failed to download, got a wider re-search (20 results) appended.
`unavailable` is filled once downloads have run.

**`expand_downloads.csv`** (C, `swap download --set expand`): same columns as `swap_downloads.csv`.
The committed log has a downloaded pick for all 798 new films.

## Trailer shots (`data/features/trailer_shots/{imdb_id}.csv`, C)

One row per TransNetV2 shot, renumbered after `resplit` splits a shot.
`shot_idx`, `frame_start`, `frame_end` (inclusive), `t_start`, `t_end` (s), `shot_len` (s),
`trailer_pos` (shot midpoint as a fraction of video length, 0 to 1).

## Alignment (`data/features/alignment/{imdb_id}.csv`, C)

One row per trailer shot.

| column | meaning |
|---|---|
| `shot_idx`, `t_start`, `t_end`, `shot_len`, `trailer_pos` | copied from the trailer shot table |
| `film_shot` | best-matching MovieNet film shot index |
| `score` | similarity to that shot (mean over trailer keyframes of max cosine over film keyframes) |
| `margin` | `score` minus the best score outside ±3 film shots of the best |
| `blank` | mean over keyframes of the best CLIP similarity to a solid black/white/grey frame is > 0.9; never matched |
| `matched` | `score >= threshold` and not blank |
| `film_story_pos` | story position (0 to 1, film shot midpoint over film duration) of the matched film shot; empty if not matched |
| `top5`, `top5_scores` | space-separated top-5 film shot indices and scores |

**`alignment_threshold.json`** (C): `fpr`, `threshold`, `source`, `impostor_threshold` (5% impostor cutoff, always saved; used by `recover`), `n_null`, `null_quantiles` (impostor null at
0.5, 0.9, 0.99, 0.999). `source` is `impostor_null` (threshold = null quantile at `fpr`) or `manual`
(`align --threshold`; `fpr` is then the share of impostor scores at or above that threshold). A file
without `source` means `impostor_null`. The committed file is `manual`, threshold 0.535, `fpr` 0.77.

**`alignment_eval.json`** (C): hand-label scores from `label_eval`; keys listed in `labeling_guide.md`.

**`align_tune.json`** (C): raw vs smoothed matching scored against the hand labels (`align_tune`).
`n` (labeled shots, `u` dropped), `trailers`, `current` (raw at the threshold in
`alignment_threshold.json` when it ran: the label-picked cutoff if `align --threshold` ran last), `best`
(`raw`, `smooth`: the best-F1 row of each), `grid` (every row). Each row: `method` (`raw` / `smooth`),
`threshold`, `lam`, `tau` (smooth only), `precision`, `recall`, `f1`, `near_precision` (a match within
±3 film shots of the labeled source counts), `n_pred` (shots predicted matched).

## Sound (`data/features/`)

**`dialogue_alignment/{imdb_id}.csv`** (C): one row per Whisper speech segment of the trailer, no text.
`seg_idx` (segment index in the transcript), `t_start`, `t_end` (trailer s), `n_words`, `film_t_start`,
`film_t_end` (s, the best-matching subtitle line or run of 2 to 3 lines), `score` (fuzzy match, 0 to
100), `margin` (score minus the best score more than 30 s away), `matched` (at least 3 words, score
at least 90, margin at least 10). Film times and scores are empty for segments under 2 words or films
without subtitles.

**`av_sync.csv`** (C): one row per trailer. `imdb_id`, `speech_share` (transcribed speech time over
trailer length), `words_per_min`, `lines_found` (share of segments `matched`), `sync_rate` (of found
lines over a matched picture, share whose film time is within 30 s of the picture's film shot; empty
when there are none), `n_lines_paired` (those lines; `sync_rate`'s denominator). The talk features,
from the transcript, blank when the trailer has no lines: `line_words` (mean words per Whisper segment),
`question_share` (share of lines ending in a question mark), `talk_front` (share of talking time in the
trailer's first half), `talk_mood` (mean VADER compound of the lines, -1 to 1; English transcripts only),
`quoted_share` (`lines_found`, but blank when the film has no usable subtitles).

**`av_sync.json`** (C): `trailers`, `trailers_with_found_lines`, `lines_paired`, `pooled_sync_rate`
(weighted by `n_lines_paired`), `median_sync_rate_3plus` and `trailers_3plus` (trailers with 3+ paired
lines), `median_speech_share`, `median_words_per_min`, `sync_seconds` (30), `labels`
(`labeled_shots_under_found_line`, `line_within_sync_of_labeled_shot`: share of those where the line's
film time is within 30 s of the labeled source shot).

**`trailer_sound.csv`** (C, `trailer_sound`): one row per trailer. AST (AudioSet tagger) probabilities per
10 s window of the trailer audio. `imdb_id`, `music_share` (share of windows with Music above 0.5), then
the mean probability over windows of each kept AudioSet tag: `music`, `speech`, `silence`,
`exciting_music`, `scary_music`, `sad_music`, `happy_music`, `tender_music`, `angry_music`,
`funny_music`, `orchestra`, `choir`, `electronic_music`, `rock_music`, `hip_hop_music`, `pop_music`,
`drum`, `explosion`, `gunshot`, `whoosh`, `boom`. `cut_on_hit` (share of cuts with an audio onset
within 70 ms), `cut_on_hit_lift` (over the rate for the same cuts shifted by random offsets; 1 = no
sync; empty under 5 cuts or onsets), `boom_whoosh` (any window with Boom or Whoosh above 0.3),
`orchestra_clear` (any window with Orchestra above 0.2), `mood` (`scary`, `angry`, `sad`, `tender`,
`happy` or `funny`: the mood tag with the trailer's highest percentile among all trailers),
`dark_mood` (mood is scary or angry).

**`av_judge_{mode}.csv`** (C, `av_judge`; all four modes written; `spoiler` failed its validity checks and is
not used on the site, `results.md` 2026-12-05). Dropped films are left out, and only answers from the mode's current
prompt version (`MODES`) count.
- `av` (picture and sound), `video` (picture only): one row per trailer. `imdb_id`, `pieces` (30 s
  pieces with a parsed answer), then the mean 0 to 3 rating over those pieces for `fear`, `tension`,
  `excitement`, `sadness`, `joy`, `humor`, `romance`, `awe`.
- `craft`: one row per 10 s piece. `imdb_id`, `t0` (piece start, s), `role` (`logo`, `setup`,
  `conflict`, `montage`, `climax`, `title`, `credits`, `button`, `other`), `music` (`none` or a mood:
  `tense`, `sad`, `happy`, `epic`, `romantic`, `playful`, `dark`), `picture` (`neutral` or a mood),
  `contrast` (0 fits, 1 a bit off, 2 clashes), `genres` (up to 3, `|`-separated), `recognized` (title
  or empty). A piece counts if any of role, music or picture was read; the others can be empty.
- `spoiler`: one row per 30 s piece (813 trailers, 3,802 parsed pieces). `imdb_id`, `t0`, `level` (0 to 3, beyond the premise), `shows`
  (numbers of the plot points it shows, `|`-separated), `points_level` (highest `plot_points.csv`
  level among them; -1 if it shows none).

**`plot_paras.csv`** (C, `plot_judge --job paras`; 297 films, 4,201 paragraphs): one row per paragraph of
MovieNet's shot-aligned plot summary. `imdb_id`, `para` (0-based), `t_start`, `t_end` (s in the film,
so film shots map by time), `level` (0 setup to 3 the ending, against the official blurb; empty if
unparsed).

**`spoiler_paras.json`** (C, `spoiler_paras`): do trailers avoid spoilers or just late film. `films`, `shots`,
`picked_share`; `levels` per spoiler level 0 to 3: `share_of_shots`, `raw` and `adjusted` (`lift`, `lo`, `hi`: picked
vs the average shot, and vs picks expected from position alone, the pick rate in the same twentieth of the film;
95% intervals from resampling films); `trailers`: `n`, `with_an_ending_shot`, `with_an_ending_shot_if_random`,
`trailer_shots_from_endings`, `film_shots_in_endings`.

**`plot_points.csv`** (C, `plot_judge --job points`; 814 films, 9,770 points): ~12 rows per film with a
full synopsis. `imdb_id`, `point` (1-based, story order), `level` (0 to 3), `text` (one sentence).

**`alignment_diagnostics.json`** (C, `align_diagnostics`): `threshold` (cutoff in use), `labels` (per
hand-label kind `right shot`, `wrong shot`, `same scene, other shot`, `not in film`: `n`,
`median_score`, `above_cutoff` share), `language` (per trailer group `English`, `other language`,
`no speech` from Whisper: `trailers`, `median_match` rate), `cuts` (`film_floor_1pct`: keyframe
consistency, the lowest cosine between a shot's 3 keyframes, that only 1% of MovieNet film shots fall
below; `trailer_shots`; `trailer_below_floor`: share of trailer shots below it, likely missed cuts).

**`resplit_log.csv`** (C, `resplit`): appended per trailer. `imdb_id`, `shot_idx`
(the shot that was split, numbered as before the split; -1 for a trailer checked with nothing to
split), `split_frame` (first frame of the second half), `prob` (TransNetV2's cut probability there;
empty for -1 rows).

**`split_proposals.csv`** (C, `resplit_clip propose`): appended per trailer, one row per proposed cut
inside a shot still below the film floor. `imdb_id`, `youtube_id` (trailer the proposal was made on;
rows for an older trailer are ignored), `shot_idx`, `frame_start`, `frame_end` (the shot as it was),
`cut_frame` (first frame of the new piece), `sim` (cosine between the CLIP embeddings of the frames
just before and at the cut; lower = more likely a real cut), `depth` (0 for the first cut in a shot,
up to 2 for cuts inside its pieces). A `shot_idx` -1 row marks a trailer checked with nothing to cut.
**`split_applied.csv`** (C, `resplit_clip apply`): one row per trailer cut: `imdb_id`, `youtube_id`,
`cuts` (number applied), `max_sim` (cutoff used).

**`rerank_eval.json`** (C): `clip`, `sscd`, `blend` (CLIP + SSCD), each with `best_f1` (`threshold`,
`precision`, `recall`, `f1`, `near_precision`, `n_pred`, as in `align_tune.json`) and
`recall_no_threshold` (share of labeled sources that are the top pick).

## RQ1: film shots (`data/features/film_shots.parquet`, G, ~65 MB)

One row per film shot of every film with an aligned trailer.

| group | columns |
|---|---|
| ids | `imdb_id`, `shot_idx`, `t_start`, `t_end` |
| position | `story_pos` (shot midpoint over film duration, 0 to 1), `act` (0/1/2 from a 1/4, 1/2, 1/4 split of `story_pos`), `synopsis_pos` (synopsis paragraph index over paragraphs minus 1, 0 to 1, empty for shots no paragraph covers) |
| dialogue | `dlg_words` (words in subtitles overlapping the shot), `dlg_rate` (words / max(shot_len, 0.5 s)), `dlg_has` (0/1), `dlg_sentiment` (VADER compound, empty when no subtitle overlaps) |
| scale | `scale_ecu`, `scale_cu`, `scale_ms`, `scale_fs`, `scale_ls` (softmax over the 5 scale prompts, CLIP logits ×100; sums to 1), `scale_width` (expected scale index, 0 = ECU to 4 = LS) |
| content | raw CLIP cosine to each prompt, mean over keyframes: `c_explosion`, `c_gun`, `c_fight`, `c_chase`, `c_running`, `c_kiss`, `c_crying`, `c_scream`, `c_laugh`, `c_crowd`, `c_night`, `c_day_outdoor`, `c_creature`, `c_space`, `c_water`, `c_city`, `c_interior`, `c_text_card`, `c_logo`, `c_blood` |
| editing | `shot_len` (s), `visual_change` (1 minus cosine of first and last keyframe) |
| label | `trailer_hits` (matched trailer shots pointing here), `in_trailer` (hits > 0) |

## RQ1 model outputs

`model`, `model_tune` and `rq1_export` leave out film shots with `story_pos` below 0.01 or above 0.99
(studio logos and credits, `model.EDGE`), so their row counts are lower than `film_shots.parquet`.
`model.load` also adds, in memory only, `distinct`, `novelty`, `recurrence` (group `context`) and
`rel_<feature>` within-film percentile ranks (group `relative`) for `shot_len`, `visual_change`,
`dlg_words`, `scale_width`, the 3 context features and the 20 concepts.

**`model_report.json`** (C): `n_shots`, `n_films`, `positive_rate`, `folds`, `clip_pcs`, `groups`,
`models` (per model: `ap`, `ap_film`, `r_prec`, `ap_lenadj`), `ablation_drop` (full minus each
ablation, per metric), `shap_mean_abs_by_group` (mean |summed SHAP| per group), `shap_mean_abs_top`
(15 largest mean |SHAP| columns). `groups` lists each group's columns except `clip`.

**`model_preds.parquet`** (G): `imdb_id`, `shot_idx`, `shot_len`, `in_trailer`, then one out-of-fold
score column per model (`random`, `position_only`, `length_only`, `clip_only`, `readable`, `full`,
`full_minus_<group>` for the 5 readable groups and `clip`).

**`model_eval.json`** (C): keys `k0`, `k1`, `k3`, `k5` (tolerance in film shots), then one entry per
model (`random`, `position_only`, `length_only`, `clip_only`, `readable`, `full`) with `base_rate`
(share of shots within ±k of a used shot; what random scores as precision), `ap` (pooled AP against
the ±k label), `prec_at_k` (per film, share of the top-m shots within ±k of a used shot, m = shots the
trailer used, averaged over films), `recall_at_k` (per film, share of used shots with a top-m shot
within ±k, averaged) and `lift` (`prec_at_k` over the films' mean ±k positive rate, so random is 1x;
before 2026-11-06 it was over the pooled `base_rate`, which gave random ~1.18x). `k0` is the exact-shot score.

**`model_tune.json`** (C): `n_shots`, `n_films`, `positive_rate`, `variants` (per variant: `ap`,
`ap_film`, `r_prec`, `ap_lenadj`, and `lift` = `r_prec / positive_rate`). Variants: `random`, `full`,
`full+context`, `full+relative`, `full+context+relative`, `rank: full+context+relative`, `rank, slower
learning`, `rank, smaller trees`. The committed file was computed at threshold 0.74, before the
re-alignment at 0.535.

**`model_ebm.json`** (C, `model_ebm`): `metrics` (out of fold, same folds as `model.py`: `ap`, `ap_film`,
`r_prec`, `ap_lenadj`, `lift` = `r_prec` over the films' mean positive rate), `lightgbm_readable_lift` (the
`readable` lift at k0 from `model_eval.json`), `curves` (per readable feature, from a fit on all films:
`x` bin edges, `score` per bin in log-odds, `importance` = mean absolute score).

**`model_heldout.json`** (C, `model_heldout`): `locked_test` (`train_films`, `test_films`,
`test_shots`, `models`: per model `random`, `position_only`, `length_only`, `clip_only`, `readable`,
`full`, `full_minus_position`, the `model_report` metrics plus `lift`, each trained once on 80% of
films and scored on the other 20%). `position_all_films` (out-of-fold scores) and
`position_locked_test`, each with `full_vs_without_position` and `position_only_vs_random`, paired by
film: `films`, `lift_a`, `lift_b`, `lift_diff`, `ci` (95%, films resampled), `films_better`,
`films_worse`, `films_tied`, `t_test_p`, `wilcoxon_p`.

**`star_experiment.json`** (C, `star_experiment`; an experiment, read by no other step): do star features
help the RQ1 model. `n_shots`, `n_films` (the 565 films with named cast annotations), `positive_rate`,
`folds`, `clip_pcs`, `features` (the 5 star features). `models`: `full`, `full+star`, `readable`,
`readable+star`, `full+person`, each with the `model_report` metrics plus `lift` (`r_prec /
positive_rate`). `paired_delta`: `full+star vs full`, `readable+star vs readable`, `full+person vs full`,
each with `r_prec` and `ap_film`: `mean` (per-film difference), `ci95` (bootstrap over films),
`films_better`, `films_worse`, `n_films`. `univariate`: per feature and `person_on`, `share_on` (share of
shots where it is above 0), `p_trailer_on`, `p_trailer_off` (share of those shots in a trailer).
`coverage`: `any_box`, `any_named` (share of shots), `films_with_lead_detected`. `star_gain_share`: each
star feature's share of the model's total split gain, for the two +star models.

Star features (`star_features.star_table`, computed in memory, not saved; from MovieNet's
`annotation/{imdb_id}.json` cast boxes and the billed cast order in `meta/{imdb_id}.json`). Per film
shot, 0 when the shot has no box, which also covers shots MovieNet never annotated:

| column | meaning |
|---|---|
| `lead_on` | 1 if the top-billed actor is detected on any of the shot's 3 keyframes |
| `top3_on` | 1 if any of the top 3 billed actors is detected |
| `n_named` | distinct named people (IMDb person ids) detected |
| `star_area` | largest body box of a top-3 actor, as a share of the frame |
| `star_share` | for the named people in the shot, the highest share of the film's named shots they are in (how much of a main character is on screen, relative to the film) |
| `person_on` | 1 if the shot has any body box, named or not (the control: a person vs a star) |

**`locked_test_films.csv`** (C, `model_heldout`): `imdb_id` of the 217 locked test films. Written on the
first run (20% of films, seed 0) and read on every later one, so data changes don't redraw the test.

**`model_shap.parquet`** (G): `imdb_id`, `shot_idx`, one out-of-fold SHAP column per readable
feature, `clip` (sum over the CLIP PCs), `bias`. Values are in log-odds; a row sums to the full
model's log-odds for that shot.

## RQ2: trailers (`data/features/trailers.parquet`, C)

One row per trailer. Ids: `imdb_id`, `imdb_current`, `title`, `year`, `decade`, `genres` (MovieNet's
plus IMDb's current ones), `genres_movienet`, `primary_genre` (first of `genres` alphabetically, true for every film; not a main genre, and
Thriller, Romance and Sci-Fi almost never land there).

| group | columns |
|---|---|
| pacing | `n_shots`, `duration` (end of last shot, s), `cuts_per_min` (shots per minute), `shot_len_median`, `shot_len_cv` (std / mean), `pace_q1..q4` (shots per minute in each quarter of the trailer, a shot counted in the quarter holding its midpoint), `pace_accel` (slope of log shot length against `trailer_pos`; negative = shots get shorter toward the end; empty under 3 shots) |
| audio | from the mono WAV, RMS in dB relative to the trailer's loudest frame (so 0 = loudest): `rms_mean_db`, `rms_dynamic_range` (95th minus 5th percentile dB), `quiet_frac` (share of frames below -40 dB), `onset_rate` (onsets per minute), `centroid_mean` (spectral centroid, Hz), `rms_q1..q4` (mean dB per quarter) |
| story | `match_rate` (matched shots over all shots, blank ones included), then over matched shots' `film_story_pos`: `story_mean`, `story_median`, `story_max`, `story_std`, `first_act_share` (< 0.25), `final_act_share` (> 0.75), `order_corr` (Spearman of trailer position vs story position; empty under 3 matched shots) |
| dialogue | over each distinct matched film shot, from the film subtitles overlapping it: `dlg_words_per_shot` (mean words; empty (NaN) when the film has no usable subtitles, 273 trailers, since unknown is not zero words; 1 trailer has a real 0), `dlg_sentiment_mean`, `dlg_sentiment_std` (VADER compound, shots with text only), `dlg_neg_share` (share with compound < -0.05) |
| visual | means over trailer shots: `scale_width_mean`, `c_<concept>_mean` for the 20 concepts (e.g. `c_gun_mean`) |
| speech | copied from `av_sync.csv`: `speech_share`, `words_per_min`, `lines_found`, `sync_rate` (only when that file exists) |
| talk | not a `GROUPS` entry: the talk map's extra columns from `av_sync.csv` (`trailer_features.TALK`): `line_words`, `question_share`, `talk_front`, `talk_mood`, `quoted_share` |

**`trailer_curves.json`** (C, `trailer_features`; the views no longer read it, see `cache/curves/`): object keyed by IMDb ID; each has `rms_db` (100 values, dB relative to
the loudest frame, interpolated over trailer time) and `cuts` (100 counts of shots whose midpoint falls
in each bin).

**`case_studies.json`** (C, `case_studies`): one object per angle: `order` (`order_corr`), `ending`
(`final_act_share`), `sync` (`sync_rate`), `model` (`model_precision`: per-film precision of the
`full` model at trailer length). Each has `column`, `n_trailers` (trailers with enough data: 15+
matched shots, 5+ paired lines, or 10+ used shots for `model`) and two lists of the top and bottom
`--n` (default 5) trailers, each `imdb_id`, `title`, `genre`, `value`.

## Clusters

**`clusters.csv`** (C): one row per trailer. `imdb_id`, `title`, `year`, `genres` (every genre,
`|`-separated; TrailerScope's genre menu and bars read this), `primary_genre` (first listed, so
alphabetically first; not a main genre),
`youtube_id`, k-means label `cluster_<map>` for `all`, `pacing`, `audio`, `story`, `visual`, `talk`
(`all` = the 61 features in `cluster.ALL_COLS`; `talk` = Dialogue: the 8 `trailer_features.TALK` columns,
2 groups; it replaced `cluster_dialogue` and `cluster_speech` on 2026-12-03 and grew from 2 features to 8 on
2026-12-06), the same after regressing out
`primary_genre` and decade as `cluster_res_<map>` (not shown on TrailerScope since 2026-12-03), and
`umap_x_base`, `umap_y_base`, `umap_x_res`, `umap_y_res` (UMAP of all features, before and after).
It also carries every `trailers.parquet` feature column and a UMAP per map, `umap_base_<map>_x/y`
and `umap_res_<map>_x/y`. Cluster numbers follow the previous `clusters.csv` (`keep_numbering`: each
new cluster takes the number of the old one it shares the most films with, a Hungarian match), since
TrailerScope names clusters by number.

**`cluster_report.json`** (C): `{baseline, residual}`, each a list with one object per feature set
(`all` first, then the 5 maps: `pacing`, `audio`, `story`, `visual`, `talk`). Keys: `modality`,
`n_features`, `best_k` (the k used: best silhouette, or the fixed k for `talk`), `silhouette` (k-means
silhouette for k = 2 to 8, keyed by k as a string), `stability_ari_mean`, `stability_ari_std` (50
refits on 80% subsamples), `hdbscan_n_clusters`, `hdbscan_noise_frac`, `genre` (NMI with `primary_genre`),
`decade` (NMI), each `{nmi, null_p95, p}` (`p` = share of 200 shuffles with NMI at least as high). Also
`stability_jaccard_*`, `hdbscan_ari_vs_km` and `profiles` (per cluster: count, top features, top
primary genres and decades). Top level also has `cross_modality_baseline` / `_residual` (ARI, NMI and
Cramér's V between every pair of maps) and `baseline_vs_residual` (per map, how much the
residualized clusters keep and how far genre and decade NMI drop), and `feature_groups` (as below).

**`feature_groups.json`** (C, `cluster`; `site_code` ships it next to `clusters.csv`): `views`, one per map
(`all` and the 5 in `MAPS`): `key`, `name` (the page's name: All, Pacing, Sound, Story, Visuals, Dialogue),
`features` (columns), `k`, `silhouette` (`base`, `res` at that k), and for `talk` its `styles` (names per
cluster, per space) and `names_considered`. `families`, one per feature family (`pacing`, `audio`, `story`,
`visual`, `talk`, `film_dialogue`): `key`, `name`, `features` (each `key`, `label`, `desc`, `family`,
`views` it is in).

## Summary and labels

**`summary.json`** (C): `funnel` (film counts per step), `corpus` (`trailers`, `trailer_len_median`,
`shots_per_trailer_median`, `shot_len_median`), `story_depth` (`pooled_first_quarter`,
`pooled_final_quarter`, `median_trailer_final_act_share`), `alignment` (`trailer_shots`, `blank`,
`matched`, `match_rate_per_trailer_median`). The numbers behind the figures.

**`labels/label_sample.json`** (C): list of the sampled IMDb IDs. **`labels/label_trailers.csv`** (C,
kept by hand): `imdb_id`, `youtube_id` of the trailer each labeled film had when it was labeled.
`label_eval.load_gold` drops a film's labels when its trailer in `trailer_status.csv` differs (so far
Miami Vice's 71 labels and the second labeler's Prometheus labels, after their swaps). Add a row when
labeling a new film. **`labels/gold_<name>.json`** (C, `gold_ced.json` and `gold_anonymous.json`, the
second labeler's): `{labeler, labels}`, labels keyed `imdb_id:shot_idx` with a film shot index, `s`, `n` or
`u`. **`labels/raw/`** (C): a labeler's file as exported, when the committed copy was changed
(`gold_anonymous.json`: Collateral's shot numbers remapped after a re-split). **`labels/label_tool.html`** (G): the page, with each shot's top-5 candidates embedded.
**`labels/img/{id}/`** (G): images the page shows, copied by `label_tool`: `t_shot_XXXX_img_{0,1,2}.jpg`
(trailer keyframes) and `f_shot_XXXX_img_1.jpg` (film candidates, re-saved as JPEG).
**`labels/swap_review.html`** (G, `swap_review`): the swap review page, with every replaced trailer
(`source=search`) embedded: `id`, `film`, `old` (MovieNet link's YouTube title, "dead link" or "no
MovieNet link"), `old_url`, `new`, `channel`, `url`, and 8 `pairs` (`t`, `f` image paths, `time` in
the trailer in s, `pos` story position of the film shot). **`labels/swap_img/{id}/`** (G): `t_XXXX.jpg`
(trailer keyframe of shot XXXX) and `f_XXXX.jpg` (matched film keyframe). **`labels/swap_review_<name>.json`**
(Export from the page): `{reviewer, verdicts}`, verdicts keyed by IMDb ID: `g` good, `b` bad, `u` unsure.
The page holds every replaced core trailer and a random sample of new films (`--new`, default 30; their
`film` ends in "(new film)"), each with `share` (share of non-blank shots above the impostor cutoff),
sorted by `share`, lowest first.
**`labels/audit_review.html`** (G, `audit_review`): the audit review page, every row of
`trailer_audit.csv` with a flag embedded: `id`, `film`, `title`, `channel`, `flags`, `rule` (the audit's
`swap`), `lang`, `want` (expected language), `span`, `url`; plays the trailer from `../data/trailers/`.
**`labels/audit_review_<name>.json`** (C, Export from the page): `{reviewer, verdicts}`,
verdicts keyed by IMDb ID: `swap` or `keep`. `audit_review.decisions()` applies them over the audit's
`swap` column, later files winning.
**`labels/split_review.html`** (G, `resplit_clip review`): the split review page, a sample of
proposed cuts with the trailer clip and 4 frames each (shot start, just before, just after, shot end)
from **`labels/split_img/`** (G). **`labels/split_review_<name>.json`** (Export from the page):
`{reviewer, verdicts}`, verdicts keyed `imdb_id:cut_frame`: `y` real cut, `n` same shot (key `x`), `u` unsure.

## Trailer View data (`viz/data/`, G)

Written by `viewer_export`, read by Trailer View (`viz/trailerView.html`) and the About page. Compact JSON, NaN written as `null`.

**`index.json`**: list, one entry per trailer: `id`, `title`, `year`, `genre` (first genre), `shots`,
`match_rate`. Also each trailer's order numbers from
`trailers.parquet` for the "Compared with all trailers" panel: `order` (`order_corr`), `mean_pos`
(`story_mean`), `first`, `last` (`first_act_share`, `final_act_share`).

**`{imdb_id}.json`**: one trailer. `yt` is its YouTube id (from `trailer_status.csv`); the page plays the
trailer from YouTube. The public build's copy (`site/data/{imdb_id}.json`, `site_build`) adds `sheets`
(where each frame sits in the thumbnail sheets) and `player`, the trailer's entry in `player_box.json`
(left out for a trailer missing there; the page then uses its fixed player box).

**`data/features/player_box.json`** (C, `player_box`): `{imdb_id: {aspect, box}}`, 1,080 trailers
(679 at 16:9, 90 at 4:3, 63 at 2.35, 32 at 1.85, 22 at 2.41, the rest scattered).
`aspect` is the video's display shape (width / height times the pixel aspect, from ffprobe on the
local video). `box` is `[x0, y0, x1, y1]`, where the picture sits inside the frame as fractions; it is
`[0, 0, 1, 1]` when no bars were found and something smaller for the 497 trailers with bars baked in.
Found from the trailer's thumbnail sheet like `embed.bar_box`: per-pixel max over the tiles, rows and
columns brighter than 20 on average are picture, tiles for missing frames skipped, and a box under 30%
of the frame is thrown out.

| key | meaning |
|---|---|
| `id`, `title`, `year`, `genres`, `duration` | ids; `duration` = end of the last trailer shot (s) |
| `speech` | one list per transcript segment: `[t_start, t_end, matched (0/1), film position of the matched line (0 to 1) or null, text, words as [start, end, word], VADER sentiment of the line (-1 to 1)]`; empty without a transcript |
| `sound` | `win` (10 s), `music` (Music probability per window), `mood` (per window: the mood above its 90th percentile over all windows, the most so if several, else null); from `cache/trailer_sound/`, null without it |
| `curves` | `rms_db`, `cuts` as in `trailer_curves.json`, computed by `viewer_export` (cached in `cache/curves/`) |
| `shots` | one list per trailer shot: `[t_start, t_end, matched (0/1), film_shot or -1, score, blank (0/1)]` |
| `shot_colors` | average color (`#rrggbb`) of each trailer shot's middle keyframe |
| `film.runtime` | film runtime (s, end of the last film shot) |
| `film.n`, `film.story_pos`, `film.shot_len`, `film.in_trailer` | per film shot, from `film_shots.parquet` |
| `film.start`, `film.end` | film shot extent as a fraction of runtime (for the barcode) |
| `film.color` | average color of each film shot's middle keyframe; `null` if the image can't be read |
| `film.trailerness`, `film.trailerness_readable` | out-of-fold scores of the `full` and `readable` models (only if `model` was run); `null` for logo/credit edge shots the model skips |
| `film.shap_groups`, `film.shap` | group order and per film shot SHAP summed per group (`position`, `dialogue`, `scale`, `content`, `editing`, `clip`) |
| `judge` | the video model's answers per trailer piece (`av_judge` cache, re-parsed), or `null`: `craft` (`win` 10, `pieces`: `[t0, role, music mood, picture mood, contrast 0 to 2, [genres], recognized title]`), `feel` (`win` 30, `names` (8 emotions), `pieces`: `[t0, [8 scores 0 to 3]]`). A piece whose answer didn't parse keeps only `t0`. `spoil` (`win`, `points` as `[text, level]`, `pieces`: `[t0, [point numbers from 1], level]`) is only written with `viewer_export.SPOILER_JUDGE_ON`, which is off since 2026-12-05 |
| `film.detail_features`, `film.detail` | readable feature names, and for in-trailer shots plus the top `--detail` (default 60) by `full` score, `[value, SHAP]` per feature, keyed by shot index |

**`rq1.json`** (from `rq1_export`, read by the Findings page `viz/findings.html` and the About page's mini charts): `n_shots`, `n_films`, `positive_rate`
(edge shots excluded), then lift tables `story` (20 bins of story position, `level` = bin center),
`scale` (dominant scale class), `length` and `distinct` (within-film quintiles of `rel_shot_len`,
`rel_distinct`; `distinct` is still exported but the page no longer shows it), `dialogue` (has / no dialogue), `content` (per concept, shots in the film's top 10%
for it). Each row: `level`, `lift` (pick rate over the overall pick rate), `lo`, `hi` (95% interval,
films resampled, 300 draws by default), `n` (shots). `models`: `name`, `lift` from `model_eval.json`
`k0`, and `prec` (`prec_at_k`: share of the model's picks, as many as the trailer used, that were in the
trailer; out of fold, the model chart's headline); `models_cv` (`folds`, `clip_pcs` from `model_report.json`).
`--only-models` refreshes just these two keys. Only if `model_ebm.json` exists: `ebm`, the 6 EBM curves with the highest importance, each `name`
(readable label), `x` (bin edges), `y` (odds multiplier, exp of the score), cut to the feature's 1st to
99th percentile; `ebm_lift` (the EBM's lift). Only if `model_heldout.json` exists: `heldout`
(`test_films`, `full` lift, `position_gain`, `position_ci`, `position_p` from the paired test on the
locked test films (`position_locked_test`, the same films as the model chart), `models`: `name`, `lift`
and `prec` (`r_prec`: share of the model's picks, as many as the trailer used, that were in the
trailer) on the locked test; the page shows the full model's locked-test `prec` as a note under the chart, and
charts `heldout.models` only for an older file without `models[].prec`).
`depth` (`trailers` with 5+ matched shots, `median_deepest` and `median_p90` story position of a
trailer's deepest and 90th percentile shot, `reach_last_10`: share with a shot past 90%; last 1% of
the film left out). `decades`: one line-chart series per trailer measure, `key`, `label`, `unit` (`x` number,
`%` share), `pts` per decade from the 1960s with 10+ trailers (`dec`, `v` median, or mean of a 0/1
column, `lo`, `hi` 95% from resampling that decade's trailers, `n`). Series (`key`): cuts per minute
(`cuts`), fast-cut style (`fast`, base pacing cluster 1), last-quarter share (`ending`), first-quarter share
(`opening`, was `found`, the match rate, until 2026-12-06), and from `trailer_sound.csv` when present music share (`music`), dark
mood (`dark`), booms or whooshes (`boom`), clear orchestra (`orchestra`). `genres` (`--only-genres`
recomputes just this key in an existing file): `trailers` (1,080), `min_n` (50, `GENRE_MIN`), `measures` (per
trait: `key`, `label`, `all` = share of all trailers; intense, action on screen, dark music, booms or whooshes,
late-film shots, little dialogue, quiet-to-loud, fast cuts, from the style groups in `clusters.csv` and
`trailer_sound.csv`), `groups` (every genre with at least `min_n` trailers, 15, a film counted in each of its
genres, sorted by mean difference: `genre`, `n`, `vals` per measure: `key`, `v` share, `d` = `v` minus `all`,
`lo`, `hi` 95% interval of `d` from resampling the genre's trailers), `shape` (null without
`av_judge_craft.csv`): `trailers`, `pieces`, `left_out` (stale trailers, `CRAFT_STALE`), `bins` (10), `pts`
(per tenth of the trailer: `x` bin center, `n` pieces, `role` share of pieces per `conflict`, `montage`,
`setup`, `cards`; no page draws it now), `card` (the Findings genre card, added beside the older keys so a
page reading them still works; null without `mood` or `cuts_per_min`): `order` (genres, most scary or angry
music first), `moods` (`scary`, `angry`, `sad`, `tender`, `happy`, `funny`), `rows` (one per genre in
`CARD_GENRES`: `genre`, `n`, `q` (10th, 25th, 50th, 75th, 90th percentile of cuts per minute), `cuts` (every
trailer's cuts per minute, rounded to 0.1), `mood` (share of the genre's trailers whose strongest mood is
each)), `all` (`n`, `q`, `mood` for all trailers). `spoilers` (the video spoiler judge, per level, decade and genre)
is only written with `rq1_export.SPOILER_JUDGE_ON`, off since 2026-12-05; a rerun drops `spoilers` and the old
top-level `shape` and `decades_arc` keys. Only if
`star_experiment.json` exists: `stars` (`--only-stars` refreshes just this key in an existing file,
without loading the shot table): `films`, `shots` (the annotated subset, 565 films), `rows`, one each for
lead actor on screen (`lead_on`), a top-3 billed actor on screen (`top3_on`) and anyone on screen
(`person_on`): `level` (label), `rate_with`, `rate_without` (pick rate of shots with and without),
`ratio` (`rate_with` over `rate_without`, not a lift over the average shot), `share` (share of shots
with); `model`: `delta`, `lo`, `hi`, the paired change in precision at trailer length from adding the
star features to the full model, with its 95% interval. No intervals on the rows.

## Caches (G, under `$TRAILERCUT_DATA/cache/`)

`clip/<tag>/{film,trailer}/{id}.npy` (float16, [shots, 3, d], L2-normalized),
`trailer_frames/{id}/shot_XXXX_img_{0,1,2}.jpg` (320x180), `transnet/{id}_{video bytes}.npy` (`trailer_prep`:
TransNetV2's per-frame cut probability, float32; read by `resplit`), `trailer_audio/{id}.wav` (mono 22,050 Hz),
`trailer_asr/{id}.json` (`trailer_asr`: `language`, `language_p`, `segments` with `start`, `end`,
`text`, `words` [{`start`, `end`, `word`, `p`}]), `models/` (SSCD weights for `rerank`),
`replaced/{id}/` (a trailer's old files while `recover --ids` or `swap apply` replaces it, plus `_paths.json`; written once, removed after a restore, renamed to `replaced/{id}.done-N` once a replacement is accepted),
`yt_meta/{youtube_id}.json` (`trailer_audit`: `title`, `channel`, `duration`, `height`; failed
requests aren't cached),
`trailer_sound/{id}.json` (`trailer_sound`: `windows`, per 10 s window the probability of each kept
tag; `cut_on_hit`, `cut_on_hit_lift`; or `error` for an unreadable WAV),
`av_judge/{mode}/{id}.json` (`av_judge`: `model`, `chunk`, `prompt_version`, `pieces` with each
piece's start `t0` and `raw` answer, re-parsed by `--collect`),
`plot_judge/inputs.json` (`plot_judge --inputs`: per film the title, blurb, plot paragraphs with their
times and the full synopsis), `plot_judge/{paras,points}/{id}.json` (`model`, `prompt_version`, `raw`
answers),
`concept_text_<tag>.npy`, `blank_emb_<tag>.npy`, `alignment_null_<tag>.npy`,
`shot_colors/{id}.json` (`film`, `trailer`: lists of `#rrggbb` per shot, from `viewer_export`; reused
while the shot counts match), `curves/{id}.json` (`viewer_export`: `rms_db`, `cuts` as in
`trailer_curves.json`, plus `stamp`, the trailer shot table's modification time; recomputed when it
changes), `sheets/swaps_NN.jpg` (`swap sheet`, no longer run by `curate.sh`: per swapped film, old
and new YouTube title and the new trailer's 4 best-matching shots next to the film keyframes they
matched; film frames, so never committed).

Swap downloads go to `$TRAILERCUT_DATA/trailers/candidates/{id}__{youtube_id}.mp4` (G).
- `trailer_asr_{model}/{id}.json`: Whisper transcripts from a model other than small (e.g. `large-v3`
  on the cluster), same format as `cache/trailer_asr/`. Copyrighted text: never committed.
- `vlm_pair/{model}_{frames}f.jsonl`: one line per labeled trailer shot and CLIP candidate from
  `vlm_rerank`: `key`, `k` (candidate rank), `film_shot`, `logit` (log P(yes) - log P(no)).
- `trailer_frames_hr/{id}/`: the labeled trailers' keyframes at the video's own size, for `vlm_rerank`.
- `clip/dinov2/`: DINOv2 (ViT-L/14) embeddings, same layout as the CLIP ones; alignment only.

## Dataset release (`data/release/`, G, `release`)

Links and annotations only, to upload as a dataset. Not written to the repo.

| file | what |
|---|---|
| `trailers.csv` | one row per film with a working trailer (`status=ok`), only the link in use: `imdb_id`, `film` (MovieNet title), `year`, `url` (YouTube link), `title`, `channel`, `duration_s` (YouTube metadata, from `cache/yt_meta/` and the candidate logs, falling back to the status log), `trailer_shots`, `match_share` (non-blank shots matched), `film_span` (10th to 90th percentile of matched shots' story position), `checked` (build date). Which links replaced MovieNet's, and why, stays in `data/ids/` and is not released |
| `trailer_shots.parquet`, `alignment.parquet`, `dialogue_alignment.parquet` | the per-trailer CSVs stacked, with an `imdb_id` column |
| `av_sync.csv` | copy of `data/features/av_sync.csv` |
| `hand_labels.csv` | `imdb_id`, `trailer_shot`, `label`, `labeler` (`labeler_1`, ... by file order, names removed) |
| `README.md` | dataset card: files, how it was made, limitations, terms (annotations under CC BY-NC 4.0); numbers (films, trailer shots, labels, precision/recall, cutoff, glued-shot share) filled from the tables, `alignment_eval.json` and `alignment_diagnostics.json`; YAML header with one Hugging Face viewer `configs` entry per table |
