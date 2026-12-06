# Known limitations

What the current data and methods can't tell us, so we don't overclaim in the report.

## Data

- **Replaced trailers.** 49 of the 293 MovieNet trailer links were dead and were replaced by YouTube
  search hits that align to the film. 45 of the 49 are from the 1990s on, so newer films lean more on
  replacements. A replacement may be a re-release, anniversary or international cut, not the original
  theatrical trailer (tracked in `source`). The 3 weakest replacements and the 15 lowest-match trailers
  were checked by eye and are all the right film (`trailer_review.csv`). Six working links were also
  replaced: Scarface's TV spot, four scene clips and Mulholland Drive's German dub. Then 77 trailers
  the audit flagged were swapped for official theatrical ones (6 flagged films kept theirs), and 12
  more in a retry and more after the 2026-12-02 review, so 150 of 293 core trailers are search picks
  now (`trailer_status.csv`). Of the 789 new films with a trailer, 477 are search picks. The audit and
  swap review verdicts for the core swaps came in on 2026-12-02. **The eye check of the new films'
  trailers is still pending**: they have been checked by alignment only. On 2026-12-04, 16 more were
  swapped for studio uploads (13 foreign-market copies with burned-in subtitles or local branding, 2
  videos holding several trailers, 1 Japanese trailer with burned-in English subtitles), checked on
  contact sheets and matched shot pairs, not watched. Two known-bad copies stay: Love Contractually
  (logo and subtitles on every frame, no clean copy found) and No Strings Attached (Hungarian
  subtitles; it is a hand-labeled trailer, and a swap would drop its 104 labels).
- **18 of the 1,100 films have no trailer, and 2 more were dropped.** MovieNet has a trailer link for
  993 of the 1,100 films; we ended with a trailer for 1,082 (455 on MovieNet's link, 627 found by
  search). The 18 without one are all new films (none of the core): 13 had candidates that all failed
  the match check and 5 have none left. They lean toward films whose trailer is hard to find on
  YouTube, so the films we use are not a random sample of MovieNet.
- **1,080 or 1,082 films.** 1,082 films have a trailer; 2 were dropped on purpose on 2026-12-02
  (`dropped.csv`: no theatrical trailer), so current numbers are on 1,080. Entries dated before that
  say 1,082.
- **YouTube rate limits and region locks.** Bulk downloads trip YouTube's bot check, so swaps run one
  video at a time with pauses and can take several sessions. Some candidates are unavailable in one
  region and fine in another, so which trailer a film ends up with can depend on where the download
  ran (`unavailable` in the candidate lists records the reason).
- **One trailer per film.** Films often have a teaser, several trailers and TV spots. We see one,
  usually whichever MovieNet's authors found, so "what the trailer used" means "what this trailer used".
- **Missed cuts in trailer shots.** TransNetV2 misses some cuts (fast flashes, dissolves). After
  `resplit` and the CLIP pass, 1.1% of 84,288 trailer shots still have keyframes less alike than 99%
  of MovieNet film shots (6.7% on the core before any split, 3.4% after `resplit`; `alignment_diagnostics.json`), so they likely span two shots; such a shot gets one match for two pieces of footage. `resplit`
  splits each such shot at most once, so a shot hiding two missed cuts stays partly merged, and
  hand-labeled trailers are not re-split. The second pass with CLIP (`resplit_clip`) was applied in
  full; the below-floor share drops partly by construction (CLIP both
  flags and cuts). By eye, 77% of 48 sampled cuts are real at every `sim` cutoff, so about 1 in 5
  applied cuts splits a real shot.
- **MovieNet keyframes are 3 per shot.** Trailer footage from the middle of a long shot may not
  look like any of the 3 keyframes and goes unmatched. This also limits strict visual matching: SSCD
  copy detection did worse than CLIP (top pick right 71% vs 93%).
- **Foreign and dubbed trailers.** Some trailers are German, Spanish, French or other versions
  (`trailer_review.csv`). Dubbed audio can't match the film's subtitles, so their `lines_found` and
  `sync_rate` read as zero or missing, not as "no film dialogue".
- **Subtitles are caught by title only.** Burned-in subtitles over English audio pass the `dub` check,
  so the `subtitled` flag reads the YouTube title. An upload with subtitles and a clean English title
  goes unflagged.
- **Dub detection needs the audio.** Titles often don't say a trailer is dubbed, so the audit's `dub`
  flag comes from Whisper's language guess. A new trailer can only be checked for a dub after it is
  downloaded and transcribed, and the guess compares against the language of the film's first
  production country, which is wrong for some co-productions.
- **Core set bias.** Films with synopsis alignment are mostly popular English-language films. Results
  don't say much about other cinemas.

## Labels

- **`in_trailer` comes from our aligner, not ground truth.** Missed matches become false negatives
  in the model's training data; wrong matches become false positives. Hand labels measure this on few
  trailers: 10 were labeled, and since Miami Vice's trailer was swapped its labels no longer count, so
  9 trailers (639 labels) are left; precision 0.87, recall 0.92 at the 0.515 cutoff.
- **Hand labels: two labelers, both from the aligner's candidates.** A second person (Estee) labeled
  9 trailers independently, 6 shared with the first set (`labels/gold_anonymous.json`). On the 374 shared
  shots they agree 81% (Cohen's kappa 0.81); when both named a film shot it was the same one 92% of
  the time; most disagreements are how specific to be ("same scene" or "not in film" vs an exact
  shot). The aligner scores about the same against those labels (top-1 92.3%, P 0.89, R 0.89). Both
  picked from candidates sorted by score, and 94% of picks were candidate #1, so labels may still
  lean toward the aligner's own choice; two people agreeing makes that less likely, not impossible.
  Pooling both sets the best cutoff is 0.46, not 0.515, but F1 is flat (0.906 vs 0.905); we keep 0.515.
- **The 0.515 cutoff lets through shots that aren't in the film.** 79% of impostor scores (best match
  in a *different* film) clear it, so the null no longer bounds false matches. In the labels, 96% of 27
  "same scene" and 43% of 54 "not in film" trailer shots score above it (`alignment_diagnostics.json`). Trailer
  stats that count matches (match share, story sampling) include some of these.
- **Look-alike shots, not neighbors.** Of the 36 labeled shots matched to the wrong film shot at 0.535,
  only 5 land within ±3 shots of the true one (in-session count); the true shot is usually rank 2
  somewhere else in the film. Unlike a neighbor, that can put the shot at the wrong story position,
  and the ±k tolerance eval can't catch it. Lift over random still falls as the tolerance widens (full
  3.15x exact, 1.70x at ±3), so model misses are different moments too.
- **Shot length.** Longer film shots give a trailer more footage to sample, so they are more likely to
  be labeled in-trailer regardless of content. Controlled with a length-only baseline and
  length-adjusted AP, not removed.
- **Studio logos and credits.** Logo and credit shots match the trailer's own logos and cards. The
  RQ1 model and page drop the first and last 1% of each film for this; logos or cards elsewhere in a
  film (and any real picks inside that 1%) are not handled. Trailer title cards and logos that match
  weakly (0.515 to 0.744) are wrong about 1 time in 3 in the hand labels (9 of 28 vs 37 of 200 for other
  shots in that range), mostly landing on the film's credits or signs, so the "text card" and "logo"
  concept lifts (1.42x, 1.33x) run a bit high. Dropping those matches threw out more right ones than
  wrong ones (results.md 2026-11-11).

## Features

- **Zero-shot concepts are CLIP's idea of a concept.** "gun" fires on dark metal objects; there is no
  validation set for the 20 concepts. Treat them as soft descriptors.
- **Subtitle dialogue is a proxy.** The `dialogue` group reads the film's subtitles under matched
  shots, not what the trailer plays. The `speech` group uses the trailer's own audio instead, and so
  does the Dialogue density map (`talk`: `speech_share`, `words_per_min`).
- **274 films have no MovieNet subtitles.** Their `dialogue` features and sync rates are missing, not
  zero; the models treat them as missing. 808 films have a subtitle file and 787 of them give usable
  dialogue features; the RQ1 dialogue row uses those 787 (the landing page's count). In
  `trailers.parquet` the other 293 trailers have empty dialogue features, `dlg_words_per_shot`
  included (it was 0 until 2026-12-03, which pushed them toward Quiet); clustering fills the median,
  so in "all" these trailers look average on dialogue, not silent.
- **Whisper errors.** It can merge up to ~30 s of speech into one segment and adds stray words. A
  merged segment is matched as one line; only 29% of speech segments are found in the subtitles.
- **Sync uses a 30 s window.** A line counts as playing over its own scene if its film time is within
  30 s of the picture's film shot, so nearby scenes count as in sync and long scenes can count as out
  of sync. The dialogue anchor is within 30 s of the hand-labeled shot only 59% of the time, so
  per-trailer sync rates are noisy.
- **`visual_change` is not motion.** Cosine between first and last keyframe; a static shot with a
  lighting change scores high.

## Analysis

- **The RQ1 signal is weak.** The full model's AP is 0.099 against 0.046 for random, and at trailer
  length about 15 in 100 top-ranked shots are in the trailer (lift 2.77x over random). It ranks better
  than chance, not well enough to say which shots an editor will pick. Readable features carry most of
  what the model finds (lift 2.58x). Allowing ±k shots of slack doesn't rescue it (lift 1.56x at ±3), and extra features or a ranker don't move it (`model_tune.json`).
- **Why about 15%: is it a data problem?** Mostly not. Label noise caps us near 85%, not 15% (matching
  is 87 to 89% right on hand labels, labelers agree at kappa 0.81). Published models with full video and up
  to about 20x more films reach only 16% to 24% exact. Our guess (not measured) is the task itself: a scene
  has several near-interchangeable shots, and the model's gap over random grows from 9.6 points exact to
  14.2 at ±2, so it finds the right stretch more than the exact shot. Inputs editors use that we lack: film
  audio (not in MovieNet), spoiler awareness, marketing choices, motion. Stars were tested and did not
  help (+0.0007, -0.0019 to +0.0032, on the 565 films with cast boxes, `star_experiment.json`). That test
  is coarse, so it rules out an easy gain, not every way stars could matter. Details in `results.md`
  2026-12-04.
- **The third reason is shaky.** Retrained on different films, the model keeps a shot's top reason
  76% of the time but its top-3 set only 55% (`shap_stability.json`); read the first reason, not the order of the rest.
- **Uneven across films.** Lift is 2.2x on the quarter of films with the fewest shots and 3.7x on the
  most, but about half of that is arithmetic (lower positive rates in long films); on per-film AUC
  the gap is 0.68 vs 0.64 (`results.md` 2026-11-11). Comedy stays below at equal film length (AUC 0.011 lower), and so do films
  from before 1990 (0.036 lower); romance and action don't differ clearly once length is controlled (`error_slices.json`, results.md 2026-11-06).
- **Slice tests mix length and quality.** `error_slices` lift is a ratio of means, and its permutation
  test rejects when a slice's films differ in length; read it with the length-adjusted numbers.
- **Clusters are weakly separated** (silhouette 0.10 to 0.48; all features 0.10). We report them as reproducible splits,
  not as distinct trailer types.
- **Clusters predate the 2026-12-04 swaps.** The 16 trailers swapped that day were not reclustered, so
  their style labels, map positions and the trailer numbers stored in `clusters.csv` (which feed the
  decade and genre charts) still describe the old trailers; only their YouTube id was updated.
- **Correlated features share credit.** CLIP and the content concepts (both from the same embedding), and story position and act, overlap, so SHAP and EBM split their effect between them; read a group's attribution together with its partner, and as association, not cause.
- **Genre and decade shape the styles.** Pacing follows decade, and decade correlates with almost
  everything; genre tags and decade together guess the all-features style at AUC 0.75 (results.md
  2026-12-03, on the earlier labels). The styles don't reduce to them (27% of comedies are Intense), but a style is partly a
  genre and era signal. The residualized clustering in `cluster.py` only takes out the alphabetically
  first genre and decade, so it is not a full genre control.
- **Genre gaps are partly era gaps.** The Findings page's genre charts compare raw genre values, and
  genres differ in decade mix (Action and Sci-Fi skew newer). Booms or whooshes loses about half its
  genre effect once decade is taken out; dark music and words per minute barely move.
- **Spoilers.** Final-act share is a proxy for spoilers, not a measure: a final-act shot can be harmless
  and an early shot can reveal a twist. The plot-paragraph levels (`spoiler_paras`, 297 films) are the measure we use. A
  video model asked which plot points each trailer piece shows (`av_judge --mode spoiler`) failed its
  checks against the matched footage (it claims endings with no late footage, and points for title
  cards), so it is not used (`results.md` 2026-12-05). Neither says whether a reveal hurts the viewer;
  the literature can't settle that either (`related_work.md` section 6).
