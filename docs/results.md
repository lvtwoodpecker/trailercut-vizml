# Results log

Numbers as of each run, newest first. Source files in brackets. Old entries stay, so we can see how
numbers moved as the data and methods changed.

## 2026-12-07: the spoiler redo passes its controls (video judge, full run)

**Run** (`spoiler_video`, Qwen3.6-35B-A3B-FP8 in vLLM on the GPU cluster, arm `qwen36-nokeyframes`,
`data/features/spoiler_video-nokeyframes.csv`): every 30 s piece of all 813 trailers with plot points, the
piece's video plus its Whisper transcript, rates each of the film's plot points 0 to 3 (absent, glimpse,
shown, stated) with a line of evidence. No film stills: the MovieNet keyframes were purged from the
cluster's scratch, so the run leaves that input out on purpose (`--without keyframes`) instead of
dropping it trailer by trailer. 4,462 pieces, 71,308 rows; 96 point answers missing (0.1%). Two GPUs,
about 75 minutes each.

**Controls** (share of answers claiming anything, exposure >= 1; in brackets exposure >= 2):

| | answers | claim anything | clear (>= 2) |
|---|---|---|---|
| real plot points | 48,456 | 19.8% | 11.4% |
| decoys (4 points from another film of the same genre) | 17,824 | 0.34% | 0.21% |
| mismatch (81 trailers given another film's points) | 5,028 | 0.62% | 0.28% |

All far under the 5% bars, and the real points get a claim about 58 times as often as a decoy: unlike the
2026-12-05 judge, this one isn't answering from memory of famous plots. Evidence that contradicts its own
score (phrases like "not shown", "no mention"): 0.5% at exposure 2, 1.1% at 3, 26% at 1, where "not
explicitly shown, but hinted" is what a 1 means.

**How much story trailers show, as the judge rates it** (the gold check below says this overstates it), per (trailer, plot point), the highest exposure over the pieces, by the
plot judge's level:

| level | clearly shown or stated (>= 2) |
|---|---|
| 0, premise | 60.4% |
| 1, development | 38.3% |
| 2, major turn | 26.1% |
| 3, ending | 16.3% |

Per trailer (810 with an ending point): 25.1% clearly show at least one ending point, 4.8% state or show
one outright (exposure 3). Trailers show less the deeper into the story a point is (the gold labels agree on the
ordering, more steeply: clearly shown 41%, 44%, 9% and 0% of their pairs at levels 0 to 3, so none of the
labeled ending points is clearly shown).

**Gold check** (`spoiler_eval --score`, `data/features/spoiler_scores.json`): 180 (trailer, point) pairs over
the 90 pilot trailers (45 per plot-judge level), labeled with the labeling page's rubric by Claude (Opus)
agents, blind to the video judge, from the blurb, the trailer's Whisper transcript and one still per shot.
A second model, not a human: it can miss motion and on-screen action that the video judge saw. Per pair,
the judge's highest exposure over the pieces against the label:

| | value (95% interval, resampling trailers) |
|---|---|
| per-pair controls (any exposure >= 1): decoy, mismatch, no-footage pieces | 1.6%, 3.0%, 6.5% (bars 5%, 5%, 10%) |
| exposure, exact agreement | 43% (35 to 51%) |
| exposure, quadratic-weighted kappa | 0.44 (0.28 to 0.57) |
| "anything from this point" (>= 1): precision, recall | 85% (76 to 94%), 49% (39 to 59%) |
| spoiler (severity >= 2 and exposure >= 2): precision, recall | 5% (0 to 17%), 20% (0 to 100%) |
| plot judge's level vs the labels' severity, weighted kappa | 0.85 |

Read: the judge is right that a trailer has *something* from a plot point (85%), but it calls far more
outcomes "shown" than the labels do. Of its spoiler calls only 1 in 20 is a spoiler in the labels. Its
evidence on those reads like the film's known plot filled in from nearby footage: "the Witch melting in a
bucket" (Wizard of Oz), "Neo lying on the ground, then getting up" (The Matrix), "a massive explosion
kills the shark" (Jaws); the labels see the scene's setting but not the outcome. The decoy and mismatch
controls can't catch this: the footage really is from that film. So the plot points and their levels are
sound (0.85), "is this scene in the trailer" is usable, and the per-level shares above overstate how much
trailers reveal: the "25% show an ending" number is not reliable. A human pass on the 21 spoiler-level
disagreements, with the video, would settle which side the stills or the judge got wrong. Inception's row
is from its old teaser and needs a rerun. Not on the site.

## 2026-12-06: TrailerScope refit, the Findings genre card, every subtitle file read

**Subtitles** [`av_sync.json`, `trailers.parquet`, `rq1.json` `dialogue_films`]: 18 UTF-16 and 3 MicroDVD
subtitle files among the 1,080 films used to read as empty. Now read: trailers with a line found in the
film 700 to 717, paired lines 8,768 to 9,005 (pooled sync rate 0.496 to 0.497), trailers with 3+ paired
lines 618 to 635; films with usable dialogue features 787 to 807; trailers with empty `dlg_words_per_shot`
293 to 273.

**TrailerScope refit, every map** [`cluster_report.json`, `clusters.csv`]: All on 61 features (was 56),
Dialogue (`talk`) on 8 transcript features (was 2). The silhouette picks k = 2 in every map. HDBSCAN finds
no clumps in any map (Dialogue had 2 before).

| map | features | silhouette | stability ARI | groups (0 / 1) |
|---|---|---|---|---|
| All | 61 | 0.093 | 0.90 | Light-hearted 473 / Intense 607 |
| Pacing | 10 | 0.293 | 0.97 | Slow-cut 458 / Fast-cut 622 |
| Sound | 9 | 0.253 | 0.92 | Dynamic 435 / Loud 645 |
| Story | 8 | 0.234 | 0.97 | Setup-heavy 529 / Climax-heavy 551 |
| Visuals | 21 | 0.222 | 0.96 | Grounded 468 / Action-heavy 612 |
| Dialogue | 8 | 0.177 | 0.94 | Sparse 422 / Dialogue-heavy 658 |

Dialogue on 2 features was 0.484 and 0.98. Against the previous `clusters.csv`, 18 trailers changed All
style and 82 changed Dialogue group. Dialogue-heavy talks 59% of the time at 105 words a minute, Sparse 32%
at 48. Primary-genre NMI beats the shuffled null in every map but Sound (0.006 vs 0.007); largest All
(0.064). Pacing follows decade (NMI 0.115).

**Genre card** [`rq1.json` `genres.card`]: 8 genres, a film counted in each of its genres. Median cuts per
minute: all trailers 39.6; Action 44.9 the fastest, Family 35.8 the slowest (Romance 37.7). Strongest music
mood scary or angry: all trailers 45%; Horror 85%, Sci-Fi 80%, Action 77%, Adventure 66%, Family 37%, Drama
36%, Comedy 17%, Romance 14%. Comedy is 42% funny and 33% happy.

**Decades** [`rq1.json` `decades`, `opening`]: median share of matched shots from the film's first quarter,
25% in the 1960s (22 trailers) and 31% in the 1970s to 35% in the 2010s; last-quarter share falls from 26% to
15% over the same decades.

## 2026-12-05: the video spoiler judge fails its validity checks, stays off the site

**Run** (`av_judge --mode spoiler`, Qwen2.5-Omni-7B, `data/features/av_judge_spoiler.csv`): each 30 s trailer
piece next to the film's plot points (`plot_points.csv`, 814 films with points), the model says which points the
piece shows. 813 trailers, 4,060 pieces. The parser now also reads tuple-style lists (`"shows": (5, 6, 7)`):
unparsed pieces went from 3,046 to 258, so 3,802 parsed.

**What it claims** (95% intervals from resampling trailers):
- trailers show 55% of their film's plot points (52 to 57%): setup 83%, how it develops 55%, a major turn 47%,
  the ending 38%
- 42% (39 to 45%) show at least one ending point
- chance a point is shown, by fifth of the story: 0.85, 0.58, 0.50, 0.46, 0.38
- 2010s trailers: 49% show an ending vs 37 to 47% in earlier decades; year vs share shown Spearman 0.09, year vs
  showing an ending p = 0.17

**Validity checks.** Matched footage (trailer shots aligned to the film) tells us where in the film a piece's
picture really comes from, so the claims can be checked against it.
- (a) Story order: within a trailer, claimed point position vs matched footage position, Spearman 0.21 (717
  trailers, 2,540 pieces); shuffling within trailers gives a 95% band of -0.045 to 0.048. So some real signal.
- (b) Endings: pieces that claim an ending point have 10.8% of their matched footage from the film's last 15%,
  other pieces 10.6% (Mann-Whitney p = 0.17). The piece's own level doesn't track late footage either.
- (c) No footage: pieces with shots but no film match still claim a point 66.5% of the time (74.2% with
  matches). Title cards and logos "show" plot points.
- (d) Against the shot-based measure: on the 297 films with shot-aligned paragraphs, "shows an ending point" vs
  "uses a shot from an ending paragraph" agree 0.45 of the time, kappa -0.08 (no better than chance).
- Examples of ungrounded ending claims: The Addams Family at 0 s (footage 16% into the film) "shows" that
  Gordon is the real Fester; The French Connection at 30 s (footage 13% in) "shows" Charnier's escape.

**Read:** the model gets the rough story order but can't tell whether a piece shows the ending; it answers
from the plot list (or its memory of the film), not the footage.

**Decision:** not on the site (`SPOILER_JUDGE_ON = False` in `rq1_export` and `viewer_export`: no `spoilers` in
`rq1.json`, no `judge.spoil` in the trailer files). The shot-based paragraph measure (2026-12-03: ending shots
0.81x raw, 1.05x adjusted for position) stays the site's spoiler answer. A redo that measures how much story a
trailer reveals, with controls and a human gold set, is planned (`design.md`, Model judges; `TODO.md`).

**Craft rerun:** the 16 trailers swapped on 2026-12-04 were rerun in `craft` (and `av`), so `CRAFT_STALE` is
empty: 14,828 pieces over 1,080 trailers.

## 2026-12-05: trailer traits across 15 genres, and the shape of a trailer

**Genre traits** [`rq1.json` `genres`]: every genre with 50+ trailers (15: Drama 679 down to Family 52; the
next, Music, has 25), a film counted in each of its genres. 8 traits, each a share of trailers (style groups and
sound tags), shown as points above or below all trailers with 95% intervals from resampling that genre's
trailers. Sorted by the mean difference over the 8: Horror +19 points, Action +14, Sci-Fi +13, Thriller +11 at
the top; Romance -13 and Comedy -17 at the bottom.

**The shape of a trailer** [`rq1.json` `genres.shape`, from `av_judge_craft.csv`]: each 10 s piece's job, by
tenth of the trailer. Setup is 57 to 93% of every tenth. Conflict rises from 2% in the first tenth to 15% at 60
to 70% and drops to 2% in the last; title cards are 11% of the first tenth and 40% of the last. Genres share this
shape except for how much conflict fills the middle (20 to 80% in): all trailers 12.4% (11.6 to 13.3), Action
17.7% (15.9 to 19.3), Crime 17.0%, Thriller 15.8% down to Romance 9.1%, History 8.0% and Family 7.7% (4.4 to
11.3). Caveat: the craft answers barely vary (2026-12-03), so these are small shifts in a mostly-setup signal.

## 2026-12-04: 16 more trailers swapped for clean studio uploads

**Data** [`trailer_status.csv`, `trailer_recovery.csv`, `summary.json`]: 13 foreign-market uploads
(burned-in subtitles or local branding), 2 videos holding several trailers (The Royal Tenenbaums, The
Brothers Bloom) and Battles Without Honor and Humanity's subtitled copy were replaced; every pick was
checked on a contact sheet and its matched shot pairs, and all 16 passed `swap apply`'s check. Love
Contractually kept its copy (no clean one found); No Strings Attached kept its subtitled trailer
because it is hand-labeled. Same 1,080 films and 1,568,613 film shots, 4.59% positive (was 4.60%).
92,612 trailer shots (was 92,766), 90% matched, per-trailer median match 0.906. Cutoff pinned at 0.515.
RQ2 clusters were not refit (see `limitations.md`).

**Model** [`model_eval.json`, `model_heldout.json`, `model_ebm.json`]: out of fold, full 14.96% (lift
2.77x), readable 13.95% (2.58x). Locked test, same 217 films: full 14.55% (2.83x, was 14.69%, 2.85x),
random 5.14% (was 5.17%), readable 13.73% (2.67x). EBM lift 2.38, `ap_film` 0.107.

**Story position** (paired by film): all films +0.08x (CI 0.04 to 0.12, p 6e-5, was +0.09). Locked
test +0.08x (CI 0.00 to 0.16, t-test p 0.048, Wilcoxon p 0.032), was +0.006 (p 0.90). Swapping 16
trailers (4 in the test set) moved it from nothing to borderline, so the locked-test number is still
too noisy to cite either way; the all-films test is the one to quote.

## 2026-12-04: stars don't help the model

Does "a star is on screen" help predict which shots make the trailer? No. (`star_experiment.json`;
`star_features.py`, `star_experiment.py`.) Run on the 565 films with named MovieNet cast annotations
(896,133 shots, 4.3% in a trailer), 5 folds grouped by film, same LightGBM settings as `model.py`. Five
features: `lead_on` (top-billed actor on screen), `top3_on`, `n_named`, `star_area`, `star_share`.

| model | precision at trailer length | lift |
|---|---|---|
| full | 0.1353 | 3.12x |
| full + star | 0.1360 | 3.13x |
| full + person (any body box, no identity) | 0.1357 | 3.13x |
| readable | 0.1243 | 2.86x |
| readable + star | 0.1232 | 2.84x |

- Paired by film (bootstrap 95% interval over the 565 films): full + star vs full +0.0007 (-0.0019 to
  +0.0032; 227 films better, 207 worse); readable + star vs readable -0.0012 (-0.0037 to +0.0014);
  full + person vs full +0.0004 (-0.0023 to +0.0033). All three intervals cover zero, and the plain
  "a person is on screen" control does as much as the star features.
- On their own: the lead is on screen in 28.5% of shots, and those are picked 4.65% of the time vs 4.22%
  without (1.10x). A top-3 actor: 4.38% vs 4.30%. Any person box (83.3% of shots): 4.06% vs 5.73% without,
  so shots with no people are picked more.
- The star features get 2.4% of the full + star model's split gain (5.1% in readable + star). Coverage:
  65.3% of shots have a named person; the lead is detected at least once in 550 of the 565 films.
- Caveats: body boxes only (face boxes are null in our copy), 3 keyframes per shot, an unannotated shot and an empty one both read 0,
  billing order is a proxy for stardom, and 565 of 1,080 films. Precision here (0.135) is below the
  all-film 0.150 because the positive rate is lower (4.3%); the lift is higher (3.12x).
- Decision: not added to `model.py`. Kept as a negative result.

## 2026-12-04: why about 15%: is it a data problem?

Exact match is 15.0% out of fold (`model_eval.json`), 14.5% on the locked test (`model_heldout.json`, after the 2026-12-04 swap). Why not higher:
- **Labels aren't the ceiling.** Matching is about 87 to 89% right against hand labels (precision 0.87,
  recall 0.92; second labeler P 0.89 R 0.89), and two labelers agree 81% (kappa 0.81). That caps us near
  85%, not 15%.
- **More data and bigger models hit the same wall.** Published models use full video features and up to
  about 20x more films, yet exact match lands at 16% to 24% (SSMP, BEAT). TGT, trained on 23,304 pairs,
  gets 7% to 16% when others re-run it with exact matching (MMSC, SSMP).
- **The real limit is likely the task itself** (hypothesis, not measured). A scene has several
  near-interchangeable shots, and which one the editor took is close to a coin flip. Consistent with: under
  the any-trailer-shot rule the model's gap over random grows from 9.6 points (exact) to 14.2 (±2), so the
  model finds the right stretch more than the exact shot. A human-ceiling test would check it (TODO).
- **Missing inputs editors use.** Film audio (not in MovieNet; quotability could be scored from subtitle
  text), spoiler awareness (feasible: `plot_paras`, and the HPC spoiler judge run is in progress), studio
  marketing choices (not observable), motion (we have keyframes only). Stars were on this list; tested
  the same day, no gain (entry above). Scene boundaries exist for 318 films and could support a
  scene-level metric.

## 2026-12-04: tolerance rules and windows, against random

In-session, from the Trailer View page data (out-of-fold scores, all 1,082 films), not saved as a script yet.
Precision at trailer length, model vs random. Full table and the papers' rules in `related_work.md` section 4.
- exact: 15.3% vs 5.7%
- any trailer shot within w (the papers' rule): ±1 26.8% vs 14.2%, ±2 35.2% vs 21.0%; the earlier ±3 42% vs
  27% and ±5 51% vs 36% use this rule too
- one-to-one (each trailer shot credits one pick): ±1 22.5% vs 13.5%, ±2 27.3% vs 19.1%, ±3 30.9% vs 23.6%,
  ±5 36.2% vs 30.8%
- scaled to film length, one-to-one: ±0.25/0.5/1% of the film's shots 32.5/40.5/49.8% vs 26.1/36.8/49.1%
- time windows, one-to-one: ±10/30/60 s 24.8/37.0/46.8% vs 19.8/35.8/47.4%
- picks forced at least 11 shots apart: exact 15.3% to 11.8%; the model's picks cluster no more than the
  trailer's (27% vs 26% within 2 shots of the next)

Read: wide or length-scaled windows lift random as much as the model. Exact stays the headline; ±1 and ±2
under the any-trailer-shot rule are the literature anchor, always with random.

## 2026-12-04: trailer measures across genres

**By genre** [`rq1.json` `genres`, from `clusters.csv`, `trailer_sound.csv` and the film shot table]. The 11
genres with the most films (Drama 679 trailers down to Horror 110); a film counts in each of its genres. Medians
per trailer, shares of trailers, or for kiss and laugh the pick rate of the film's top 10% shots for the concept
over that genre's average shot. No intervals.

| measure | all trailers | highest | lowest |
|---|---|---|---|
| cuts per minute | 39.6 | Action 44.8 | Romance 37.6 |
| shots from the film's last quarter | 17.1% | Horror 19.8% | Comedy 13.9% |
| kiss shots picked | 1x | Romance 1.21x | Adventure 0.89x |
| laughing shots picked | 1x | Comedy 0.97x | Sci-Fi 0.76x |
| time with music | 64.7% | Romance 73.3% | Horror 57.1% |
| dark music (scary or angry) | 45.4% | Horror 84.5% | Romance 14.9% |
| has booms or whooshes | 15.7% | Action 38.1% | Romance 3.2% |
| words per minute | 82.2 | Comedy 105.6 | Horror 57.0 |

Laughing shots are picked less than the average shot in every genre, comedy included. Genres differ in decade
mix (Action and Sci-Fi skew newer): booms or whooshes keeps about half its genre effect once decade is taken
out, dark music and words per minute barely change (in-session check, not saved).

## 2026-12-03: trailers avoid late film, not spoilers (`spoiler_paras`)

297 films with plot paragraphs judged 0 (setup) to 3 (the ending); each film shot takes its paragraph's level
(367,551 shots inside a paragraph, first and last 1% left out; 4.2% used by the trailer).

| level | share of shots | picked vs average shot | vs shots at the same point in the film |
|---|---|---|---|
| 0 setup | 5% | 1.38x [1.22, 1.56] | 1.07x [0.95, 1.18] |
| 1 development | 65% | 1.03x [1.01, 1.06] | 1.00x [0.98, 1.02] |
| 2 major turn | 19% | 0.88x [0.82, 0.96] | 0.96x [0.90, 1.04] |
| 3 ending | 10% | 0.81x [0.72, 0.92] | 1.05x [0.94, 1.15] |

Position-matched = picks over the picks expected from the pick rate of all shots in the same twentieth of
the film; intervals from 300 resamples of films. The raw spoiler avoidance is all position: trailers draw from
early in the film and endings sit late. 57% of trailers show at least one ending shot (64% if picks were
random); ending paragraphs hold 10.5% of film shots and supply 8.5% of trailer shots. Caveats: paragraphs are
coarse (about 11 per film), levels come from Qwen3-32B, and position and level overlap heavily (almost all
ending shots are in the last quarter). The direct test (which plot points a trailer piece shows,
`av_judge --mode spoiler`) waits on the `points` job.

## 2026-12-03: plot paragraphs judged, craft answers collected

**Plot paragraphs** (`plot_judge --job paras`, Qwen3-32B, `data/features/plot_paras.csv`): all 297 films with
MovieNet's shot-aligned summary, 4,201 paragraphs, 0 unparsed. Levels: 437 setup (0), 2,797 development (1),
602 major turn (2), 365 ending (3). Not yet compared with what trailers show.

**Craft** (`av_judge --mode craft`, 10 s pieces, `data/features/av_judge_craft.csv`): 1,072 of 1,080 trailers,
14,901 pieces, 172 unparsed (1.2%). The answers barely vary: role "setup" 81% (conflict 9%, climax 8 pieces),
music "tense" 71%, picture "tense" 38% or "dark" 28%. Some genre signal (music "tense" in 88% of horror pieces
vs 65% of comedy; "happy" 11% in comedy, 0% in action), but too weak to use on the pages. The model named the
film in 236 pieces. 8 trailers were missing at first (and 4 from the av run): their last piece was a sliver of
about 0.1 s (2 to 3 frames), the video reader rejected it, its torchvision fallback no longer exists, so the whole
trailer was skipped. av_judge now drops a last piece under 0.5 s and loses only a failed piece, not the trailer;
the 8 were redone with `JUDGE_IDS`, so craft (15,014 pieces, 175 unparsed) and av (5,362 pieces, 148 unparsed)
now cover all 1,080 trailers.

## 2026-12-03: genre check for the trailer styles, styles renamed, one talk map

**Later rerun: words per shot unknown without subtitles, talk map from trailer audio only**
[`trailers.parquet`, `cluster_report.json`, `rq2_summary_table.md`, `clusters.csv`; 1,080 trailers].
This replaces the Intense / Light-hearted counts, the genre shares and the talk map numbers further
down in this entry; those are from the run before it.

- `dlg_words_per_shot` is now empty (NaN) for the 293 trailers whose film has no usable subtitles
  (it was 0.0 for 294; 1 trailer has a real 0). As 0 it read as "no dialogue": 60% of those trailers
  were Quiet vs 34% of the rest. `cluster.prep` fills NaN with the median, so unknown pushes neither way.
- The talk map drops `dlg_words_per_shot` and keeps the trailer's own audio: `speech_share`,
  `words_per_min`. Still fixed at k = 2.
- Pacing, audio, story and visual: same groups as before.
- All: 95.7% of trailers keep their group (ARI 0.83 vs the run before). Intense 611 (was 628),
  Light-hearted 469 (was 452). Stability ARI 0.88, silhouette 0.101, primary-genre NMI 0.056 (null 0.007).
- Intense share by genre tag vs the rest: Comedy 27% vs 67%, Horror 82% vs 54%, Thriller 75% vs 47%,
  Romance 42% vs 60%, Action 70% vs 51%. By decade: 1950s 23% (13 trailers), 1960s 68%, 1970s 73%,
  1980s 65%, 1990s 62%, 2000s 54%, 2010s 51%.
- Talk: silhouette k = 2 to 8: 0.484, 0.420, 0.378, 0.400, 0.369, 0.352, 0.362, so 2 is clearly best;
  stability ARI 0.98 (residualized 0.95); HDBSCAN 2 clusters, 35% noise; primary-genre NMI 0.046
  (null 0.007), decade NMI 0.008 (null 0.006).
- Talky (cluster 1): 668 trailers, median someone talking 58% of the time, 105 words per minute.
  Quiet (cluster 0): 412, 31%, 45. 93% of trailers keep their talk group vs the 3-feature version.
- Films without usable subtitles: 49% Quiet vs 34% of the rest. That now comes from their trailers'
  own audio, so it is a real difference, not the 0 fill.
- Talky share by genre (11 biggest): Comedy 81%, Romance 70%, Crime 67%, Drama 64%, Thriller 59%,
  Mystery 58%, Action, Adventure and Sci-Fi 51%, Fantasy 47%, Horror 37% (overall 62%).

The genre check AUC table, the tag leanings and the plain accuracies below were computed on the
earlier All labels (95.7% the same) and the old dialogue and speech maps; not rerun.

**Primary genre is alphabetical** [`clusters.csv`]: IMDb lists genres A to Z, and `primary_genre` is
the first one for all 1,080 films. Thriller (363 films) is primary for 1, Romance (222) and Sci-Fi
(182) for none, Drama for 220 of its 679. 21 genres in `genres`.

**Can genre and decade guess the style?** [in-session, no script committed; 1,080 trailers, genre
flags for genres with 30+ films]: cross-validated AUC of a logistic regression (0.5 = coin flip;
macro AUC for dialogue's 8 groups and speech's 5). Columns: primary genre / all genre tags / decade /
tags + decade.

| style | primary genre | genre tags | decade | tags + decade |
|---|---|---|---|---|
| all features | 0.67 | 0.73 | 0.58 | 0.75 |
| pacing | 0.62 | 0.64 | 0.75 | 0.78 |
| sound | 0.53 | 0.55 | 0.54 | 0.57 |
| story | 0.60 | 0.62 | 0.58 | 0.65 |
| visuals | 0.65 | 0.70 | 0.55 | 0.71 |
| dialogue (8 groups) | 0.63 | 0.65 | 0.54 | 0.66 |
| speech (5 groups) | 0.58 | 0.61 | 0.55 | 0.63 |

Plain accuracy, tags + decade: all features 72% (58% by always guessing the bigger group), pacing
74% (57%).

**Shares by genre tag vs the rest** [`clusters.csv`]: Intense: Comedy 29% vs 69%, Horror 87% vs 55%,
Thriller 75% vs 49% (all p < 1e-11, Fisher exact), Romance 46% vs 61%. Fast-cut: Action 74% vs 51%;
Comedy and Horror exactly average (57%); genres with 30+ films range from 42% (Family) to 74%
(Action). Story: Comedy 33% late-act vs 58%, Romance 37% vs 55%; Horror and War lean late. Sound:
nothing predicts it (AUC about 0.55). Decade predicts pacing better than genre does.

**Read:** genre and decade shape the styles, but don't reduce to them (29% of comedies are still
Intense). The earlier "genre NMI 0.053" undersold the link: it used the alphabetical primary genre,
and NMI comes out tiny for 2-group splits.

**All-features styles renamed** [`clusters.csv` `cluster_all`]: cluster 1 "Action-heavy" is now
"Intense" (628), cluster 0 "Calmer" is now "Light-hearted" (452). The 20 picture-tag scores move
together (mean pairwise correlation 0.38). With each trailer's overall tag level taken out, Intense
leans night, scream, explosion, creature, space, gun; Light-hearted leans laugh, interior, daytime
outdoor, crowd (fight and kiss also lean Light-hearted) (in-session). Intense also has fewer words
per minute, less upbeat dialogue and fewer first-act shots. Its share by decade: 73% of 1980s
trailers, 64% of 1990s, 54% of 2000s, 50% of 2010s.

**One talk map replaces dialogue and speech** [`cluster_report.json`, `rq2_summary_table.md`,
`clusters.csv`; 1,080 trailers]. Old maps (previous `cluster_report.json`): dialogue silhouette 0.36
to 0.40 over k = 2 to 8, picked k = 8 (top of the range), stability ARI 0.83; speech 0.28 to 0.30,
picked k = 5. The two agreed only at ARI 0.16, and words per shot vs words per minute is Spearman
0.40. New `talk` map (Dialogue density: `dlg_words_per_shot`, `speech_share`, `words_per_min`), fixed
at k = 2:

- silhouette k = 2 to 8: 0.371, 0.316, 0.314, 0.314, 0.302, 0.299, 0.306, so 2 is also its best k
- stability ARI 0.93 (residualized 0.96); base vs residualized ARI 0.53
- HDBSCAN: 2 clusters, 70% noise (residualized: none)
- primary-genre NMI 0.045 (null 0.008), 0.003 after residualizing; decade NMI 0.008 (null 0.006), 0.002
- Talky (cluster 1): 633 trailers, median someone talking 59% of the time, 107 words per minute, 9.8
  words per shot. Quiet (cluster 0): 447, 33%, 47, 3.4. Residualized: 0 = Talky (688), 1 = Quiet (392)
- Talky share by genre (11 biggest): Comedy 78%, Romance 68%, Crime 64%, down to Action, Adventure and
  Sci-Fi 46%, Fantasy 43% and Horror 34% (overall 59%)

All, pacing, audio, story and visual come out with the same labels and UMAP coordinates. Their
bootstrap stability moves by up to 0.02 (pacing residualized 0.96 to 0.94), since the bootstrap draws
follow the order of the maps. The genre check above ran before this change; its dialogue and speech
rows are for the old maps.

## 2026-12-02: 25 trailers swapped, 2 films dropped, second labeler

**Data** [`trailer_status.csv`, `data/ids/dropped.csv`, `summary.json`]: 25 trailers swapped after the
audit and swap review, Prometheus (tt1446714) and Sans Soleil (tt0084628) among them. Every candidate
was checked on a contact sheet and its matched shot pairs; 9 bad candidates were rejected and hand
picks used instead. The Wizard of Oz kept its trailer. 2 films dropped: Payback: Straight Up
(tt0958860, the DVD director's cut, not the theatrical film) and Be There or Be Square (tt0199354, no
trailer exists). Now 1,080 films, 1,568,613 film shots, 4.60% positive (was 4.67% on 1,082). 92,766
trailer shots, 90% matched, per-trailer median match 0.906; median trailer 137 s.

**Locked test** [`model_heldout.json` `locked_test`, the same 217 films, now pinned in
`data/features/locked_test_films.csv`]: share of picks that made the trailer: random 5.17%, position
only 6.98%, length only 9.03%, CLIP only 12.79%, readable 13.61%, full 14.69%, full without position
14.66%. Lift: full 2.85x, without position 2.84x, readable 2.64x, CLIP 2.48x, length 1.75x, position
1.35x, random 1.00x. Before: full 14.68% (2.86x), random 5.34%.

**Story position** (paired by film): all 1,080 films out-of-fold, full vs without position +0.09x lift
(95% CI 0.05 to 0.13), better on 454 films, worse on 367, t-test p 2.5e-6, Wilcoxon p 5e-6 (was +0.05,
CI 0.01 to 0.09, p 0.012). Locked test: +0.006x (CI -0.10 to 0.10), p 0.90 (was +0.10, p 0.025).
Position alone vs random: +0.35x on both (p < 1e-27 on all films, 1e-6 on the locked test). Read: the
gain is real across all films, but too small to show on 217 films; the locked-test number swings with
a handful of trailers.

**EBM** [`model_ebm.json`]: lift 2.38 (LightGBM on the same features 2.58), `ap_film` 0.106.

**SHAP stability** [`shap_stability.json`]: top reason group agrees 0.76 across seeds (chance 0.16),
rank agreement 0.78, global group order the same (Kendall tau 1.00).

**Explosion-tagged shots** [`rq1.json` `content`]: lift 1.53x (was 1.54x).

**RQ2 clusters** [`clusters.csv`]: 96 to 99% of trailers keep their group in every 2-group view
(speech 94 to 97%). The dialogue base view (8 groups) keeps 79%: its groups shuffle at the edges but
each still fits its name. TrailerScope names unchanged. Action-heavy 628 vs Calmer 452; Fast-cut 620
(median 46 cuts/min) vs Slow-cut 460 (29). Fast-cut share by decade barely moved: 8% 1950s, 10% 1970s,
20% 1980s, 41% 1990s, 72% 2000s, 78% 2010s.

**Second labeler** [`labels/gold_anonymous.json`; in-session, `alignment_eval.json` still holds the
first labeler's 639]: 9 trailers, 6 shared with the first labeler. Prometheus's labels dropped (its
trailer was swapped). Collateral (tt0240772) had a shot re-split, so its indices were remapped; the raw
file is in `labels/raw/`. On the 374 shared shots:
- exact agreement 81%, Cohen's kappa 0.809
- when both named a film shot, same shot 92%
- kappa on label kind alone 0.31
- disagreements are mostly about how specific to be: "same scene, other shot" or "not in film" vs an
  exact shot (37 cases)

Aligner vs the second labeler at 0.515: top-1 0.923, precision 0.888, recall 0.890 (first labeler:
0.942, 0.87, 0.92). Pooled labels pick a cutoff of 0.46 (F1 0.906 vs 0.905 at 0.515), so 0.515 stays.
Careful: a fresh `run_all.sh align` re-picks the cutoff from the pooled labels and lands on 0.46 unless
it is pinned.

## 2026-12-02: model picks as a share, pacing style by decade

**Share of picks that made the trailer** [`model_heldout.json` `locked_test`, `r_prec`, 217 films]:
each model picks as many shots as the trailer used. Random 5.3%, where in the film 7.2%, shot length
8.9%, look (CLIP) 12.6%, tagged features 13.7%, everything 14.7% (lift 2.86x). Story position's gain on
these same films: +0.096x (CI 0.013 to 0.181), better on 97, worse on 66, tied on 54, t-test p 0.025.
One film: The Dark Knight's trailer used 88 film shots; 24% of the model's top 88 (out-of-fold
scores) are among them.

**Pacing styles** [`clusters.csv`, `cluster_pacing`, genre and decade kept]: Fast-cut (58% of
trailers) has median 46 cuts per minute vs 29 for Slow-cut (40 over all), typical shot 1.0 s vs 1.6 s,
104 shots vs 60. Its share by decade: 8% of 1950s trailers, 5% of 1960s, 10% of 1970s, 20% of 1980s,
42% of 1990s, 73% of 2000s, 78% of 2010s. By genre (30+ trailers) it only ranges from 43% (Adventure)
to 74% (Action).

## 2026-11-26: the label-free ruler (ruler.py, HPC)

Accuracy of each backbone's top-1 film shot, with 95% film-bootstrap intervals. 71 labels from the
swapped trailer (tt0430357) dropped.

| ruler | B/32 | L/14 | H/14 | DINOv2 |
|---|---|---|---|---|
| hand labels, exact (554 shots) | **0.942** (0.921 to 0.959) | 0.729 | 0.699 | 0.715 |
| synthetic same shot, exact | 0.726 (0.696 to 0.765) | 0.740 | 0.756 | **0.777** (0.749 to 0.811) |
| synthetic, within 3 shots | 0.818 | 0.828 | 0.841 | **0.864** |
| dialogue-implied time, within 5 s | 0.432 (0.287 to 0.602) | 0.500 | 0.485 | 0.508 |
| dialogue-implied time, within 30 s | 0.545 | 0.576 | 0.583 | 0.598 |

On 38 of the 554 labels the other three backbones agree on a different shot than the label, and in
29 of those B/32 matches the label (`ruler_consensus.csv`).

Second labeler: Estee labeled blind and got the same top-1 rate.

Read: the hand labels were made from B/32's top 5, and they are the only ruler where B/32 leads (by
0.2). On the two rulers that don't depend on any backbone, B/32 is last or tied: DINOv2 is ahead on
the synthetic test (0.777 vs 0.726, intervals barely overlap) and the dialogue ruler can't separate
them (intervals 0.3 wide). So B/32's lead in the backbone trial is mostly how the labels were made,
not a better matcher; no backbone clearly wins. The proposal's target (0.9 recovering an edited film
shot) is missed by all four: 0.78 at best exactly, 0.86 within 3 shots. B/32 stays (switching means
a full rerun); the 38 consensus disagreements are the place to look for label errors.

## 2026-11-26: trailers over the decades

**By decade** [`clusters.csv`; series in `rq1.json` `decades`, 95% intervals from resampling each
decade's trailers]. 1960s on: earlier decades have 1 to 13 trailers. Median per trailer, except the
fast-cut style (share of trailers in base pacing cluster 1).

| decade | trailers | cuts/min | median shot (s) | in fast-cut style | shots from last quarter | trailer shots found in film |
|---|---|---|---|---|---|---|
| 1960s | 22 | 21.0 | 2.0 | 5% | 26% | 90% |
| 1970s | 60 | 21.4 | 2.0 | 10% | 21% | 91% |
| 1980s | 96 | 29.1 | 1.5 | 20% | 23% | 92% |
| 1990s | 218 | 34.9 | 1.3 | 42% | 18% | 93% |
| 2000s | 332 | 42.8 | 1.1 | 73% | 17% | 91% |
| 2010s | 339 | 46.1 | 1.0 | 78% | 15% | 89% |

Spearman with release year (all 1,082): cuts/min 0.53, median shot length -0.49, last-quarter share
-0.19, loudness -0.09, speech share -0.09, keeps film order 0.09, match rate -0.15.

Read: trailers cut about twice as fast as in the 1970s, and the fast-cut style went from 1 in 10
trailers to 3 in 4. They take a bit less from the ending. Loudness, how much they talk and how much of
the trailer comes from the film barely moved. This is also why decade lines up with the pacing
clusters (decade NMI 0.117) and with almost nothing else.

**Sound and mood** [`trailer_sound.csv`, `trailer_sound.py`]: AST (AudioSet-trained tagger) on every
10 s of each trailer's audio, all 1,082 trailers.

Check against genre first (median tag level, genre vs the rest, Mann-Whitney): horror 4.1x on scary
music, drama 4.0x on sad, romance 2.6x on tender, comedy 2.8x on funny and 2.5x on happy, action 5.2x
on explosions (all p < 1e-11). "Exciting music" does not separate action (1.06x, p 1.0), so it is left
out of the mood.

| decade | time with music | dark music (scary or angry) | has booms or whooshes | has clear orchestra |
|---|---|---|---|---|
| 1960s | 61% | 14% | 0% | 14% |
| 1970s | 43% | 17% | 0% | 15% |
| 1980s | 50% | 28% | 9% | 6% |
| 1990s | 64% | 32% | 10% | 3% |
| 2000s | 67% | 57% | 19% | 1% |
| 2010s | 73% | 57% | 22% | 0% |

Mood = the AudioSet mood tag a trailer ranks highest on (percentile among all trailers). Booms or
whooshes: any window above 0.3; clear orchestra: any window above 0.2. Spearman with year on the raw
levels: orchestra -0.41, whoosh 0.39, boom 0.30, electronic music 0.26, scary music 0.21, music 0.22.

Not just genre mix: share with dark music, 1960s to 80s vs 2010s, within action 32% to 90%, crime 28%
to 82%, drama 20% to 43%; comedy stays light (11% to 2%). Orchestra falls within drama alone too.

Sound and picture agree (Spearman per trailer, music mood vs CLIP concept): scary music with
explosions 0.45, night 0.42, creatures 0.39, screams 0.38; happy music against creatures -0.47,
explosions -0.49, and with laughing 0.31 and upbeat dialogue 0.35. Explosion heard vs seen 0.49,
gunshot vs gun 0.32. Sad music barely tracks crying (0.11): sadness is the one mood the picture
doesn't carry.

Cuts on the sound: cuts land on an audio onset (within 70 ms) at the rate shifted cuts do (lift 0.98
median; 0.86 in the 1960s to 1.0 in the 2010s). With onsets this dense (speech, effects), this measure
finds no cut-to-sound sync; a beat tracker on music-only stretches would be the next try.

Read: trailers got darker and more electronic. Orchestral scores faded out, the boom and whoosh of the
modern trailer arrived in the 2000s, and the share with a dark musical mood went from about 1 in 7 to
more than half, inside genres as well as across them.

## 2026-11-26: locked test set, story position's significance, trailer depth

**Locked test** [`model_heldout.json`] 20% of films (217) set aside before any fit; each model trained
once on the other 865. Lift: full 2.86x, without position 2.77x, readable 2.68x, CLIP only 2.46x, length
only 1.73x, position only 1.40x, random 1.04x. Cross-validated full is 2.75x, so no sign of overfitting.
PARAMS were tuned on folds that include these films, a small leak.

**Story position** (paired by film, precision at trailer length): with vs without position, all 1,082
films out-of-fold: +0.05x lift (95% CI 0.01 to 0.09), better on 461 films, worse on 385, t-test p 0.012,
Wilcoxon p 0.008. Locked test: +0.10x (CI 0.01 to 0.18), p 0.025. Position alone vs random: +0.34x,
p < 1e-27. Read: position predicts on its own and adds a small, real gain on top of everything else.

**Trailer depth** [`rq1.json` `depth`, last 1% of the film left out for credits]: 83% of trailers use a
shot from the film's last 10% (median deepest shot 95% in), but 90% of a typical trailer's shots come
from before 82%.

**RQ2 clusters** rerun on the current trailers table (no unknown decades); cluster numbers now kept
across reruns (`keep_numbering`), so the names on TrailerScope stay on the same groups.

## 2026-11-12: other backbones with the blank filter off, and a VLM as same-shot verifier

**Backbones** [`backbone_trial_{tag}_blank2.0.json`, cluster] The blank cutoff (0.9) was tuned on B/32, so
the same 9 films were rerun with it off (`TRAILERCUT_BLANK=2`, nothing flagged blank):

| backbone | best F1 (cutoff) | top-1 right | blank filter on: F1 / top-1 |
|---|---|---|---|
| B/32 | 0.889 | 0.940 | 0.893 / 0.942 |
| L/14 | 0.702 (0.635) | 0.727 | 0.703 / 0.729 |
| H/14 | 0.673 (0.545) | 0.699 | 0.672 / 0.700 |
| DINOv2 L/14 | 0.686 (0.580) | 0.715 | 0.688 / 0.717 |

Read: the filter wasn't what held the bigger models back. Vertigo is the hardest film for all of them
(top-1 0.46 to 0.57). B/32 stays.

**VLM** [`vlm_pair_{model}_{frames}f.json`, cluster] Qwen2.5-VL asked "same shot?" for each of CLIP's 5
candidates, on 630 labeled trailer shots (549 with the labeled film shot in CLIP's top 5):

| model, frames per shot | rescue (31) | keep (518) | reject (54) | top-1 right | VLM alone F1 | blended with CLIP, F1 |
|---|---|---|---|---|---|---|
| 7B, 1 | 0.52 | 0.71 | 0.98 | 0.699 | 0.639 | 0.893 |
| 7B, 3 | 0.58 | 0.69 | 0.93 | 0.683 | 0.600 | 0.893 |
| 32B, 3 | 0.48 | 0.72 | 0.76 | 0.703 | 0.680 | 0.893 |
| CLIP B/32 | 0 | 1 | | 0.944 | 0.897 (at 0.515) | |

Rescue: CLIP's top-1 is wrong and the VLM picks the labeled shot. Keep: CLIP is right and the VLM agrees.
Reject: footage not in the film, and the VLM says no to every candidate. Blended: CLIP decides above the
impostor cutoff, below 0.40 nothing matches, in between (258 shots) a weighted mix of the two scores;
weight and cut chosen leave-one-film-out. Every fold of every model chose weight 0, so the blend is CLIP
alone. The VLM fixes about half of CLIP's 31 misses but breaks about 30% of its 518 hits. The first
version (all 6 frames in one prompt, pick a number, 7B) was right 54% of the time.

Read: a bigger VLM and more frames don't close the gap; no VLM in the pipeline.

## 2026-11-11: bigger CLIP tried for alignment

[`backbone_trial.py`, cluster run] On the 9 hand-labeled films (639 labels), graded like `label_eval`:

| backbone | best F1 (cutoff) | precision / recall | top-1 right | text card vs night rho |
|---|---|---|---|---|
| B/32, laptop | 0.893 (0.515) | 0.87 / 0.92 | 0.942 | 0.52 |
| B/32, cluster | 0.891 (0.515) | 0.87 / 0.91 | 0.940 | 0.52 |
| H/14, cluster | 0.672 (0.545) | 0.66 / 0.68 | 0.700 | 0.55 |

Read: H/14 is worse at telling look-alike shots apart, and no better on the one concept check. B/32
stays; no full rerun.

## 2026-11-11: film metadata from IMDb, RQ2 on all films with every genre

**Metadata** [`data/ids/imdb_meta.csv`, design.md]: 22 truncated titles fixed and every film has a
year; 175 films gained a genre from IMDb's current list (`genres` = MovieNet's plus IMDb's top 3);
Force Majeure's dead id mapped to `imdb_current`. RQ1 reran unchanged (same predictions, full 2.75x).

**Error slices** [`error_slices.json`]: with the merged genres, above the rest: Adventure 3.37x,
Family 3.42x (52 films), Action 3.25x, Fantasy 3.15x, Sci-Fi 3.10x, Horror 3.09x, Thriller 3.04x,
Mystery 3.00x; below: Comedy 2.48x, Romance 2.47x, Drama 2.62x; film shots 2.23x (fewest quarter) to
3.70x (most). Length-adjusted: AUC 0.64 vs 0.68 by film-length quarter (gap 0.035, CI 0.024 to
0.045); a model of equal quality on every film goes 2.32x to 3.11x; comedy still lower at equal
length (AUC 0.011, CI 0.003 to 0.020), romance (-0.003) and action (+0.009, CI -0.001 to 0.018) not
clear; films before 1990 lower (0.036, CI 0.023 to 0.049); subtitle lift gap 0.00x within length deciles.

**RQ2 clusters** [`clusters.csv`, `cluster_report.json`]: first run on all 1,082 films (was 293), with
every genre a film has as a control instead of the alphabetically first one. Genre and decade
regressed out, all features: k = 2, silhouette 0.104, stability ARI 0.92 (293 films: 0.86); genre
left in the clusters ~0.000 (mean NMI over genre flags). Pacing, audio, story, visual: k = 2,
stability 0.90 to 0.97. Dialogue and speech are unstable in k (raw dialogue 8, residualized 2;
speech 5 to 7 across runs). On the 293 old films, 78% to 89% keep their group; most of the change is
the 789 added films. Merging IMDb's genres moved 2% to 3% of films in the genre-controlled clusters.

## 2026-11-11: title-card filter tried and dropped

Tried: trailer shots above their film's 99th percentile on "text card" or "logo" (8,646 of 92,830)
count as matched only at the impostor cutoff (0.744). Full lift 2.75x → 2.68x, text card 1.42x → 1.34x.
Dropped: in the hand labels, the weak card matches it removes (0.515 to 0.744) were 19 right, 3 wrong,
5 not in the film, 1 same scene, so it threw out more real matches than bad ones; the "card" flag
catches many ordinary text-heavy shots. The bad ones mostly land on a film shot that is text-like too
(credits, signs), so a text-on-text rule is the better fix if we come back to this. All numbers below
are without the filter. A length-adjusted re-check on the filtered labels gave the same conclusions
as the 2026-11-06 correction, plus one more: at equal film length, films from before 1990 rank worse
(per-film AUC 0.033 lower; 0.035 on these labels).

## 2026-11-06: all 1,082 films, lift now relative to random, error slices

RQ1 rerun on 1,082 films with missing subtitles coded as missing (not "no dialogue"). **Lift changed
definition:** precision at trailer length over the films' *mean* positive rate, so random scores 1.00x.
Entries below divide by the positive rate pooled over shots, which gives random about 1.1x to 1.2x
(short films have higher positive rates and each film counts once); divide an old lift by its random
row to compare.

**RQ1** [`model_report.json`, `model_eval.json`]: 1,570,548 film shots, 1,082 films, 4.6% positive.

| model | AP | precision at trailer length | lift k=0 | lift ±1 | lift ±3 | lift ±5 |
|---|---|---|---|---|---|---|
| random | 0.046 | 0.054 | 1.00 | 1.01 | 1.01 | 1.01 |
| position only | 0.053 | 0.072 | 1.34 | 1.27 | 1.21 | 1.18 |
| length only | 0.065 | 0.093 | 1.73 | 1.36 | 1.21 | 1.14 |
| CLIP only | 0.080 | 0.127 | 2.35 | 1.73 | 1.45 | 1.33 |
| readable | 0.091 | 0.139 | 2.59 | 1.85 | 1.53 | 1.38 |
| full | 0.099 | 0.148 | 2.75 | 1.92 | 1.56 | 1.41 |

Base rate (pooled share of shots within ±k of a used shot): 0.046, 0.117, 0.228, 0.316. Precision at
trailer length lost when one group is dropped: editing 0.012, CLIP 0.009, position 0.003, others ≤ 0.
SHAP mean |value| by group: CLIP 0.25, editing 0.23, position 0.19, content 0.08, dialogue 0.06, scale 0.04.

**EBM vs LightGBM** [`model_ebm.json`, `model_ebm_smooth.json`, `model_ebm_compare.json`]: lift 2.36
vs 2.59 on the same readable features; with heavy smoothing 2.31, and the 10 most important curves
keep their shape (Spearman 0.97 to 1.0, same direction).

**Error slices** [`error_slices.json`, `figures/error_slices.png`]: lift per slice of films vs the
rest, bootstrap intervals, permutation tests with BH correction.
- film length matters most: 2.23x for the quarter with fewest shots, 3.70x for the most
- Action, Adventure, Fantasy, Sci-Fi above; Drama, Comedy, Romance below
- at equal film length the action edge disappears (most-shots quarter: 3.69x vs 3.72x), the comedy gap stays (2.74x vs 3.90x)
- films without subtitles 2.42x vs 2.90x, but mostly because they are short films; the gap shows in the CLIP-only model too
- decade and trailer size: within noise

**SHAP stability** [`shap_stability.json`]: per fold, 3 full models on different 80% subsets of
the training films explain the same 6,000 held-out shots; the 6 Trailer View reason groups compared
per shot, pair by pair (chance in brackets).
- same top reason 76% (16%), same top reason and direction 75% (8%)
- same top-3 set 55% (5%), top-3 overlap (Jaccard) 0.77 (0.36), rank agreement over all 6: 0.78
- used and other shots alike; the global order (CLIP, editing, position first) is the same in all 15 models

Read: the first reason is reliable, the third often swaps with a neighbor. The models share most of
their training films, so this is an upper bound on stability.

Read: the model works best on long, fast-cut films and struggles with comedy and romance, whose
trailer shots (jokes, looks, lines) look like any other shot to CLIP.

Correction (2026-11-11, length-adjusted re-check): lift rises with film length partly by arithmetic
(long films have lower positive rates, so the same ranking gives a higher lift; a simulated model of
equal quality on every film still goes 2.39x to 3.19x across the quarters). On per-film AUC, which
doesn't move with the positive rate, long films are only slightly easier (0.68 vs 0.64). Controlling
for film length, trailer size and decade: comedy stays below (AUC 0.014 lower, 95% CI 0.005 to 0.023),
romance does not clearly (0.002, CI -0.006 to 0.011), action and adventure are within noise. The
subtitle gap is film length on lift (0.00x after length deciles); a small AUC gap remains (0.010) that
the CLIP-only model doesn't show, so it matches the missing dialogue features. The permutation tests
reject when a slice's length mix differs, not only when ranking quality does.

## 2026-10-30: new films, splits applied, rebuild on 968 trailers

The overnight batch for the films new to the dataset, the CLIP splits applied, then `align`, `audio`
and `align_diagnostics` on 968 trailers (293 core + 675 new). A retry then added 90 new films (1,058);
the RQ1 stage and the numbers below for 1,058 are not in yet.

**Trailers** [`trailer_status.csv`, `trailer_recovery.csv`]
- first pass (old 25% rule): 673 of 790 new films accepted
- retry of the 117 rejected: 56 accepted when re-judged under the beats-other-films rule, 34 more from up to 2 extra downloads each, 2 from late downloads
- 1,058 of 1,100 films have a trailer: 293 core + 765 new; 42 new films have none (26 out of candidates, 16 with untried candidates after failed downloads)
- a wider search found 175 new candidates for 21 of the 26 (`expand_candidates.csv`, not downloaded yet)

**Glued shots** [`resplit_log.csv`, `split_applied.csv`, `alignment_diagnostics.json`]
- TransNetV2 re-split: 3,897 shots split in 823 trailers so far (core included)
- CLIP split pass applied in full (`--max-sim 1.0`): 2,857 cuts in 701 trailers
- shots below the keyframe consistency floor: 1.1% of 84,288 trailer shots (floor 0.41), vs 3.4% of 24,188 core shots before; CLIP both flags and cuts, so part of the drop is by construction

**Alignment vs hand labels** [`alignment_eval.json`]: unchanged, cutoff 0.515, precision 0.87, recall 0.92.

**Language** [`alignment_diagnostics.json`]: median per-trailer match rate English 0.94 (827 trailers),
other language 0.94 (116), no speech 0.89 (25).

**Dialogue** [`dialogue_alignment/`]: 8,261 of 25,922 speech segments (32%) found in the film's
subtitles; 641 trailers with at least one.

**Sound vs picture** [`av_sync.json`]
- 8,034 found lines play over a matched picture, 50% of them (pooled) within 30 s of the picture's film moment
- median sync rate 0.50 over the 565 trailers with 3+ such lines
- median trailer: speech over 51% of its length, 83 words per minute

## 2026-10-30: CLIP split review

**Split proposals** [`split_proposals.csv`, `labels/split_review_ced.json`]
- 919 proposed cuts in the core trailers
- 50 sampled by eye, spread over `sim`: 37 real cuts, 11 same shot, 2 unsure (77% real of 48)
- real share by `sim` cutoff: 83% of 23 at 0.5, 79% of 34 at 0.7, 80% of 44 at 0.9, 77% of 48 at 1.0

Read: `sim` doesn't separate real from fake cuts, so all proposals are applied. Alignment numbers
after the apply and rebuild come in the next entry.

## 2026-10-29: core rebuild after the swaps and the re-split

Same 293 core films, CLIP ViT-B/32. The trailers are the ones after the 77 audit swaps, and likely
missed cuts were re-split, then `align`, `audio`, `rq1`, `align_diagnostics` and the EBM were rerun.
The RQ2 stage (`rq2`) was not rerun, so `trailers.parquet`, `cluster_report.json` and
`case_studies.json` are still from the old trailers.

**Re-split** [`resplit_log.csv`]
- 259 trailers with likely missed cuts checked (hand-labeled trailers skipped)
- 1,225 shots split in 242 of them; 17 had nothing to split
- median TransNetV2 cut probability at the split: 0.39 (the floor is 0.1, TransNetV2's own cutoff 0.5)
- after the rebuild, 3.4% of 24,188 trailer shots are below the keyframe consistency floor (0.41), vs 6.7% of 22,313 before; the swaps changed the trailers too, so this isn't the re-split alone [`alignment_diagnostics.json`]

**Corpus and alignment** [`summary.json`]
- median trailer 138 s, 82 shots, 1.17 s per shot
- 24,188 trailer shots, 2.3% blank, 91% matched; per trailer median 92%

**Alignment vs hand labels** [`alignment_eval.json`, `alignment_threshold.json`]
- 639 labels used (554 with a source shot, 27 same scene, 58 not in film); Miami Vice's dropped after its swap
- when a source shot exists, the top-1 is right 94% of the time
- best-F1 cutoff 0.515 (was 0.535): precision 0.87, recall 0.92, F1 0.89
- lowest cutoff with precision at least 0.9: 0.635 (recall 0.84)
- impostor 5% cutoff 0.746 (was 0.740); 83% of impostor scores clear 0.515

**Alignment diagnostics** [`alignment_diagnostics.json`]
- median score by hand label: right shot 0.77 (98% above 0.515), same scene other shot 0.73 (96%), wrong shot 0.71 (84%), not in film 0.47 (43%)
- median per-trailer match rate: English 0.94 (272 trailers), other language 0.92 (15), no speech 0.87 (6); all 293 trailers have a Whisper language now

**Story sampling** [`summary.json`]: 33% of matched shots from the first quarter, 18% from the last;
median trailer takes 17% of its matched shots from the final act.

**Sound vs picture** [`av_sync.json`]
- 247 trailers with at least one found line; 3,152 found lines play over a matched picture, 51% of them (pooled) within 30 s of the picture's film moment
- median sync rate 0.50 over the 221 trailers with 3+ such lines
- median trailer: speech over 53% of its length, 92 words per minute
- dialogue anchors vs hand labels: 93 labeled shots under a found line, 59% within 30 s

**RQ1** [`model_report.json`, `model_eval.json`]: 464,373 film shots, 4.1% positive.

| model | AP | precision at trailer length | lift k=0 | lift ±1 | lift ±3 | lift ±5 |
|---|---|---|---|---|---|---|
| random | 0.042 | 0.046 | 1.12 | 1.11 | 1.09 | 1.09 |
| position only | 0.046 | 0.056 | 1.34 | 1.27 | 1.22 | 1.20 |
| length only | 0.054 | 0.076 | 1.83 | 1.41 | 1.27 | 1.19 |
| CLIP only | 0.070 | 0.112 | 2.70 | 1.90 | 1.57 | 1.43 |
| readable | 0.076 | 0.117 | 2.82 | 1.99 | 1.62 | 1.46 |
| full | 0.083 | 0.131 | 3.15 | 2.14 | 1.70 | 1.52 |

Base rate (share of shots within ±k of a used shot): 0.041, 0.107, 0.211, 0.295.
Precision at trailer length lost when one group is dropped from the full model: CLIP 0.014, editing
0.011, position 0.006, scale 0.005, dialogue 0.005, content 0.003. SHAP mean |value| by group: CLIP
0.28, editing 0.22, position 0.19, content 0.10, dialogue 0.07, scale 0.05.

**EBM vs LightGBM** [`model_ebm.json`]: lift at trailer length 2.74 vs 2.82 on the same readable
features and folds; AP 0.074, AP per film 0.093, precision at trailer length 0.114, length-adjusted AP 0.069.

Read: more trailer shots match and the positive rate rose (3.8% to 4.1%), so compare lifts. The full
model's exact-shot lift is 3.15x (3.22x before); the order of the models and groups is unchanged.

## 2026-10-29: trailer swaps and new-film trailer picks

Data only; nothing downstream has been rerun on the swapped trailers yet.

**Core swaps** [`trailer_status.csv`, `trailer_recovery.csv`]
- 77 of the 83 flagged core films with downloaded candidates got an official theatrical trailer; 6 kept their old one
- core trailers by source: 161 MovieNet links, 132 search picks (49 dead links, 6 earlier `recover --ids` swaps, 77 audit swaps)
- recovery log: 401 candidates tried for 138 films, 132 accepted
- labels: Miami Vice's trailer was swapped, so its 71 hand labels drop out; 641 remain over 9 trailers (639 usable, 2 are "unsure")

**New films** [`expand_candidates.csv`]
- 798 new films have a first-choice trailer from metadata: 349 keep MovieNet's link, 449 have a search pick

## 2026-10-29: EBM, feature shapes, alignment diagnostics, case studies

Same 293 films, CLIP ViT-B/32, threshold 0.535. These were computed before the full rerun after the
four scene-clip replacements and Mulholland Drive's dub swap: the alignment, model and trailer tables
still come from the old trailers for those 5 films, so numbers will shift slightly after the rerun.

**EBM vs LightGBM** [`model_ebm.json`]: glass-box EBM on the readable features, same folds.
- lift at trailer length 2.83 vs 2.88 for LightGBM on the same features
- AP 0.067, AP per film 0.088, precision at trailer length 0.107, length-adjusted AP 0.063

**Feature shapes** [`model_ebm.json` curves, `figures/ebm_shapes.png`, `figures/model_shapes.png`]
EBM curves as odds multipliers. LightGBM's binned SHAP (`model_shapes.png`, no committed numbers)
points the same way for position, shot length and visual change; shot width and words spoken stay near 1x.
- position in film: about 1.1x to 1.2x in the first quarter, 0.95x at the middle, 0.8x in the last 10%
- shot length: about 0.87x under 2 s, rising to 1.35x around 11 s
- visual change inside the shot: from 0.74x (static) to 1.2x
- the most important curve is `c_scream` (up with the score); `c_creature`, `c_night` and `c_blood` go down
- importance order (mean absolute score): scream, shot length, visual change, position, creature, night

Read: early shots, long shots, shots that change a lot and shots CLIP sees as screaming get picked
more; late shots and shots CLIP sees as creatures, night or blood get picked less.

**Alignment diagnostics** [`alignment_diagnostics.json`, `figures/alignment_diagnostics.png`]
- median match score by hand label: right shot 0.77 (97% above 0.535), same scene other shot 0.73 (97%), wrong shot 0.71 (81%), not in film 0.52 (40%)
- so wrong and same-scene matches score close to right ones; the cutoff can't separate them
- median per-trailer match rate: English 0.93 (208 trailers), other language 0.93 (78), no speech 0.95 (3); language makes no difference
- keyframe consistency floor (1% of MovieNet film shots fall below it): 0.41; 6.7% of 22,313 trailer shots fall below it, likely missed cuts

**Case studies** [`case_studies.json`]: top and bottom 5 trailers per angle.
- order (289 trailers with 15+ matched shots): most chronological Moonstruck and Ferris Bueller (1.0), Barry Lyndon 0.94; most shuffled Flash Gordon -0.38, Nashville -0.31, Vertigo -0.31
- ending: most from the last quarter Moonstruck (1.0), Flash Gordon 0.58, Hollow Man 0.56; none from it: Planet of the Apes, Dumb and Dumber, Twins, ...
- sync (142 trailers with 5+ paired lines): Twins, No Strings Attached, This Boy's Life at 1.0; The Cell, Pearl Harbor, Saving Private Ryan, Black Swan at 0.0
- model (291 trailers): best per-film precision The Sixth Sense 0.32, Star Wars: Episode VII 0.30, Cube 0.30; 0.0 for Sex, Lies, and Videotape, Flash Gordon, Vertigo, ...

Moonstruck and Ferris Bueller top the order and ending lists because their old "trailers" were scene
clips; rerun before using these lists.

## 2026-10-28: trailer sound, sync rate, SSCD rerank, Scarface replaced

Same 293 films, CLIP ViT-B/32, threshold 0.535 and edge filter as the entry below. New: Whisper
transcripts of every trailer, trailer lines matched to film subtitles, a sound vs picture sync rate,
and a "speech" feature group for RQ2. Scarface (tt0086250) now uses an HD theatrical trailer instead
of a VHS TV spot, so alignment, model and clusters were rerun.

**Dialogue alignment** [`dialogue_alignment/*.csv`]
- 8,330 Whisper speech segments over 293 trailers; 2,399 (29%) found in the film's subtitles
- 188 trailers have at least one found line
- a segment counts only with 3+ words, fuzzy score 90+ and a 10 point margin over the best match more than 30 s away

**Sound vs picture** [`av_sync.json`, `av_sync.csv`, `figures/av_sync.png`]
- 2,287 found lines play over a matched picture; 51% of them (pooled) are within 30 s of the picture's film moment
- median sync rate 0.50 over the 167 trailers with 3+ such lines
- median trailer: speech over 53% of its length, 96 words per minute

Read: about half of the film dialogue in a trailer plays over a different scene (voice-over, montage).

**Dialogue anchors vs hand labels** [`av_sync.json`]: 93 labeled shots have a found line playing
over them. For 59% the line's film time is within 30 s of the labeled source shot. Too loose to
correct or fill in picture matches, so dialogue is not fused into shot matching.

**SSCD copy-detection rerank** [`rerank_eval.json`]: CLIP's top 20 per trailer shot re-scored with
SSCD, on the labeled trailers.

| scorer | threshold | precision | recall | F1 | top pick right, no threshold |
|---|---|---|---|---|---|
| CLIP (used) | 0.535 | 0.854 | 0.905 | 0.879 | 93% |
| SSCD | 0.365 | 0.752 | 0.671 | 0.709 | 71% |
| CLIP + SSCD | 0.955 | 0.751 | 0.722 | 0.736 | 76% |

SSCD as an accept/reject gate on CLIP's pick gave no F1 gain (in-session, not saved).

**Alignment** [`summary.json`, alignment CSVs]
- 22,095 trailer shots, 1.8% blank, 91% matched; per trailer median 91%, IQR 87% to 95%
- Scarface: 97% matched (64% at the impostor cutoff, vs 0% for the old TV spot, `trailer_review.csv`)
- lowest is still *A Few Good Men* (tt0104257) at 42%, a TV spot

**Trailer review** [`trailer_review.csv`]: the 15 lowest-match trailers and the 3 weakest
recovered ones were checked by eye. All are the right film. Low match comes from foreign versions
(dubbed audio, burned-in subtitles), TV spots, dark films where shots look alike, and logos or end
credits matched to film shots.

**Story sampling** [`summary.json`]: 33% of matched shots from the first quarter, 18% from the last;
median trailer takes 16% of its matched shots from the final act.

**RQ1** [`model_report.json`, `model_eval.json`]: 464,373 film shots, 3.8% positive.

| model | AP | precision at trailer length | lift k=0 | lift ±1 | lift ±3 | lift ±5 |
|---|---|---|---|---|---|---|
| random | 0.038 | 0.043 | 1.13 | 1.10 | 1.10 | 1.11 |
| position only | 0.042 | 0.046 | 1.22 | 1.21 | 1.17 | 1.14 |
| length only | 0.049 | 0.070 | 1.85 | 1.43 | 1.28 | 1.19 |
| CLIP only | 0.064 | 0.105 | 2.77 | 1.96 | 1.60 | 1.45 |
| readable | 0.069 | 0.109 | 2.88 | 1.98 | 1.63 | 1.47 |
| full | 0.076 | 0.122 | 3.22 | 2.15 | 1.71 | 1.54 |

Lift lost when one group is dropped from the full model (precision at trailer length over the
positive rate): CLIP 0.35, editing 0.22, position 0.09, dialogue 0.03, content 0.02, scale 0.00.
SHAP mean |value| by group: CLIP 0.30, editing 0.22, position 0.19, content 0.10, dialogue 0.07,
scale 0.05. Figures: `model_pr.png`, `model_ablation.png`, `model_tolerance.png`.

Read: with the new Scarface trailer, exact-shot lifts moved by at most 0.06 (position only); same picture as below.

**Clustering** [`cluster_report.json`]

| features | k | silhouette | bootstrap ARI | genre NMI (null 95%) | decade NMI (null 95%) |
|---|---|---|---|---|---|
| all | 2 | 0.105 | 0.88 | 0.069 (0.022) | 0.024 (0.022) |
| pacing | 2 | 0.312 | 0.92 | 0.020 (0.026) | 0.079 (0.021) |
| audio | 2 | 0.260 | 0.92 | 0.017 (0.025) | 0.013 (0.022) |
| story | 3 | 0.243 | 0.91 | 0.043 (0.033) | 0.041 (0.033) |
| dialogue | 3 | 0.283 | 0.89 | 0.103 (0.033) | 0.023 (0.032) |
| visual | 2 | 0.232 | 0.94 | 0.051 (0.024) | 0.024 (0.021) |
| speech (new) | 8 | 0.291 | 0.79 | 0.072 (0.069) | 0.079 (0.061) |

HDBSCAN: 2 clusters on dialogue (65% noise) and speech (45% noise), none elsewhere.

Read: the speech group picks k = 8, the top of the search range, with silhouette almost flat
(0.27 to 0.29 for k = 2 to 8), so the k isn't meaningful. It follows decade (0.079 vs 0.061) more
than genre (0.072 vs 0.069). Adding it to "all" (56 features) leaves all clusters as weak as before.

## 2026-10-28: label-picked threshold (0.535), logo/credit edges dropped

Same 293 trailers and CLIP ViT-B/32 as the entry below. Two changes: the match threshold now comes
from hand labels, and the RQ1 model and RQ1 page drop film shots in the first and last 1% of each film.

**Alignment vs hand labels** [`alignment_eval.json`, `align_tune.json`]
- 710 usable labeled shots from 10 trailers, one labeler (`gold_ced.json`): 601 with a source shot, 38 same scene, 71 not in film
- when a source shot exists, the aligner's top-1 is right 94% of the time

| setting | threshold | precision | recall | F1 | precision within ±3 shots |
|---|---|---|---|---|---|
| raw, impostor 5% cutoff (old) | 0.74 | 0.903 | 0.601 | 0.721 | 0.908 |
| raw, best F1 (now used) | 0.535 | 0.854 | 0.905 | 0.879 | 0.862 |
| smoothed, best F1 (lam 0.02, tau 30) | 0.53 | 0.819 | 0.875 | 0.846 | 0.830 |

The lowest threshold with precision at least 0.9 is 0.74 (recall 0.60). `label_eval` sweeps in steps
of 0.005 and `align_tune` in steps of 0.01, so the raw best sits at 0.535 and 0.54 with the same scores.
Smoothing is below raw at its best setting, so it isn't used.

Error breakdown at 0.535 (measured in-session from the labels, not in a committed file): of 601
shots with a source, 544 found, 36 matched to the wrong film shot, 11 right but below the cutoff,
5 wrongly masked as blank. For the 36 wrong ones the true shot is usually rank 2, and only 5 are
within ±3 shots, so these are look-alike shots elsewhere in the film, not neighbors. 37 of 38
"same scene" and 27 of 71 "not in film" shots still get matched.

**Alignment** [`summary.json`, `alignment_threshold.json`, alignment CSVs]
- 22,031 trailer shots, 1.8% blank
- threshold 0.535, `source: manual`; 77% of impostor scores (64,875) clear it, so the impostor null no longer bounds false matches against other films
- 91% of trailer shots matched; per trailer median 91%, IQR 87% to 95%
- no trailer under 15% matched; lowest is *A Few Good Men* (tt0104257) at 42%. Scarface (tt0086250) went from 0% to 92%, with no shot above 0.74

**Story sampling** [`summary.json`]
- 33% of matched shots come from the film's first quarter, 18% from the last quarter
- median trailer takes 17% of its matched shots from the final act

**RQ1 table** [`model_report.json`]
- 464,373 film shots from 293 films after dropping the first and last 1% of each film, 3.8% used in the trailer
- the positive rate rose from 2.5% because more trailer shots match, so compare lifts, not raw AP, with older entries

**RQ1 model** [`model_report.json`]: LightGBM, 5 folds grouped by film, 64 CLIP PCs, default feature groups

| model | AP | AP per film | precision at trailer length | length-adjusted AP |
|---|---|---|---|---|
| random | 0.038 | 0.047 | 0.043 | 0.038 |
| position only | 0.042 | 0.054 | 0.048 | 0.042 |
| length only | 0.048 | 0.059 | 0.069 | 0.040 |
| CLIP only | 0.064 | 0.085 | 0.105 | 0.064 |
| readable | 0.068 | 0.088 | 0.108 | 0.064 |
| full (readable + CLIP) | 0.076 | 0.098 | 0.123 | 0.072 |
| full minus position | 0.072 | 0.093 | 0.118 | 0.068 |
| full minus dialogue | 0.075 | 0.098 | 0.121 | 0.072 |
| full minus scale | 0.075 | 0.098 | 0.121 | 0.072 |
| full minus content | 0.076 | 0.099 | 0.125 | 0.072 |
| full minus editing | 0.070 | 0.091 | 0.114 | 0.068 |
| full minus CLIP | 0.068 | 0.088 | 0.108 | 0.064 |

SHAP mean |value| by group (full model, log-odds): CLIP 0.30, editing 0.22, position 0.19,
content 0.10, dialogue 0.07, scale 0.05. Top single features: `story_pos` 0.15, `shot_len` 0.15,
`visual_change` 0.14, `dlg_rate` 0.05.

Read: full AP is 2.0x random (0.076 vs 0.038); at trailer length about 12 in 100 picks are right.
Dropping CLIP, editing or position costs the most (AP down 0.0077, 0.0062, 0.0040); dropping content
costs nothing. Length-adjusted AP holds up (0.072 vs 0.076).

**Tolerance eval** [`model_eval.json`]: precision and lift at trailer length, per film.

| model | prec k=0 | lift k=0 | prec ±1 | lift ±1 | prec ±3 | lift ±3 | prec ±5 | lift ±5 |
|---|---|---|---|---|---|---|---|---|
| random | 0.043 | 1.13 | 0.108 | 1.11 | 0.212 | 1.10 | 0.300 | 1.11 |
| position only | 0.048 | 1.28 | 0.124 | 1.27 | 0.236 | 1.22 | 0.322 | 1.19 |
| length only | 0.069 | 1.83 | 0.138 | 1.42 | 0.245 | 1.27 | 0.322 | 1.19 |
| CLIP only | 0.105 | 2.78 | 0.190 | 1.95 | 0.309 | 1.60 | 0.394 | 1.46 |
| readable | 0.108 | 2.86 | 0.193 | 1.99 | 0.318 | 1.65 | 0.403 | 1.49 |
| full | 0.123 | 3.26 | 0.211 | 2.17 | 0.335 | 1.74 | 0.422 | 1.56 |

Base rate (share of shots within ±k of a used shot): 0.038, 0.097, 0.193, 0.271.

Read: full lift at the exact shot is 3.26x (3.56x in the entry below). Position only drops the most
(1.82x to 1.28x). Threshold and edge filter changed together here, so this run can't say which one
moved it. Lift still falls as tolerance grows, so misses are still different moments, not neighbors.

**Model variants** [`model_tune.json`]: run before the re-alignment, so at threshold 0.74 (464,373
shots, 2.4% positive), with the edge filter. Same folds for every variant. Lift = precision at trailer
length over the positive rate.

| variant | AP | AP per film | precision at trailer length | lift | length-adjusted AP |
|---|---|---|---|---|---|
| random | 0.024 | 0.033 | 0.027 | 1.12 | 0.025 |
| full | 0.045 | 0.066 | 0.079 | 3.26 | 0.043 |
| full + context | 0.045 | 0.065 | 0.078 | 3.18 | 0.043 |
| full + relative | 0.047 | 0.068 | 0.081 | 3.31 | 0.045 |
| full + context + relative | 0.048 | 0.067 | 0.080 | 3.30 | 0.046 |
| ranker (lambdarank), full + context + relative | 0.041 | 0.064 | 0.077 | 3.14 | 0.040 |
| ranker, slower learning | 0.042 | 0.065 | 0.078 | 3.21 | 0.041 |
| ranker, smaller trees | 0.041 | 0.064 | 0.079 | 3.26 | 0.040 |

Read: every variant is within 0.003 of the plain full model at trailer length (lift 3.14x to
3.31x vs 3.26x). No fold-level spread is saved, so none of these gaps is clearly real; none was adopted. At the same 0.74 threshold, the full model with logo/credit edges kept had 0.088 (entry
below); without them it has 0.079, so part of the old score was logo shots matching logo shots.

**Clustering** [`cluster_report.json`]

| features | k | silhouette | bootstrap ARI | genre NMI (null 95%) | decade NMI (null 95%) |
|---|---|---|---|---|---|
| all | 2 | 0.110 | 0.91 | 0.062 (0.022) | 0.028 (0.022) |
| pacing | 2 | 0.310 | 0.90 | 0.021 (0.025) | 0.078 (0.022) |
| audio | 2 | 0.260 | 0.92 | 0.017 (0.025) | 0.013 (0.022) |
| story | 3 | 0.241 | 0.91 | 0.042 (0.032) | 0.041 (0.035) |
| dialogue | 3 | 0.283 | 0.89 | 0.105 (0.033) | 0.024 (0.031) |
| visual | 2 | 0.231 | 0.94 | 0.051 (0.024) | 0.024 (0.021) |

HDBSCAN finds no clusters (all noise) on every set except dialogue (2 clusters, 65% noise).

Read: still stable and weakly separated. Genre now beats the null for all, story, dialogue and
visual; dialogue (now k = 3) has the largest genre NMI so far, 0.105. Story and dialogue features
are computed over matched shots, so they move with the threshold. Pacing still follows decade.

## 2026-10-28: full run, 293 trailers, CLIP ViT-B/32

**Corpus** [`summary.json`, `trailer_status.csv`, `trailer_recovery.csv`]
- 293 of 293 core films have a trailer: 244 MovieNet links, 49 search replacements for dead links
- recovery tried 55 candidates for the 49 films; accepted ones match 31% to 82% of shots (median 59%); lowest are *Basic* 31%, *Dogma* 33%, *Serenity* 34%
- median trailer 134 s, 76 shots, 1.21 s per shot

**Alignment** [`summary.json`, `alignment_threshold.json`]
- 22,031 trailer shots, 1.8% blank
- threshold 0.740 at 5% false-match rate (64,875 impostor scores)
- 56% of trailer shots matched; per trailer median 59%, IQR 42% to 69% [alignment CSVs]
- 15 trailers under 15% matched, all original MovieNet links; Scarface (tt0086250) still at 0% [alignment CSVs]

**Story sampling** [`summary.json`]
- 34% of matched shots come from the film's first quarter, 16% from the last quarter
- median trailer takes 15% of its matched shots from the final act

**RQ1 table** [`model_report.json`, `film_shots.parquet`]
- 466,430 film shots from 293 films, 2.5% used in the trailer
- in-trailer film shots are longer on average: 6.4 s vs 4.6 s

**RQ1 model** [`model_report.json`]: LightGBM, 5 folds grouped by film, 64 CLIP PCs

| model | AP | AP per film | precision at trailer length | length-adjusted AP |
|---|---|---|---|---|
| random | 0.024 | 0.032 | 0.027 | 0.025 |
| position only | 0.028 | 0.042 | 0.045 | 0.028 |
| length only | 0.032 | 0.041 | 0.045 | 0.026 |
| CLIP only | 0.041 | 0.065 | 0.077 | 0.041 |
| readable | 0.045 | 0.067 | 0.083 | 0.041 |
| full (readable + CLIP) | 0.050 | 0.075 | 0.088 | 0.046 |
| full minus position | 0.048 | 0.073 | 0.087 | 0.044 |
| full minus dialogue | 0.050 | 0.074 | 0.090 | 0.046 |
| full minus scale | 0.051 | 0.076 | 0.093 | 0.047 |
| full minus content | 0.049 | 0.072 | 0.086 | 0.045 |
| full minus editing | 0.047 | 0.070 | 0.083 | 0.045 |
| full minus CLIP | 0.045 | 0.067 | 0.083 | 0.041 |

SHAP mean |value| by group (full model, log-odds): CLIP 0.33, position 0.21, editing 0.18,
content 0.10, dialogue 0.07, scale 0.05. Top single features: `story_pos` 0.16, `shot_len` 0.16,
`dlg_rate` 0.06.

Read: the full model ranks in-trailer shots about 2x better than random (AP 0.050 vs 0.024; 3.3x at
trailer length), but in absolute terms the signal is weak: at the trailer's own shot count, about 9
in 100 picks are right. Readable features get most of the way (0.045 vs 0.050). Dropping CLIP,
editing or position costs the most (AP down 0.0052, 0.0034, 0.0025); dropping dialogue or content
barely matters, and dropping scale slightly helps. Length-adjusted AP holds up (0.046 vs 0.050), and
length alone falls to random once length is controlled (0.026), so the gain is not just "long shots
get sampled". Neighbor-shot alignment errors don't explain the ceiling (see the tolerance eval below).

**Tolerance eval** [`model_eval.json`]: same out-of-fold predictions, a pick counts if a used shot is
within ±k film shots; random gets the same tolerance. Precision and lift are at trailer length, per film.

| model | prec k=0 | lift k=0 | prec ±1 | lift ±1 | prec ±3 | lift ±3 | prec ±5 | lift ±5 |
|---|---|---|---|---|---|---|---|---|
| random | 0.027 | 1.09 | 0.073 | 1.15 | 0.141 | 1.09 | 0.199 | 1.08 |
| position only | 0.045 | 1.82 | 0.107 | 1.68 | 0.196 | 1.53 | 0.260 | 1.42 |
| CLIP only | 0.077 | 3.11 | 0.131 | 2.05 | 0.212 | 1.65 | 0.275 | 1.50 |
| readable | 0.083 | 3.35 | 0.145 | 2.27 | 0.235 | 1.83 | 0.305 | 1.66 |
| full | 0.088 | 3.56 | 0.154 | 2.41 | 0.246 | 1.92 | 0.312 | 1.70 |

Base rate (share of shots within ±k of a used shot): 0.025, 0.064, 0.129, 0.184.

Read: lift is highest at the exact shot (full 3.6x) and falls as tolerance grows (about 1.9x at ±3),
so the misses are different moments, not neighboring shots. Position only has decent precision but
very low recall at ±3 (0.072 vs 0.167 for random, 0.236 for full) because it concentrates its picks in
one stretch of the film.

**Clustering** [`cluster_report.json`]

| features | k | silhouette | bootstrap ARI | genre NMI (null 95%) | decade NMI (null 95%) |
|---|---|---|---|---|---|
| all | 2 | 0.109 | 0.92 | 0.056 (0.022) | 0.027 (0.023) |
| pacing | 2 | 0.310 | 0.90 | 0.021 (0.025) | 0.078 (0.022) |
| audio | 2 | 0.260 | 0.92 | 0.017 (0.025) | 0.013 (0.022) |
| story | 3 | 0.235 | 0.76 | 0.037 (0.037) | 0.043 (0.036) |
| dialogue | 2 | 0.282 | 0.88 | 0.015 (0.025) | 0.018 (0.022) |
| visual | 2 | 0.231 | 0.94 | 0.051 (0.024) | 0.024 (0.021) |

HDBSCAN finds no clusters (all noise) on every set except dialogue (2 clusters, 51% noise).

Read: same picture as on 244. Stable but weakly separated. Genre beats the null only for all
features and visual (no shuffle out of 200 as high), and the NMI is small. Pacing clusters follow decade most clearly.

## 2026-10-28: full run, 244 trailers, CLIP ViT-B/32

**Corpus** [`summary.json`]
- 293 core films, 244 trailers downloadable (49 not: 43 unavailable, 6 other errors incl. 2 age-gated; recovery in progress) [`trailer_status.csv`]
- median trailer 132 s, 74.5 shots, 1.21 s per shot

**Alignment** [`summary.json`, `alignment_threshold.json`]
- 17,929 trailer shots, 1.8% blank
- threshold 0.741 at 5% false-match rate (52,806 impostor scores)
- 54% of trailer shots matched; per trailer median 58%, IQR 39% to 68% [alignment CSVs]
- 15 trailers under 15% matched; Scarface (tt0086250) at 0% [alignment CSVs]

**Story sampling** [`summary.json`]
- 34% of matched shots come from the film's first quarter, 16% from the last quarter
- median trailer takes 14% of its matched shots from the final act

**RQ1 table** [`film_shots.parquet`]
- 389,758 film shots from 244 films, 2.3% used in the trailer
- in-trailer film shots are longer on average: 6.4 s vs 4.6 s

**RQ1 model** [`model_report.json`]
- not run on this set

**Clustering** [`cluster_report.json`]

| features | k | silhouette | bootstrap ARI | genre NMI (null 95%) | decade NMI (null 95%) |
|---|---|---|---|---|---|
| all | 2 | 0.111 | 0.91 | 0.051 (0.027) | 0.026 (0.027) |
| pacing | 2 | 0.301 | 0.92 | 0.027 (0.027) | 0.070 (0.026) |
| audio | 2 | 0.279 | 0.87 | 0.026 (0.031) | 0.014 (0.027) |
| story | 3 | 0.243 | 0.78 | 0.042 (0.042) | 0.051 (0.037) |
| dialogue | 2 | 0.289 | 0.88 | 0.016 (0.027) | 0.014 (0.027) |
| visual | 2 | 0.232 | 0.93 | 0.041 (0.025) | 0.025 (0.027) |

HDBSCAN finds no clusters (all noise) on every set except dialogue (2 clusters, 55% noise).

Read: stable but weakly separated. Genre agreement is small even where it beats the null. Pacing
clusters follow decade (newer trailers cut faster).

## 2026-10-27: first run, 35 trailers

- 56% of trailer shots matched; threshold 0.749
- median trailer 134 s, 47 shots, 1.68 s per shot (older films were overrepresented)
- in-trailer film shots longer on average: 8.2 s vs 6.6 s
- clusters on 35 trailers: ARI 0.62 to 0.94; only all-features and pacing beat the genre null (p 0.015 and 0.01), by a small margin
