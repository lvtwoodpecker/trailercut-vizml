# Related work

What the literature says about picking trailer shots, how it scores them, and what we could borrow before the demo. "(abstract only)" in the references means we didn't read past the abstract. Numbers for the trailer papers in section 1 were checked against their full texts on 2026-12-04.

## 1. Trailer shot selection and generation

- **Smeaton et al. 2006** is the oldest real attempt: 6 action films, an SVM on 8 audio and motion features (shot length, % speech, % music, motion), scored with **R-Precision**, which is precision at R = the trailer's shot count. That is literally our metric. They report 0.92, but with 6 films, full audio, and a shot counts if any sub-shot of it is in the trailer, so it isn't comparable.
- **CCANet (Wang et al., ECCV 2020)** is the "trailer moments" paper. 150 film and trailer pairs (TMDD), labels from visual matching plus manual checks, S3D video features, no audio. Trained only from trailers as weak labels. Scored with AP: 0.242 "Rank@Global" AP vs 0.151 for a supervised baseline, averaged over 3 genre splits with 5 test films each (Table 1). AP, not precision at trailer length.
- **Papalampidi et al. (TPAMI 2024)** builds a shot graph using screenplays and turning points (story beats), then picks shots unsupervised. Labels: trailer shot matched to film shot if visual similarity > 0.85. Metric: % of 10 picked shots that are in the trailer, 41 test films (Table III). Random 5.61, CCANet 15.1, theirs 16.4 to 17.8. Random 5.61 and GraphTrailer 16.44 are each the best of 10 proposals, so random is flattered. Our precision at 10 picks is 24.3% vs 5.6% for random, on a different dataset.
- **TGT (Argaw et al., CVPR 2024)** treats trailers as sequence to sequence: a transformer encoder over the film's CLIP H/14 shot embeddings, then a decoder that predicts the next trailer shot's embedding, matched back by nearest neighbour. No audio. Trained on 23,304 pairs, with a MovieNet benchmark (989 films). On MovieNet it reports P 49.7, R 44.3, F1 46.8 (random F1 5.28, Table 1). **But the paper never says how a predicted shot is matched to a ground-truth shot** (exact, tolerance, threshold: nothing), and there's no supplement or code to check. Its only relaxation is counting a hit among the top 5 or 10 nearest-neighbour candidates (Table 5: F1 56.1 and 59.6). Code and data aren't public, according to the SSMP authors.
- **IPOT (ACM MM 2024)** and **MMSC (IJCAI 2025)** are music-guided: pick shots to fit the trailer's music bars. IPOT introduced CMTD (208 films, ImageBind features, test set of 8 films) and scores with P@K: the i-th generated shot is paired with the i-th ground-truth shot and counts if |a_i - b_i| <= K-1, so it is order-sensitive. P@1/3/5 = 0.110/0.225/0.306, F1 0.116/0.238/0.324 (Table 2).
- **MMSC** reports F1 at tolerance R = 0/1/2: Test-8 0.139/0.298/0.407, Test-74 0.199/0.299/0.379 (Table 2). TGT reimplemented with trailer length capped at 150: 0.079 and 0.071 (Table 1).
- **SSMP (Zhu et al., CVPR 2026)**: masked-prediction transformer over ImageBind shot features, 500 films. They reimplemented TGT under **exact shot match**: TGT F1 0.115 to 0.160, SSMP 0.16 to 0.24. F1 at R = 0/1/2 (Table 7): Test-8 0.162/0.389/0.631, Test-74 0.237/0.442/0.622, so ±2 shots takes SSMP from 0.16 to 0.63. Table 10's "deviation=3" is the same as Table 7's R=2.
- **BEAT (arXiv 2026)**: newest, music plus agents. Exact shot-set F1 0.193 and 0.233 (best published). SoftF1@K is described only as "linearly decreasing credit" with no written formula, and only reported at K = 5 (0.373 and 0.403, Tables 2 and 8). F1@K is defined but no values are given. Table 7 shows how much a window buys: bar-to-shot R@10 is 0.151 at ±1 vs 0.0072 exact.
- Skipped: TRAILDREAMS (LLM picks scenes, human ratings only), Trailers12K (genre labels, no film side). MovieNet has no trailer benchmark of its own; TGT built one. I couldn't find the original Movie2Trailer paper, only citations.

**Are the numbers comparable to ours?** Partly, and it's good news. We pick k = number of film shots the trailer used, so our precision equals our recall equals our exact F1. Our 15.0% exact F1 (out-of-fold, all 1,082 films, keyframes only, no audio) sits in the same range as the exact-match numbers people report with full video: TGT reimplemented 0.12 to 0.16 (by SSMP) or 0.07 to 0.08 (by MMSC, length capped at 150), MMSC 0.14 to 0.20, SSMP 0.16 to 0.24, BEAT 0.19 to 0.23 (CMTD splits, not MovieNet). TGT's 46.8 on MovieNet is the outlier, with an undefined protocol; don't put it next to ours. Different data, so say "same ballpark", not "we match SOTA".

## 2. Neighbouring tasks

- **Video summarization** (SumMe, TVSum). VASNet (2018) and PGL-SUM (2021) are attention models over a frame sequence; PGL-SUM adds local plus global attention and positional encoding, and its ablation shows positional encoding helps. CLIP-It (NeurIPS 2021) adds language. In the trailer papers they're baselines and lose (CLIP-It exact F1 0.05 to 0.08). Generic "importance" isn't trailerness.
- **Highlight detection and moment retrieval.** Moment-DETR (QVHighlights, NeurIPS 2021) and UMT (CVPR 2022) score clips against a text query, with video (and for UMT audio) features. Built around a query and a clip-level video stream we don't have.
- **Movie scene understanding.** MovieNet (ECCV 2020) and LGSS scene segmentation (CVPR 2020). Useful as structure: scene boundaries could give a "same scene" credit or a scene-level feature.
- **Learning to rank.** LambdaMART (Burges 2010) is the obvious ranking objective. We already tried a lambdarank ranker and it moved precision at trailer length by under 0.003.

## 3. What each family would take on our data

- **Shot-sequence transformer** (TGT encoder / PGL-SUM style). Input: each film as a sequence of ~1,450 shots, each = mean CLIP B/32 of 3 keyframes plus our readable features plus relative position. Output: per-shot trailer probability, BCE loss, maybe TGT-style soft targets (max similarity to any trailer shot) instead of 0/1. Train on 865 films, test on the 217. A 4-layer model should train in under an hour on one L40S (my estimate). Effort about 1 to 1.5 days with the eval hookup. Gain: unknown. Warning: our hand-built context features (novelty, recurrence) and relative ranks added nothing, and reimplemented TGT lands at about our exact F1. Risk: medium, likely ties LightGBM. Feeding its score into LightGBM as one feature is the safe way to use it.
- **Bigger image encoder for prediction only** (CLIP H/14, what TGT uses). H/14 lost for matching, but that's a different job. ~4.7M keyframes; a few GPU hours. Effort half a day. Gain: small, maybe. Risk: low.
- **Turning points from synopsis** (Papalampidi). LLM tags synopsis paragraphs as story beats, mapped to shots through MovieNet's synopsis alignment. Only some films have synopses. Effort 1 to 2 days. Gain: small (their graph method beat CCANet by only 1 to 3 points). Risk: medium.
- **Highlight detection models (Moment-DETR, UMT).** Need clip-level video and a query. Not worth it.
- **Seq2seq trailer generators (TGT decoder, SSMP, BEAT).** They solve ordering and music fit, need 500 to 23K pairs and full video. Out of scope.

## 4. How people score shot selection

- Exact shot-set P/R/F1: TGT (undefined matching), MMSC, SSMP and BEAT (exact).
- Index tolerance: IPOT's P@K (i-th pick vs i-th true shot, within K-1, order-sensitive), MMSC's and SSMP's ±R, BEAT's F1@K (defined, no values) and SoftF1@K (no written formula, K = 5 only). TGT's only relaxation is top-5/10 nearest-neighbour candidates.
- Precision at a budget: Smeaton (R-Precision), Papalampidi (10 shots).
- Ranking: per-film AP (CCANet), mAP and HIT@1 (QVHighlights).
- Summarization: frame F1, which Otani et al. (CVPR 2019) showed random summaries nearly match; LLMVS reports Kendall τ / Spearman ρ instead.
- Content-level: BEAT's Fréchet Shot Distance (are the picks the same *kind* of shot).

Every tolerance in these papers is a fixed shot count; none scales it to film length, and **none reports a random baseline under tolerance**. That matters, because a window raises random almost as much as the model.

**Ours vs published, by metric.** Ours is out of fold on all 1,082 films unless noted. Theirs are from the papers' tables (section 1).

| metric | ours | random (ours) | published |
|---|---|---|---|
| exact shot match at trailer length (precision = recall = F1 for us) | 15.0% (`model_eval.json`); held-out locked test 14.5% | 5.4% | SSMP 0.16 to 0.24, BEAT 0.19 to 0.23, MMSC 0.14 to 0.20, TGT reimplemented by others 0.07 to 0.16. TGT's own 46.8 F1 on MovieNet has an undefined matching protocol (random 5.3) |
| precision at 10 picks per film | 24.3% (in-session) | 5.6% | Papalampidi TPAMI 2024 Table III: 16.4 to 17.8, CCANet 15.1, random 5.61 (random and GraphTrailer are best of 10 proposals) |
| ±1 shot (a pick counts if within 1 shot of any trailer shot) | 26.8% (in-session) | 14.2% | MMSC 0.298 / 0.299 (R=1), SSMP 0.389 / 0.442 |
| ±2 | 35.2% (in-session) | 21.0% | MMSC 0.407 (Test-8) / 0.379 (Test-74); SSMP 0.631 (Test-8) / 0.622 (Test-74), CVPR 2026 Table 7, the highest tolerant number published; IPOT P@3 0.225, F1 0.238 (order-sensitive i-th to i-th pairing, 8 films) |
| ±4 | 47.0% (in-session) | 31.8% | IPOT P@5 0.306, F1 0.324 |
| SoftF1@5 | not computed (BEAT gives no formula) | | BEAT 0.373 / 0.403 |
| per-film AP | 0.121, held-out locked test, full model (`model_heldout.json`) | 0.057 | CCANet 0.242 (Rank@Global, 3 genres, 5 test films per split) |

- No paper reports random under tolerance; ours does, and the window lifts random almost as much as the model.
- Different datasets (CMTD, TMDD, MovieNet) and features: they use full video and some use audio; ours is keyframes only, no film audio. So "same ballpark", not "beats SOTA".
- The "in-session" numbers come from the Trailer View page data, not yet saved as a script (TODO). On that data exact match is 15.3% vs 5.7%, a bit off `model_eval.json`'s 15.0% vs 5.4%.

Other window rules we checked, same page data, model vs random:
- *one-to-one* (each trailer shot can credit only one pick): ±1 22.5% vs 13.5%, ±2 27.3% vs 19.1%, ±3 30.9% vs 23.6%, ±5 36.2% vs 30.8%.
- one-to-one, scaled to film length: ±0.25% / ±0.5% / ±1% of the film's shots 32.5% / 40.5% / 49.8% vs 26.1% / 36.8% / 49.1%.
- one-to-one, time: ±10 s / ±30 s / ±60 s 24.8% / 37.0% / 46.8% vs 19.8% / 35.8% / 47.4%.
- forcing the model's picks apart lowered exact match (15.3% to 11.8% with picks at least 11 shots apart), and the model's picks don't cluster more than the trailer's (27% vs 26% sit within 2 shots of the next pick).

**Conclusion.** Wider or length-scaled windows inflate random as much as the model: at ±1% of the film or ±60 s random catches up completely. So exact match stays the headline. As the literature anchor we report ±1 and ±2 under the any-trailer-shot rule, since that's how the papers count, and always next to random. We dropped the earlier plan to add BEAT's SoftF1@5: it has no written formula, so we can't reproduce it.

## 5. Multimodal LLMs as raters

- **LLMVS (CVPR 2025)**: captions per frame (LLaVA), an LLM scores 0 to 10, but the win comes from training a small head on the LLM's hidden states. Zero-shot LLM scores were weak (TVSum τ 0.05 vs 0.21 trained).
- **TimeChat (CVPR 2024)**: zero-shot video LLMs get HIT@1 15 to 26 on QVHighlights vs 55.6 for supervised Moment-DETR.
- **BEAT** uses Qwen3-VL as critic and as judge; the critic raised the VLM score but cut real F1 (0.233 to 0.215), and they flag the judge agreeing with itself.
- **Judge pitfalls**: MLLM-as-a-Judge (ICML 2024): pairwise matches humans, scoring and ranking don't; hallucination and inconsistency even in GPT-4V. MT-Bench: position, verbosity and self-preference bias. "Is your VLM a reliable judge?": pooling weak judges doesn't help. VideoJudge: text-only judges do worse than ones that see the video.

For us: LLM ratings shouldn't replace our matched labels (those are the ground truth). As **features** they could work: readable tags per shot ("main character close-up", "action peak") from Qwen2.5-VL-7B on the 3 keyframes. 1.57M shots is too many for a week, so only rerank LightGBM's top 100 per film (~108K shots). Extra pitfalls: famous films' iconic frames may be memorized, no film audio (an Omni model buys nothing on the film side), and stochastic outputs. Effort ~2 days, high risk.

## 6. What counts as a spoiler

Background for the spoiler redo (`design.md`, Model judges). Added 2026-12-05.

- **Definition.** Johnson & Rosenbaum 2015: a spoiler is premature, unwanted information about how a story's arc ends. Boyd-Graber et al. 2013 (TV Tropes): important, about the fiction, and not widely known.
- **Do spoilers hurt?** Mixed. Leavitt & Christenfeld 2011 (N = 819): spoiled short stories were enjoyed slightly *more* (d 0.18 to 0.34). Johnson & Rosenbaum 2015 (N = 412): consistently a bit less. Levine, Betzner & Autry 2016: a spoiler before the story lowers enjoyment. Daniel & Katz 2019: spoilers hurt TV episodes but not short stories.
- **Severity.** Johnson, Udvardi, Eden & Rosenbaum 2020: minor spoilers (scares) vs major ones (outcomes, twists), tied to where in the story (act) they fall. Yan & Tsang 2016: outcome spoilers vs process spoilers, and people predict spoilers will hurt more than they do (misforecasting).
- **Labels in spoiler detection.** Wan et al. 2019 (Goodreads): self-reported spoiler tags, no agreement between raters reported. Guo & Ramakrishnan 2010 (IMDb): IMDb's spoiler flags agree with the authors' labels 77% of the time, kappa about 0.28 (our calculation from their numbers). So even humans agree only weakly on what is a spoiler.
- **Trailers.** YouGov 2013 poll (US adults): 49% say trailers show too many of the best scenes, 32% that they give away too much of the plot.
- **Why a reveal could matter.** Zillmann 1991: suspense (we know what may happen and fear it) differs from mystery (we don't know what happened); a spoiler kills mystery more than suspense. Loewenstein 1994: curiosity comes from an information gap, which a reveal closes.

**Takeaways for us.** There is no validated spoiler severity scale, and no study separates a glimpse of a scene from showing its outcome outright (a gap; our exposure levels E1 vs E2 would be the first such split we know of). The effects on enjoyment are small and contested. So we claim how much story a trailer reveals, never that it harms the viewer.

## What we could do in a week

| rank | method | needs | effort | expected gain | risk |
|---|---|---|---|---|---|
| 1 | Literature framing: exact F1 = our precision, next to SSMP/BEAT/Papalampidi | this doc | 1 to 2 h | none to the model, big for the story | low (say "different datasets") |
| 2 | ±1 and ±2 (any trailer shot) next to random, as the literature anchor | eval code | 1 to 2 h (done in-session, needs a script) | second anchor | low |
| 3 | Shot-sequence transformer, its score stacked into LightGBM | CLIP + readable features, 1 GPU | 1 to 1.5 days | unknown, likely small | medium |
| 4 | CLIP H/14 as the CLIP block | GPU, keyframes | half day | small | low |
| 5 | VLM tags on top-100 candidates | Qwen2.5-VL-7B, vLLM, H200 | 2 days | unknown | high |

Honestly, 1 and 2 are the only ones I'd bet the demo on. 3 is the one to try if there's a free day.

## Future work

- Seq2seq generation (TGT/SSMP) to model order, not just selection.
- Trailer-side audio (we have it): music-guided selection like IPOT/BEAT.
- Turning points from synopses or screenplays.
- VLM tags over all shots, compared with human ratings, pairwise not scores.
- A head-to-head on a public benchmark like CMTD.
- Scene-level credit using MovieNet or LGSS scene boundaries.

## References

1. Smeaton, Lehane, O'Connor, Brady, Craig. Automatically Selecting Shots for Action Movie Trailers. ACM MIR 2006. https://www.ismll.uni-hildesheim.de/lehre/semML-09s/script/p231-smeaton.pdf (full text)
2. Wang, Liu, Puri, Metaxas. Learning Trailer Moments in Full-Length Movies with Co-Contrastive Attention. ECCV 2020. https://arxiv.org/abs/2008.08502 (full text)
3. Papalampidi, Keller, Lapata. Finding the Right Moment: Human-Assisted Trailer Creation via Task Composition. IEEE TPAMI 46(1), 2024 (arXiv 2021). https://arxiv.org/abs/2111.08774 (full text)
4. Argaw, Soldan, Pardo, Zhao, Caba Heilbron, Chung, Ghanem. Towards Automated Movie Trailer Generation. CVPR 2024. https://arxiv.org/abs/2404.03477 (full text)
5. Wang, Zhu, Xu, Luo. An Inverse Partial Optimal Transport Framework for Music-guided Movie Trailer Generation. ACM MM 2024. https://arxiv.org/abs/2407.19456 (full text)
6. Zhu, Wang, Xu, Luo. Weakly-Supervised Movie Trailer Generation Driven by Multi-Modal Semantic Consistency. IJCAI 2025. https://www.ijcai.org/proceedings/2025/1137 (full text)
7. Zhu, Xu, Luo. Self-Paced and Self-Corrective Masked Prediction for Movie Trailer Generation. CVPR 2026 (arXiv 2025). https://arxiv.org/abs/2512.04426 (full text)
8. Wang, Wang, Chen, Xu. BEAT: Rhythm-Elastic Alignment for Agentic Music-guided Movie Trailer Generation. arXiv 2026. https://arxiv.org/abs/2605.27067 (full text)
9. Balestri, Cascarano, Degli Esposti, Pescatore. Trailer Reimagined: An Innovative, LLM-Driven, Expressive Automated Movie Summary Framework (TRAILDREAMS). OJCMT 15(3), 2025. https://arxiv.org/abs/2602.02630 (abstract only)
10. Dharmaratnakar, Ranganathan, Das, Sinha. Generative AI for Video Trailer Synthesis: From Extractive Heuristics to Autoregressive Creativity. WSDM 2026. https://arxiv.org/abs/2604.04953 (abstract only)
11. Montalvo-Lezama, Montalvo-Lezama, Fuentes-Pineda. Improving Transfer Learning with a Dual Image and Video Transformer for Multi-label Movie Trailer Genre Classification (Trailers12k). arXiv 2022/2023. https://arxiv.org/abs/2210.07983 (abstract only)
12. Huang, Xiong, Rao, Wang, Lin. MovieNet: A Holistic Dataset for Movie Understanding. ECCV 2020. https://arxiv.org/abs/2007.10937 (abstract only)
13. Rao, Xu, Xiong, Xu, Huang, Zhou, Lin. A Local-to-Global Approach to Multi-modal Movie Scene Segmentation. CVPR 2020. https://arxiv.org/abs/2004.02678 (abstract only)
14. Fajtl, Sokeh, Argyriou, Monekosso, Remagnino. Summarizing Videos with Attention (VASNet). ACCV 2018 workshops. https://arxiv.org/abs/1812.01969 (abstract only)
15. Apostolidis, Balaouras, Mezaris, Patras. Combining Global and Local Attention with Positional Encoding for Video Summarization (PGL-SUM). IEEE ISM 2021. https://zenodo.org/records/6683785 (abstract only)
16. Narasimhan, Rohrbach, Darrell. CLIP-It! Language-Guided Video Summarization. NeurIPS 2021. https://arxiv.org/abs/2107.00650 (abstract only)
17. Otani, Nakashima, Rahtu, Heikkilä. Rethinking the Evaluation of Video Summaries. CVPR 2019. https://arxiv.org/abs/1903.11328 (abstract only)
18. Lee, Gong, Cho. Video Summarization with Large Language Models (LLMVS). CVPR 2025. https://arxiv.org/abs/2504.11199 (full text)
19. Lei, Berg, Bansal. QVHighlights: Detecting Moments and Highlights in Videos via Natural Language Queries (Moment-DETR). NeurIPS 2021. https://arxiv.org/abs/2107.09609 (metrics and results sections)
20. Liu, Li, Wu, Chen, Shan, Qie. UMT: Unified Multi-modal Transformers for Joint Video Moment Retrieval and Highlight Detection. CVPR 2022. https://arxiv.org/abs/2203.12745 (abstract only)
21. Ren, Yao, Li, Sun, Hou. TimeChat: A Time-sensitive Multimodal Large Language Model for Long Video Understanding. CVPR 2024. https://arxiv.org/abs/2312.02051 (results tables)
22. Burges. From RankNet to LambdaRank to LambdaMART: An Overview. Microsoft Research MSR-TR-2010-82, 2010. https://www.microsoft.com/en-us/research/publication/from-ranknet-to-lambdarank-to-lambdamart-an-overview/ (abstract only)
23. Chen et al. MLLM-as-a-Judge: Assessing Multimodal LLM-as-a-Judge with Vision-Language Benchmark. ICML 2024. https://arxiv.org/abs/2402.04788 (abstract only)
24. Zheng et al. Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena. NeurIPS 2023 Datasets and Benchmarks. https://arxiv.org/abs/2306.05685 (abstract only)
25. Liu, Zhang. Is Your Video Language Model a Reliable Judge? arXiv 2025. https://arxiv.org/abs/2503.05977 (abstract only)
26. Waheed, Wu, Alharthi, Kim, Raj. VideoJudge: Bootstrapping Enables Scalable Supervision of MLLM-as-a-Judge for Video Understanding. arXiv 2025. https://arxiv.org/abs/2509.21451 (abstract only)
27. Bai et al. Qwen2.5-VL Technical Report. arXiv 2025. https://arxiv.org/abs/2502.13923 (abstract only)
28. Chen et al. Shot Contrastive Self-Supervised Learning for Scene Boundary Detection (ShotCoL). CVPR 2021. https://arxiv.org/abs/2104.13537 (abstract only). Scene boundaries on MovieNet; the About page links it as the example use.
29. Qin et al. MovieNet-PS: A Large-Scale Person Search Dataset in the Wild. ICASSP 2023. https://arxiv.org/abs/2112.02500 (abstract only). Finding a given person across MovieNet frames; the About page links it for recognizing characters.

Section 6 (spoilers). Details as collected in our 2026-12-05 review; titles, pages and URLs not re-checked here.

30. Johnson, Rosenbaum. Spoiler Alert: Consequences of Narrative Spoilers for Dimensions of Enjoyment, Appreciation, and Transportation. Communication Research 42(8), 2015.
31. Leavitt, Christenfeld. Story Spoilers Don't Spoil Stories. Psychological Science 22(9), 2011.
32. Levine, Betzner, Autry. The Effect of Spoilers on the Enjoyment of Short Stories. Discourse Processes, 2016.
33. Daniel, Katz. Spoilers Affect the Enjoyment of Television Episodes but Not Short Stories. Psychological Reports, 2019.
34. Johnson, Udvardi, Eden, Rosenbaum. Journal of Media Psychology, 2020 (minor vs major spoilers).
35. Yan, Tsang. The Misforecasted Spoiler Effect: Underlying Mechanism and Boundary Conditions. Journal of Consumer Psychology, 2016.
36. Boyd-Graber, Glasgow, Zajac. Spoiler Alert: Machine Learning Approaches to Detect Social Media Posts with Revelatory Information. ASIS&T 2013.
37. Wan, Misra, Nakashole, McAuley. Fine-Grained Spoiler Detection from Large-Scale Review Corpora. ACL 2019.
38. Guo, Ramakrishnan. Finding the Storyteller: Automatic Spoiler Tagging Using Linguistic Cues. COLING 2010.
39. YouGov. Poll on movie trailers (US adults), 2013.
40. Zillmann. The Logic of Suspense and Mystery. In Bryant, Zillmann (eds.), Responding to the Screen, 1991.
41. Loewenstein. The Psychology of Curiosity: A Review and Reinterpretation. Psychological Bulletin 116(1), 1994.
