# TODO

Move items to **Done** with the date when finished. Step-by-step detail for the
current block lives in `plan.md`.

## Now

- [ ] Spoiler redo (design.md, Model judges; the first video judge failed its checks, results.md 2026-12-05): measure how much story a trailer reveals (not harm), severity L0 to L3 and exposure E0 to E3 per plot point, spoiler = L2+ and E2+, E1 reported as "teased"
  - [ ] Tooling is local only, not committed yet: `spoiler_eval.py` (pilot, controls, scorer), `spoiler_label.py` (labeling page, kept for the audit), `spoiler_place.py` (timeline arm), `spoiler_video.py` (video arm), `hpc/spoiler_*.sbatch`, `hpc/setup_vllm.sbatch`, `data/features/spoiler_pilot.json`
  - [ ] Fully automated first, no human gold set up front: the controls with pass bars (decoy points from another film <5% yes, mismatched film and trailer <5%, pieces with no film footage <10%), agreement between arms, the timeline arm against MovieNet's paragraph timings; then a hand spot-check of a sample by us, written up for review
  - [ ] Main arm: Qwen3.6-35B-A3B in vLLM with the Whisper transcript and matched stills. Cluster: copy the local files up, `setup_vllm.sbatch` once, a 3-trailer test, then the 100-trailer pilot; a no-transcript ablation
  - [ ] Timeline arm (`spoiler_place`): only meaningful if its payoff spans are narrow; at baseline widths 98% of trailers come out spoiling and randomly shifted spans still give 64% "shown"
  - [ ] Gemini Flash sense check, parked: free only with an AI Studio key in a project with no billing (check "Free" under Billing Tier), about 20 requests a day on 3.8 Flash; OpenRouter has no free Gemini Flash (about $2 per 100 trailers)
  - [ ] Decoys from another film carry other character names, so a model can reject them from text alone; the mismatch control is the real grounding test. Optional: rename decoy characters to the film's cast
  - [ ] Spoiler predictor: train on the judge's per-trailer score (share of L2+ points shown or stated) with trailer features (the 61 cluster features, footage position, dialogue, video-model labels, genre, decade) and pretrained embeddings (CLIP frames, audio, transcript text); compare model families and feature sets with grouped CV; report the comparison table
  - [ ] If it passes, turn `SPOILER_JUDGE_ON` back on in `rq1_export` and `viewer_export` (or wire the new output in its place)
- [ ] Model retrain is optional: the 20 recovered films have dialogue features now (film_shots dlg_* for 29,537 shots), but the model and its numbers were not retrained (more accurate, not expected to be better)
- [ ] tt1615147 (Margin Call): its recovered subtitles are from another release and drift about 4% against the picture (+45 s at 5 min, +216 s at 72 min), so its dialogue timing and sync_rate are off; rescale or drop
- [ ] `cluster.py` keep_numbering skips a number when k grows past the old numbering (0, 1, 3) and print_cluster_profiles crashes; doesn't hit at k = 2
- [ ] Findings: the Star Power subtitle has "0.7x for non-leads" as fixed text; fill it from `stars.rows` so a rerun can't leave it stale
- [ ] Trailer View: pictures capped at 32% of the screen height so the page fits one screen; 16:9 trailers don't fill the card width
- [ ] Pin the 0.515 cutoff before any future `align` rerun: with both labelers' files, `run_all.sh align` re-picks 0.46

- [ ] Match classifier: instead of the single 0.515 cutoff, decide matched / not matched with a small model trained on the hand labels (logistic regression on match score, margin between the best and second-best film shot, shot length, blankness, ...), cross-validated grouped by trailer. Aimed at the main error, right film but wrong shot, which the cutoff can't separate

**Clustering and Overview**
- [ ] Estee to confirm TrailerScope's changes (her page): Kept/Removed control dropped, genre from IMDb genres, the style profile, styles renamed to one word or term each (Light-hearted / Intense, Slow-cut / Fast-cut, Dynamic / Loud, Setup-heavy / Climax-heavy, Grounded / Action-heavy, Sparse / Dialogue-heavy), the Dialogue group now 8 features (silhouette 0.18), All on 61 features, controls "UMAP on" (All features / This group only) and "Feature group" with "?" notes, the "How to use" popover, and the feature list under the legend (`scopeFeatures.js`)
- [ ] Genre check (style from genre tags and decade, AUC; results.md 2026-12-03) is in-session only: commit it as a script with a JSON output so the numbers have a source, and rerun it on the current All labels (it ran before the talk rerun and the 2026-12-06 refit)
- [ ] Genre measure scan (about 100 trailer measures ranked by Kruskal-Wallis effect size across genres) and its decade adjustment are in-session only: save them as a script with a JSON output, like the genre check
- [ ] `cluster.py` still uses `primary_genre` (alphabetical first) for genre NMI, residualizing, profiles and plots: switch to all genre flags, or drop the residual run

- [ ] Metric checks of 2026-12-04 (one-to-one vs any-trailer-shot tolerance at ±1/±2/±4, length-scaled and time windows, precision at 10 picks, spreading the model's picks; `related_work.md` section 4, results.md 2026-12-04) are in-session only: save them as a script with a JSON output so the numbers have a source
- [ ] Human-ceiling test: a person picks K shots from a film's contact sheet without seeing the trailer, scored like the model; checks whether near-interchangeable shots cap exact match (results.md 2026-12-04)

**Features we could add** (results.md 2026-12-04)
- [ ] Quotability from subtitle text (film audio isn't in MovieNet; dialogue is covered by subtitles)
- [ ] Spoiler awareness as a model feature, once the spoiler redo passes its checks (the shot-based `plot_paras` levels cover 297 films only)
- [ ] Scene-level metric from MovieNet scene boundaries (318 films)

- [ ] Findings: decide where the "Star Power" card sits, and whether to flip "anyone on screen" (0.71x) into "no one on screen" so the row reads as what gets picked more
- [ ] Review `ideas_whimsy.md` (small delights for the site; 1 to 3 are cheap and 1 is also a bug fix) and pick which to build before the demo
- [ ] Eye check of the new films' trailers: they have been checked by alignment only (`limitations.md`)

- [ ] Final writeup: results and discussion, figures picked and annotated, RQ2 section; methods draft in `notes/`. Check the film-theory references in `notes/narrative_notes.md` before citing them
- [ ] Course guidelines, open items (`course_learnings.md`): projector check; a small user evaluation (3 to 5 people); report figures and contributions per the paper-writing lab

## Next (Nov 17 to Dec 1)

- [ ] Whisper large-v3 transcripts on the cluster (`hpc/asr.sbatch`; needs the trailer audio copied up); compare dialogue matching with Whisper small
- [ ] Pick case studies from `case_studies.json` (after the rerun) plus cluster extremes

## Later (Dec 1 to 15)

- [ ] Final ablations and evaluation tables
- [ ] Report and presentation

## Maybe

- Letterboxd list as a filter for case studies
- Film mode in `trailer_prep` for user-owned films outside MovieNet

## Dropped

- Fusing dialogue into shot matching: a found line is within 30 s of the hand-labeled source shot only 59% of the time (93 shots), well below the picture matcher's precision

- Keypoint verification of CLIP's top 5: copy detection (SSCD) already showed stricter visual matching doesn't help with 3 keyframes per film shot
- Temporal smoothing of the alignment: lower F1 than raw matching on the labels
- Automatic synopsis-to-shot alignment for the extra films with a written synopsis: time position already covers what `synopsis_pos` adds to RQ1
- ViT-H/14 for alignment (backbone trial, 9 labeled films): best F1 0.672 vs 0.893 for B/32, top-1 0.70 vs 0.94; B/32 stays
- L/14 and DINOv2 for alignment, and every backbone with the blank filter off: F1 0.67 to 0.70, B/32 stays
- Qwen2.5-VL on top of CLIP (listwise, then pairwise 7B and 32B): top-1 about 0.70 vs 0.94, blend weight 0
- Title-card filter (weak card matches count only at the impostor cutoff): on the labels it threw out 19 right matches to drop 9 bad ones
- Local trailer files in the Trailer View: YouTube is the video source (also makes the Safari transcode moot)
- Split review refinement (a second, 100-shot review to tune the split pass): the first review (77% real cuts, flat across cutoffs) already justified applying every proposal
- The last 18 MovieNet films without a trailer: 13 had candidates (43 downloads) that all failed the match check, 5 have none left; mostly obscure or TV titles
- Bulk trailer swaps in one `recover --ids` run: blocked by YouTube's bot check; replaced by the three-step `swap`

## Done

- 2026-12-06: Inception's trailer swapped by hand to the main trailer (YouTube YoHD9XEInc0, 2:23; the old one had burned-in Hungarian subtitles): shots, CLIP, alignment, transcript, dialogue matching, sync, sound tags, labels, page data and player box rerun for it alone, the model not retrained; its picture and music moods wait on a one-trailer craft judge run; its TrailerScope features and dot are still the old teaser's until the next refit; its old resplit and split log lines describe the old trailer
- 2026-12-06: TrailerScope refit on all maps (All on 61 features, Dialogue on 8 transcript features, k = 2 everywhere by silhouette; results.md), `feature_groups.json`, controls "UMAP on" and "Feature group", "How to use" popover, one-word style names; feature appendix `features.html`; Findings genre card (cuts per minute and music mood for 8 genres, `genres.card`, mood colors as `--mood-*` tokens) replaces the heatmap and the shape charts, decades swap "trailer shots found in the film" for first-quarter share, Star Power card; Trailer View Sound & Dialogue as four lanes (loudness, picture mood, music mood, dialogue mood; role lane and clash marks dropped); the `proto-judge.html` drafts rejected and deleted; About pipeline ends in one stacked bar per table, model names Shot-matching and Shot-selection Model, settings lists and the Label block removed; home card copy and art; UTF-16 and MicroDVD subtitles read (`movienet_io.subtitles`)
- 2026-12-05: spoiler judge run checked against matched footage and kept off the site (`SPOILER_JUDGE_ON = False`; parser reads tuple lists, unparsed 3,046 to 258 of 4,060 pieces; results.md); craft and av rerun for the 16 swapped trailers (`CRAFT_STALE` empty); Findings: decades back to 8 line charts with "trailer shots found in the film", Across genres as a 15-genre heatmap plus the shape of a trailer and conflict in the middle by genre, model chart headline from 5-fold CV with the locked test as a note and a reference line at about 18% (`rq1_export --only-models`); Trailer View fits one screen on desktop, picks nudge, Model Picks brush lets phones scroll; home wheel controller rewrite, film strip funnel on the About card, hero intro at 1.25x; About page rewrite; TrailerScope map labels and "How to read the map"; hidden `proto-judge.html`
- 2026-12-04: 16 foreign-market or multi-trailer uploads swapped for clean studio trailers and the pipeline rerun (locked test 14.5%, 2.83x); stars experiment: no gain, not added to the model; tolerance rules checked against random (all in results.md 2026-12-04); Trailer View "Trailer vs Model Picks" tab, Findings "Across genres" and "Does star power matter?" cards (`viz_design.md`)
- 2026-12-03: Trailer View player fits the picture: `player_box` (video shape from ffprobe, picture box from the thumbnail sheet; 1,080 trailers, 497 with bars baked in) and `site_build` puts it in the page data as `player`, so baked-in bars are clipped instead of boxed again; sound button is a speaker (muted: waves go, a cross draws in) with its own on/off state; header shot-count sentence dropped
- 2026-12-03: `dlg_words_per_shot` is NaN without usable subtitles (293 trailers; was 0, which pushed them toward Quiet); talk map from the trailer's audio only (`speech_share`, `words_per_min`): Talky 668 / Quiet 412, silhouette 0.484, stability 0.98; All: Intense 611 / Light-hearted 469 (95.7% unchanged). TrailerScope: Color: Genre is one option (legend of 11 genres, click one to turn its films blue), one profile for style, decade and genre clicks, "Where these trailers land" as one one card per map in a fixed-order row (thin split bar, tick = all trailers, leaning style vs all), share bars' y axis closer for small shares
- 2026-12-03: `cluster.py` `MAPS`/`FIXED_K`: one talk map (Dialogue density, Talky 633 / Quiet 447 on 3 features, k = 2) replaces the dialogue (k = 8) and speech (k = 5) maps; TrailerScope Features menu and profile follow; genre menus, Color menu and genre bars show the 11 biggest genres (Drama 679 down to Horror 110); Reset returns to Fixed and the menus match the page on load; "Archetype Split" renamed "Styles"; Findings model bars back to blue
- 2026-12-03: same nav on every page (Findings, TrailerScope, About; current page bold) and a favicon; TrailerScope: Kept/Removed control dropped (always the trailers' own features), genre from every IMDb genre (menu with counts, highlight, all 21 in a style's genre bars, all genres in tooltip and panel), Color: Genre dropped, All styles renamed Intense / Light-hearted; genre check logged (results.md)
- 2026-12-02: audit and swap review verdicts in; 25 trailers swapped (every candidate checked by contact sheet and matched pairs, 9 bad ones rejected for hand picks); Payback: Straight Up and Be There or Be Square dropped (`data/ids/dropped.csv`), High School Musical and Day of the Dead kept; full rerun on 1,080 films with the locked test pinned to the same 217; second labeler's labels in (`gold_anonymous.json`, 6 trailers shared, kappa 0.81); swap backups retired on accept
- 2026-12-02: landing model chart shows the share of picks that made the trailer (held-out films; position test on the same films); "how unusual" panel dropped; Trailer View header line with the model's result on the film, opens on the first trailer shot found in the film, Sound & Dialogue legend; TrailerScope styles renamed (Action-heavy / Calmer, Fast-cut / Slow-cut), genre/decade control back (default Kept), a style's profile in plain numbers with decade and genre shares; `av_judge` prompt v2 and `--dry`
- 2026-12-01: viz pages split into `viz/js/` and `viz/styles/` (`site_build` copies both); theme button on every page; Trailer View charts in four tabs with a stat row in the header; TrailerScope "Map" control (Fixed / Remap by feature), Cmd/Ctrl+click multi-select, 5 most similar trailers for one selected, genre/decade control hidden; landing page "where in the film" on a fixed 0.4x to 2.5x log axis
- 2026-11-12: `case_studies` rerun on current data (Moonstruck and Ferris Bueller no longer top the order lists; their old trailers were scene clips)
- 2026-11-12: IMDb mapping for all 1,100 MovieNet films (`imdb_meta.csv` with `title_type`; 26 cut-off titles fixed)

- 2026-11-12: public site live at https://what-makes-the-cut.pages.dev (Cloudflare Pages; `site_build`: trailers from YouTube, one thumbnail sheet per trailer and per film, all 1,082 trailers)
- 2026-11-12: Hugging Face dataset updated (titles and years fixed, `imdb_current`, A Walk to Remember's length 111 s to 81 s)
- 2026-11-11: Trailer View: YouTube is the video source (`ytmedia.js`, captions from the transcript), small frames with full-width reasons and a one-line top reason, order chart on the timeline's time scale, Sound vs picture panel dropped, "Compared with all trailers" panel, keyboard works with the YouTube player, no separator dots
- 2026-11-11: film metadata checked against IMDb (`data/ids/imdb_meta.csv`): 22 cut-off titles and their years fixed, every film has a year, 175 films gained IMDb's current genres, Force Majeure's live id
- 2026-11-11: RQ2 on all 1,082 films with every genre a film has as a control (k = 2, stability 0.92); cluster numbering kept from the previous run; the RQ2 page filters and lists all genres and links each film to the Trailer View
- 2026-11-11: cluster setup on NYU Torch (`hpc/`: setup as a job, rules in `hpc/README.md`); backbone trial run there
- 2026-11-10: Hugging Face dataset published, public (`lvtwoodpecker/movienet-trailer-match`)
- 2026-11-06: RQ1 on all 1,082 films; lift now relative to the films' mean positive rate (random 1.00x, full 2.75x)

- 2026-11-06: `shap_stability`: top reason stable for 76% of shots across retrained models (chance 16%), top-3 set for 55% (5%)
- 2026-11-06: `error_slices`: lift per genre, decade, film length, trailer size and subtitles, with bootstrap intervals and permutation tests (BH-corrected); `figures/error_slices.png`
- 2026-10-30: Residual clustering: regressed genre and decade out of feature matrix via Ridge regression; metadata NMI dropped to near zero (<= 0.011), while 2-cluster structure and high stability (overall ARI 0.86, visual ARI 0.95) persisted, proving independent structural editing styles (RQ2)
- 2026-10-30: Trailer View redesign: the video clock drives every highlight (clicks seek, no click lock), video and a "now" panel side by side above the timeline, keyboard controls, `?t=` deep links
- 2026-10-30: `release`: dataset card numbers from the pipeline outputs, Hugging Face viewer configs, `check()` (no text columns or file paths, tables agree), `--push USER/NAME`; built locally (1,058 films, 90,750 trailer shots)
- 2026-10-30: swap review page shows all core swaps plus a random sample of new films (`--new`, default 30), weakest matches first
- 2026-10-30: `swap search` appends to the candidate list; with `--set expand` and no `--ids` it searches the new films that ran out of candidates
- 2026-10-30: audit review page (`audit_review.py`, `curate.sh audit-review`); `swap search` uses its verdicts
- 2026-10-30: status-file race fixed: `recover.save` re-reads `trailer_status.csv` and updates only its own films (atomic write); `swap download` skips films already swapped
- 2026-10-30: rebuild for the new films: Whisper, `resplit`, CLIP splits applied on every trailer with proposals (`--max-sim 1.0`), `embed trailer`, align, audio, diagnostics on 968 trailers; then 90 more from the retry (1,058)
- 2026-10-30: new films: 765 of 807 have a trailer (batch apply, then a retry of the 117 rejected: re-judged under the beats-other-films rule and up to 2 more downloads each)
- 2026-10-30: swap retry on 12 core films (12 core swaps in the overnight batch)
- 2026-10-30: split review: 48 verdicts (`labels/split_review_ced.json`), 77% real cuts, flat at about 80% for every `sim` cutoff, so all proposals get applied (`--max-sim 1.0`)
- 2026-10-30: audit `subtitled` hard flag; swap check accepts weak matches that beat 5 random other films (`beats_others` 0.45); `swap apply --batch --retry`; swap search asks for 20 results; `recover` title filter ignores the film's own title and rejects subtitled uploads
- 2026-10-30: `run_all.sh align` reuses the last label cutoff
- 2026-10-29: EBM rerun on the rebuilt core: lift 2.74 vs 2.82 for LightGBM; `rq1_export` rerun
- 2026-10-29: `align_diagnostics` rerun: language split covers all 293 trailers; 3.4% of 24,188 trailer shots below the film floor
- 2026-10-29: second split pass with CLIP (`resplit_clip.py`, `curate.sh split-*`): propose, review page, report, apply; `resplit.rewrite` takes any number of cuts per shot

- 2026-10-29: new-film trailer downloads: a pick for all 798 new films (`expand_downloads.csv`), with a wider re-search (20 results) for Rio Bravo and The Theory of Everything
- 2026-10-29: release table trimmed to the link in use and its match quality (`trailers.csv`); swap history stays in `data/ids/`
- 2026-10-29: swap review page (`swap_review.py`, `curate.sh swap-review`) replaces the contact sheets
- 2026-10-29: core rebuild after the 77 swaps and the re-split: cutoff 0.515 from 639 labels (P 0.87, R 0.92), full lift 3.15x (`results.md`)
- 2026-10-29: re-split of the core trailers: 1,225 shots split in 242 of 259 checked trailers (`resplit_log.csv`)
- 2026-10-29: `run_all.sh` is a menu (no arguments lists the stages); `rq2` and `ebm` opt-in; `figures` in `rq1`; the Trailer View computes its own audio/cut curves
- 2026-10-29: RQ1 page: "Effect of each feature" section with the 6 most important EBM curves

- 2026-10-29: film list switched to all 1,100 films (`paths.IDS`, `TRAILERCUT_FILMS`); funnel figure counts MovieNet links and working trailers
- 2026-10-29: `release` builder for the dataset (`data/release/`, local): links, shots, alignments, sync, anonymized hand labels, dataset card
- 2026-10-29: `swap apply --batch`, `swap sheet`, `curate.sh` passes `--set`; trailers, recover, swap prepare and apply save after every film and resume
- 2026-10-29: labels only count for the trailer that was labeled (`labels/label_trailers.csv`); Miami Vice's 71 labels dropped after its swap (641 left, 639 usable: 2 are "unsure")
- 2026-10-29: 77 flagged core trailers swapped for official theatrical ones (6 kept); first-choice trailers picked for 798 new films (349 MovieNet links, 449 search)
- 2026-10-29: docs pass for the staged pipeline, `curate.sh`, EBM, shapes, diagnostics, case finder, audit and swaps
- 2026-10-29: `run_all.sh` split into stages (`data prep align audio rq1 rq2 viz`, opt-in `ebm`); input-changing steps in `scripts/curate.sh`
- 2026-10-29: swap candidates downloaded for 83 of 83 searchable flagged films, one at a time, over a different network after the bot check (`swap_downloads.csv`)
- 2026-10-29: three-step trailer swap (`swap.py` search, download, apply); unavailable candidates marked with the reason; `prepare --set expand` for new films (metadata first)
- 2026-10-29: film list of all 1,100 MovieNet keyframe films, 993 with a trailer link (`films_1100.csv`)
- 2026-10-29: trailer audit with hard and soft flags (`trailer_audit.csv`); stricter `recover` search (official trailers first; dubs, teasers, TV spots, re-releases rejected)
- 2026-10-29: Mulholland Drive's German dub replaced by the official trailer
- 2026-10-29: `recover --min-span 0.2`; four scene clips replaced (Moonstruck, Commando, Ferris Bueller, Phone Booth)
- 2026-10-29: EBM glass-box model (`model_ebm.py`): lift 2.83 vs 2.88 for LightGBM on the same features (before the swaps); `figures/ebm_shapes.png`
- 2026-10-29: shape plots from binned SHAP (`figures/model_shapes.png`)
- 2026-10-29: case finder (`case_studies.py`, `case_studies.json`)
- 2026-10-29: alignment diagnostics (`align_diagnostics.py`): score by label type, match rate by language, likely missed cuts
- 2026-10-29: project update draft refreshed with the final numbers (local, not committed)
- 2026-10-28: docs pass for the sound work, Trailer View player and Scarface replacement
- 2026-10-28: dialogue anchors checked against the hand labels: 59% within 30 s of the labeled shot (`av_sync.json`)
- 2026-10-28: sound vs picture sync rate per trailer (`av_sync.py`, `figures/av_sync.png`): pooled 0.51, median 0.50 over 167 trailers with 3+ lines
- 2026-10-28: trailer speech features (`speech_share`, `words_per_min`, `lines_found`, `sync_rate`) as the RQ2 "speech" group
- 2026-10-28: Trailer View custom player: no native controls, play/pause button, time, CC toggle, drag the strip or sound track to scrub
- 2026-10-28: caption cues split at ~6 s, 12 words or pauses using the word timestamps
- 2026-10-28: `recover --ids`; Scarface's TV spot replaced by an HD trailer (64% of shots match at the impostor cutoff vs 0%)

- 2026-10-28: all 293 trailers transcribed; dialogue alignment: 2,399 of 8,330 speech segments (29%) found in the film, 188 trailers with at least one
- 2026-10-28: Trailer View: playable trailer with timeline following it, one sound track (loudness, film dialogue in violet, one sound link at a time), sound vs picture panel, captions on the video (`.vtt`), terse labels, no act labels
- 2026-10-28: `trailer_asr` (Whisper) and `dialogue_align` (trailer lines to film subtitles)
- 2026-10-28: SSCD copy-detection re-ranking and gate evaluated against the labels (`rerank.py`): worse than or equal to CLIP, not used
- 2026-10-28: model figures for the report: PR curves, ablation, tolerance (`model_figures.py`)
- 2026-10-28: reviewed the 15 low-match trailers and the 3 weakest recovered ones: all the right film (`data/ids/trailer_review.csv`)
- 2026-10-28: `recover` uses the impostor cutoff (`impostor_threshold`), not the label-picked one
- 2026-10-28: RQ1 page `viz/rq1.html` (`rq1_export`): pick-rate lifts across all films with film-bootstrap intervals
- 2026-10-28: model variants evaluated (`model_tune.py`): none beat the plain model
- 2026-10-28: logo/credit shots (first and last 1% of each film) dropped from the RQ1 model and page (`model.EDGE`)
- 2026-10-28: match threshold picked from the hand labels (best F1, 0.535); everything downstream rerun
- 2026-10-28: hand labels for the 10 sampled trailers, one labeler (`labels/gold_ced.json`, 710 usable shots)
- 2026-10-28: model eval with a ±k shot tolerance (`model_eval.py`): neighbor-shot errors don't explain the weak RQ1 score
- 2026-10-28: dead-link recovery: all 49 replaced, 293/293 trailers
- 2026-10-28: RQ1 model (grouped CV, baselines, ablations, out-of-fold SHAP) and first results
- 2026-10-28: D3 Trailer View: cut timeline, movie barcode, shot-to-film links, click to lock, order scatter, grouped SHAP
- 2026-10-28: `align --threshold` for a hand-picked cutoff
- 2026-10-27: Slurm setup for the cluster (`hpc/`)
- 2026-10-27: labeling tool and label evaluation
- 2026-10-27: scraping, shot detection, CLIP embeddings, alignment, initial clustering
