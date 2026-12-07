# FAQ

Plain answers to the questions a grader, a reader or the Q&A crowd will ask. "Lift" everywhere means how many times better than picking film shots at random.

## Results and how much they matter

### Is 15% bad?

**No. It's about 2.8 times random, and in the same ballpark as published work that uses full video.**

- On 217 films the model never saw, it picks as many film shots as the trailer used. 14.5% of those picks were really in the trailer; random picks got 5.1%. Lift 2.83x.
- (Sidenote: lift divides by the expected random rate, about 5.1%, which this random run landed on.)
- Because we pick exactly as many shots as the trailer used, our precision = recall = exact F1 (F1 is the usual mix of the two). So we can sit next to F1 papers.
- Published exact-match numbers, with full video, on a different dataset (CMTD): TGT reimplemented 0.12 to 0.16 F1, SSMP 0.16 to 0.24, BEAT 0.19 to 0.23 (best published). SSMP and BEAT are preprints.
- Papalampidi et al. (TPAMI 2024), share of 10 picked shots that are in the trailer: random 5.6, CCANet 15.1, theirs 16.4 to 17.8. Smeaton et al. 2006 used our exact metric (R-Precision: precision at the trailer's shot count).
- We only have 3 still frames per film shot, no film audio or motion. Say "same ballpark", never "state of the art".

Source: `data/features/model_heldout.json` (`locked_test`), `docs/related_work.md` sections 1 and 4.

### Why not compare to TGT's 46.8 F1 on MovieNet?

**Because nobody can say what that number counts.**

- TGT (CVPR 2024) reports P 49.7, R 44.3, F1 46.8 on its MovieNet benchmark, but never says how a predicted shot counts as a match (exact, within a few shots, a similarity cutoff: nothing).
- Code and data aren't public, according to the SSMP authors.
- When SSMP reimplemented TGT with exact matching, it got 0.12 to 0.16 F1, right around ours.

Source: `docs/related_work.md` section 1.

### What's a tolerance score, and did we try it?

**It gives credit for near misses. We tried it, and near misses aren't why our number is low.**

- Tolerance: a pick counts as right if it lands within N shots of a real trailer shot. Editors pick moments, so the shot next door is almost right.
- We tried ±1, ±3 and ±5 shots on 2026-10-28. Our picks score higher, but random picks get the same boost.
- Lift over random fell from 3.6x exact to 2.4x at ±1 and 1.9x at ±3 (an older model run, so the exact lift isn't today's 2.83x).
- Papers that use tolerance can't go next to exact numbers: SSMP jumps from 0.16 to 0.63 F1 at ±2 shots.

Source: `docs/experiments.md` (2026-10-28), `docs/related_work.md` section 1.

### Could more ML do better?

**Probably not much. The obvious upgrades are already tried and gave nothing.**

- Learning-to-rank (lambdarank: trains the model to order shots instead of label them), context features (how a shot compares to its neighbors) and within-film ranks: all within 0.003 precision of the plain model.
- Video summarization models do worse as trailer baselines (CLIP-It exact F1 0.05 to 0.08). Highlight models need a text query and the film's video, which we don't have.
- The one real option: a small transformer that reads each film's shots in order (CLIP vectors plus position), its score fed into LightGBM as one more feature. About 1 to 1.5 days, gain unknown: reimplemented TGT, which works this way, lands near our number.
- So it's future work, not a gap.

Source: `docs/experiments.md` (2026-10-28), `docs/related_work.md` sections 2 and 3.

### Are we using enough ML?

**For a vis course, yes. The predictor is simple on purpose, so its reasons are readable.**

- CLIP ViT-B/32 (turns a picture into a vector of what's in it): shot matching and picture features.
- TransNetV2 (finds cuts in the trailer), Whisper (speech to text), AST AudioSet tagger (tags trailer sounds), VADER (scores how positive or negative a line is).
- LightGBM (a tree model) for prediction. SHAP (splits a score into per-feature pushes) and an EBM (a glass-box model you can read one curve per feature) for explanations.
- UMAP (squashes many features into a 2D map) and k-means clustering for styles.
- Vision-language model trials (Qwen2.5-VL), and a picture+sound judge (Qwen2.5-Omni) for each trailer piece's job and mood (its spoiler answers failed validation, see results.md).
- The fair critique is "the predictor is a tree model on readable features". That was the point: the Trailer View has to show why.

Source: `docs/design.md`, `docs/experiments.md`.

### Does where in the film matter once you know everything else?

**A little. Clear across all 1,080 films, too noisy to call on the 217 held-out ones alone.**

- Across all 1,080 films (each scored by a model that didn't train on it): adding position on top of everything else raises lift by 0.08 (95% interval 0.04 to 0.12, p < 0.0001), better on 490 films, worse on 361.
- On the 217 held-out films: +0.08 (interval 0.00 to 0.16, p 0.048), borderline. Not settled though: it was +0.01 (p 0.90) before the 2026-12-04 swap of 16 trailers and +0.10 (p 0.025) before the 2026-12-02 swaps. On 217 films a handful of trailers flips it.
- Position alone is about 1.35x random, on both.

Source: `data/features/model_heldout.json` (`position_locked_test`, `position_all_films`).

### Do trailers avoid spoilers?

**Not as such. They avoid the late part of the film, and that's where the spoilers are.**

- 297 films have MovieNet's paragraph-by-paragraph plot summary; an LLM (Qwen3-32B) rated each paragraph 0 (setup) to 3 (the ending), and every film shot took its paragraph's level (367,551 shots, 4.2% used by the trailer).
- Raw: ending shots make the trailer 0.81x as often as the average shot (95% interval 0.72 to 0.92), major turns 0.88x, setup 1.38x. Looks like spoiler avoidance.
- Against shots at the same point in the film, every level is about 1x: ending 1.05x (0.94 to 1.15), major turn 0.96x, setup 1.07x. An ending shot is picked as often as an ordinary story shot just as late.
- 57% of trailers still show at least one shot from an ending paragraph (64% if the same number of shots were picked at random).
- Caveats: paragraphs are coarse (about 11 per film), the levels come from a model, and almost all ending shots are in the last quarter, so position and spoiler level overlap heavily. Still, anything much below 0.94x beyond position is ruled out.

- Why not ask a video model directly? We did (Qwen2.5-Omni, which plot points each 30 s piece shows). It claimed trailers show 55% of the plot and 42% show an ending point, but it failed the checks: pieces it says show the ending use no more late-film footage than other pieces (10.8% vs 10.6%), pieces with no film footage still "show" a point 66.5% of the time, and it disagrees with the paragraph measure (kappa -0.08). So it's not on the site; a redo with controls and a human-labeled set is planned.

Source: `data/features/spoiler_paras.json` (`trailercut.spoiler_paras`), `data/features/plot_paras.csv`. Video judge: `results.md` 2026-12-05.

## Method

### How does the matching work?

**CLIP compares pictures, and each trailer shot takes the film shot that looks most like it.**

- CLIP turns each trailer shot and each film shot (its 3 keyframes) into a vector of what's in the picture.
- Each trailer shot takes the most similar film shot. It counts as a match if similarity clears 0.515, a cutoff tuned on hand labels.
- Cleanup: black and blank frames are filtered (they match blank frames in any film), letterbox bars are cropped, and trailer shots that likely hide a missed cut are re-split.
- On 9 hand-labeled trailers (639 labels): precision 0.87 (matches that are right), recall 0.92 (real matches we found).

Source: `docs/design.md` (Trailer processing, Blank masking), `docs/results.md` (alignment vs hand labels).

### How good are the hand labels?

**Good, with one catch: labelers picked from the matcher's own top 5.**

- 554 labeled shots that come from the film. The matcher's top pick was right 94.2% of the time (95% interval 92.1 to 95.9).
- Second labeler: Estee labeled independently (9 trailers, 6 shared with Cedric). On the 374 shots both labeled, they agree 81% of the time (Cohen's kappa 0.81); when both named a film shot, it was the same shot 92% of the time. Against Estee's labels the matcher's top pick is right 92.3% (P 0.89, R 0.89), close to the 94.2% above.
- Catch: labels were chosen from CLIP B/32's top 5, which flatters B/32.
- Label-free check: we made edited copies of film shots and asked the matcher to find the original. B/32 got 0.73 exact and 0.82 within 3 shots. That misses the proposal's 0.9 target, and no other backbone (image model) clearly wins (best, DINOv2: 0.78 and 0.86).

Source: `docs/results.md` (2026-11-26, the label-free ruler).

### Do editors like long shots, or is it the matcher?

**Partly automatic, but most of what the model knows isn't length.**

- If a clip is grabbed from somewhere in the film, a long shot is more likely to contain it just because it covers more film time.
- The "shot length" bar on the model chart is a model that knows only length: 8.9% of picks right, 1.7x random.
- The full model's length-adjusted score barely drops: AP (average precision, a ranking score) 0.094 with length's head start removed vs 0.100 without.

Source: `data/features/model_heldout.json` (`locked_test`), `docs/limitations.md` (Shot length).

### Can we trust the Trailer View's reasons?

**The first reason, yes. The rest, not really.**

- We retrained on different films (3 models on different 80% subsets) and compared each shot's reasons.
- The top reason stays the same 76% of the time (chance 16%). The top 3 set stays the same only 55% (chance 5%).
- So read the first reason only.
- Wording is "Helped by / Hurt by" because it's the push on the model's score, not whether the trailer used the shot.

Source: `docs/results.md` (SHAP stability), `docs/viz_design.md`.

### Why does night look good in one chart and bad in another?

**Both charts are right, they answer different questions.**

- "What's in the shot, on its own" compares night shots (a film's top 10% for night) to the average shot: picked 20% more often.
- But night shots also tend to have screams, creatures, title cards and explosions (correlations 0.62, 0.62, 0.58, 0.47), which get picked a lot. So night gets credit for its neighbors.
- "Effect of each feature, the rest held fixed" asks: same everything, just darker? Then night alone is slightly bad.
- Scream is the reverse. Scream shots are short (3.7 s vs 4.9 s average) and short shots get picked less, so on its own scream looks modest (+21%). With length held fixed, the scream itself counts more: it's the glass-box model's top feature.

Source: `viz/data/rq1.json` (`content`), `data/features/film_shots.parquet`, `docs/results.md` (EBM curves).

## Trailer styles (RQ2)

### What are the styles?

**Each feature group splits trailers into groups. The clearest splits are what's on screen and how fast it's cut.**

- All features (61): "Intense" (607 trailers) vs "Light-hearted" (473).
- Raw, Intense is higher on all 20 picture tags, because the tags move together (mean correlation 0.38). Take out each trailer's overall tag level and Intense leans night, scream, explosion, creature, space and gun; Light-hearted leans laugh, interior, daytime outdoor and crowd (fight and kiss too).
- Intense also has fewer words per minute, less upbeat dialogue and fewer first-act shots.
- They barely differ in cutting speed: median 41 vs 38 cuts/min.
- Pacing: "Fast-cut" (median 46 cuts/min, 622 trailers) vs "Slow-cut" (29 cuts/min, 458 trailers).
- Dialogue: "Dialogue-heavy" (658) vs "Sparse" (422). Dialogue-heavy has someone talking 59% of the time and 105 words/min; Sparse 32% and 48. The map uses 8 features of how the trailer talks (line length, questions, when the talking happens, mood of the words, lines quoted from the film), all from the trailer's own transcript and its line matching.
- Sound: "Loud" vs "Dynamic". Story: "Climax-heavy" vs "Setup-heavy". Visuals: "Action-heavy" vs "Grounded".
- (Sidenote: there used to be separate Dialogue and Speech maps with 8 and 5 groups. Neither had real groups, so they became one 2-group map.)

Source: `data/features/clusters.csv` (`cluster_all`, `cluster_pacing`, `cluster_talk`); the tag leanings are in-session.

### Are the groups real?

**Stable, yes. Separate, no: more a gradient than islands.**

- Redo the clustering on resampled trailers and the groups come back nearly the same: ARI 0.90 for all features (an agreement score, 1 = identical groups, 0 = chance), 0.97 for pacing, 0.94 for dialogue.
- But the groups overlap a lot: silhouette 0.09 for all features (1 = clean separate blobs, 0 = touching), 0.18 to 0.29 for the single groups, pacing the clearest. A density check (HDBSCAN) finds no clumps in any of them.

Source: `data/features/rq2_summary_table.md`.

### Does genre predict style?

**Partly. Genre and decade shape the styles, but don't explain them away.**

- Genre here = every IMDb genre a film has. The old `primary_genre` is just the alphabetically first one (IMDb lists A to Z), so Thriller, Romance and Sci-Fi were almost never anyone's.
- Test: guess a trailer's style from its genre tags and decade with a logistic regression, cross-validated. AUC 0.5 = coin flip, 1 = perfect.
- All features: 0.73 from genre tags, 0.58 from decade, 0.75 from both. Pacing: 0.64 from genre, 0.75 from decade, 0.78 from both. Sound: about 0.55, nothing predicts it.
- Plain accuracy with both: 72% for all features (58% by always guessing the bigger group), 74% for pacing (57%).
- Intense: 26% of comedies, 83% of horror, 76% of thrillers (56% of all trailers).
- Fast-cut: 75% of action films; comedy and horror about average (58% vs 58% overall). Decade predicts pacing better than genre does: Fast-cut goes from 10% of 1970s trailers to 78% of 2010s.
- So genre matters, but 26% of comedies are still Intense. The styles aren't just genre.
- (Sidenote: the AUCs and accuracies above ran on older All labels, before the talk rerun and the 2026-12-06 refit. Few trailers changed group, so they shouldn't move much, but they weren't redone.)
- (Sidenote: the "genre NMI 0.064" in the cluster report undersells this. It uses the alphabetical primary genre, and NMI comes out tiny for a 2-group split anyway.)

Source: `docs/results.md` (2026-12-03 genre check), `data/features/clusters.csv`.

### Why not color each dot by its genre?

**A film has 2 to 3 genres, so a dot can't wear one genre color.**

- And 11 hues can't be told apart on a scatter anyway.
- There's no main genre to fall back on: IMDb lists up to 3 genres A to Z with no primary, and MovieNet only has the list.
- So Color: Genre lists all 11 genres in the legend with counts. Each genre has its own color; click one and its films light up in that color, the rest go grey, and its profile opens.
- The genre bars count a film in each of its genres. That's fine because each bar is a rate (of all thrillers, 75% are Intense), not a slice of a 100% pie.

### What happened to kept vs removed?

**Dropped from the page.**

- `cluster.py` also clusters after regressing out genre and decade (`cluster_res_*`). TrailerScope used to offer that as "Removed".
- It confused people, and its genre and decade charts were flat by construction.
- It also only took out the alphabetical primary genre plus decade, so it never tested "are the styles just genre?". The genre check above does.
- The map always shows the trailers' own features now.

## Sound

### Is the Sound tab audio, video, or both?

**Audio plus text. No picture.**

- Mood words and music shading come from AST, an audio-only AI that tags sounds in 10-second chunks.
- Loudness comes from the audio track. Line tone comes from the transcript text (VADER).
- A picture+sound judge (Qwen2.5-Omni, `av_judge.py`) is running on the HPC. It rates 30-second trailer pieces 0 to 3 on 8 emotions (fear, tension, excitement, sadness, joy, humor, romance, awe).
- It can't help the shot predictor: we have no film audio or video, and using the trailer's matched shots would leak the answer.
- AI ratings should be features or description, never labels. BEAT shows why: their AI critic raised its own score but cut real F1 from 0.233 to 0.215.

Source: `docs/results.md` (Sound and mood), `src/trailercut/av_judge.py`, `docs/related_work.md` section 5.

## Demo

### Which films should we demo?

**Ones where the picks land well, and we say out loud they're good examples.**

- The Dark Knight: 21 of the model's 88 picks were in the trailer (24%).
- Pacific Rim: 16 of 79 (20%). Prometheus: 13 of 59 (22%).
- Not Apollo 13: 1 of 24.
- Say it: across all films the model averages about 2.8x random; these three are 7x to 8x.

Source: `data/features/model_preds.parquet` (full model, top picks per film).
