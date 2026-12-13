# End-of-film spike: hand-label check

The pick rate of film shots (share with `in_trailer=1`) falls from 1.47x the average at the start of a film to about 0.73x at 85 to 95%, then jumps to 1.13x in the last twentieth (95 to 99%). This check asks how much of that jump is real ending scenes and how much is credits, title cards and black frames.

## Method

- Analysis range: `story_pos` in [0.01, 0.99], 20 equal bins, 1,568,613 shots in 1,080 films. Overall pick rate 0.0460.
- Five stratified random samples, seed 20261212, at most 2 shots per film per sample (the cap barely binds: 134 to 254 films per sample). Sampled ids are in `data/features/end_spike_samples.csv`.
  - S1: 300 used shots, 95 to 99%
  - S2: 300 shots, used or not, 95 to 99% (the denominator)
  - S3: 150 used shots, 85 to 95%
  - S4: 150 used shots, 40 to 60%
  - S5: 150 shots, used or not, 85 to 95%
- Labeling: the 1,041 unique shots were shuffled together and shown on numbered contact sheets (middle keyframe, 300 px tiles) with no sample, trailer or CLIP information, so the labeler could not tell which sample a tile came from. 43 unclear tiles (mostly dark or blurred) were looked at again with all three keyframes plus a contrast-boosted copy.
- Labels:
  - scene: a real film shot, including dark or blurred ones and shots with a single name or caption overlaid ("Starring Cary Elwes", "TOM CRUISE" over the action)
  - credits: crew or cast lists, crawls, and multi-line credit blocks, including blocks laid over footage or beside a still
  - title: the film's title, a studio or production card, or a single billing card on a plain or graphic background ("Directed by", "A Warner Bros. Pictures presentation")
  - black: black or blank with nothing identifiable
  - unsure
- Labels: `data/features/end_spike_labels.csv`. Script: `src/trailercut/end_spike_check.py` (`sample`, `sheets --out DIR`, `analyze`). Numbers below come from `analyze` and are saved in `data/features/end_spike_check.json`.
- Intervals: Wilson 95% for label shares. For rates, a film-level bootstrap (2,000 resamples) over the full data for the bin rate and over films within each sample for the scene share.

## Label shares

| Sample | n | scene | credits | title | black | unsure |
|---|---|---|---|---|---|---|
| S1 used, 95 to 99% | 300 | 55.3% [49.7, 60.9] | 32.7% [27.6, 38.2] | 7.0% [4.6, 10.5] | 5.0% [3.1, 8.1] | 0 |
| S2 all, 95 to 99% | 300 | 83.3% [78.7, 87.1] | 13.3% [9.9, 17.6] | 2.3% [1.1, 4.7] | 0.7% [0.2, 2.4] | 0.3% |
| S3 used, 85 to 95% | 150 | 98.7% [95.3, 99.6] | 0 [0, 2.5] | 0.7% | 0.7% | 0 |
| S4 used, 40 to 60% | 150 | 99.3% [96.3, 99.9] | 0 [0, 2.5] | 0 | 0 | 0.7% |
| S5 all, 85 to 95% | 150 | 100% [97.5, 100] | 0 | 0 | 0 | 0 |

So 45% of the used shots in the last twentieth are credits, cards or black, against 17% of all shots there. Before 95% the non-scene share is about 1% or less.

## Pick rate by position (full data, vs the 0.0460 average)

| bin | 0-5 | 5-10 | 10-15 | 15-20 | 20-25 | 25-30 | 30-35 | 35-40 | 40-45 | 45-50 |
|---|---|---|---|---|---|---|---|---|---|---|
| rate | 1.47 | 1.25 | 1.26 | 1.21 | 1.20 | 1.15 | 1.11 | 1.02 | 1.01 | 0.91 |

| bin | 50-55 | 55-60 | 60-65 | 65-70 | 70-75 | 75-80 | 80-85 | 85-90 | 90-95 | 95-99 |
|---|---|---|---|---|---|---|---|---|---|---|
| rate | 0.95 | 0.93 | 0.84 | 0.89 | 0.86 | 0.81 | 0.80 | 0.74 | 0.73 | 1.13 |

## Corrected rates (scene shots only)

Scene pick rate in a range = raw rate x (scene share of used shots) / (scene share of all shots).

| | raw rate | scene-only rate |
|---|---|---|
| 85 to 95% | 0.74x [0.71, 0.77] | 0.73x [0.70, 0.76] (S3 / S5) |
| 95 to 99% | 1.13x [1.03, 1.25] | 0.75x [0.65, 0.88] (S1 / S2) |
| last bin vs 85 to 95%, scene only | | 1.04 [0.89, 1.21] |

The same split gives the non-scene shots in the last twentieth a pick rate of about 3.0x average (1.13 x 0.447 / 0.167).

## CLIP text-card proxy

Proxy: `c_text_card >= 0.240` (95th percentile). Target: credits or title. Over the 1,039 labeled unique shots (unsure dropped):

- precision 62% [55, 68] (133 of 216 flagged)
- recall 83% [76, 88] (133 of 161)
- in S1 it flags 44% of shots, close to the true 45% non-scene share, but it gets there by catching 7 of 15 black frames and flagging 24 real scenes while missing 19 credit or title shots
- false alarms on real scenes: 14% in S1, 9% in S2, 10% in S3, 5% in S4

The proxy is fine as a rough count but too noisy to remove card shots one by one. Its earlier correction (last bin 0.83x) also left the denominator alone, so it understated the effect.

## Conclusion

The end spike is a credits artifact. Of the used shots in the last twentieth, 45% are credits, title cards or black frames, and those shots are picked at about 3x the average rate, most likely because trailer billing blocks and title cards match the film's end credits. Restricted to real scenes, the last twentieth is picked at 0.75x average, the same as the 0.73x at 85 to 95% (ratio 1.04, 95% interval 0.89 to 1.21), so the decline through the film simply continues to the end with no real rise.
