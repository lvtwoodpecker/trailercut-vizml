"""Trailer clustering (RQ2) with stability and metadata-association checks.

For all features combined and for each map in MAPS alone:
  - k-means for k=2..8 (silhouette), or a fixed k where FIXED_K says so, and HDBSCAN
  - bootstrap stability: refit on 80% subsamples, ARI against the full-data labels on the overlap
  - association with genre and decade (NMI), against a permutation null so "agreement" has a baseline

  python -m trailercut.cluster [--only talk ...]
Writes data/features/clusters.csv, cluster_report.json, feature_groups.json (each map's features with a label and
description per feature, for TrailerScope), rq2_summary_table.md/.tex and figures/rq2_stability_and_permutation.png
(the UMAP plots in plot() are no longer saved). --only refits just the named maps and keeps the rest as they are.
"""
import warnings
warnings.simplefilter(action="ignore", category=FutureWarning)

import json

import matplotlib
import os
matplotlib.use(os.environ.get("MPLBACKEND", "TkAgg"))
import matplotlib.pyplot as plt
import umap

import numpy as np
import pandas as pd
from sklearn.cluster import HDBSCAN, KMeans
from sklearn.impute import SimpleImputer
from sklearn.metrics import adjusted_rand_score, normalized_mutual_info_score, silhouette_score
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import Ridge
from sklearn.preprocessing import OneHotEncoder
from scipy.stats import chi2_contingency
from scipy.optimize import linear_sum_assignment

from . import concepts
from .paths import FEATURES, FIGURES, IDS
from .trailer_features import GROUPS, TALK

# One clustering per map. "all" uses every feature any map uses plus the film-dialogue extras (dlg_*, lines_found):
# GROUPS and TALK together, no duplicates, so it adds up to every feature the page lists (61). "talk" (shown as Talk; it was "Dialogue density",
# speech share and words per minute only) replaces the separate dialogue and speech maps, which had no real
# groups. It describes how the trailer talks, from its own transcript and the line matching (av_sync.py): how
# much, how long the lines are, questions, when the talking happens, the mood of the words, how much is quoted
# from the film and whether quoted lines play over their own scene. The film-subtitle mood numbers (dlg_*) and
# lines_found stay in "all" only. Kept at 2 groups: the silhouette picks 2 in the base space, and in the
# residual space 2 and 3 are a tie (3 wins by 0.002), and the page shows two styles per map.
MAPS = {
    "pacing": GROUPS["pacing"],
    "audio": GROUPS["audio"],
    "story": GROUPS["story"],
    "visual": GROUPS["visual"],
    "talk": TALK,
}
FIXED_K = {"talk": 2}
ALL_COLS = list(dict.fromkeys([*(c for g in GROUPS.values() for c in g), *TALK]))

# What the page calls each map and each feature: written to feature_groups.json (and cluster_report.json) so a
# page can list the features by family from data. [label, short plain description]
VIEW_NAMES = {"all": "All", "pacing": "Pacing", "audio": "Sound", "story": "Story", "visual": "Visuals", "talk": "Dialogue"}
TALK_NAMES_CONSIDERED = ["Dialogue", "Talk", "Spoken lines", "Voice and lines"]
FAMILIES = [("pacing", "Pacing"), ("audio", "Sound"), ("story", "Story"), ("visual", "Visuals"), ("talk", "Dialogue"),
            ("film_dialogue", "Film dialogue")]
_Q = ["first", "second", "third", "last"]
FEATURES_INFO = {
    "pacing": {
        "n_shots": ["shots", "number of shots in the trailer"],
        "duration": ["length", "trailer length in seconds"],
        "cuts_per_min": ["cuts per minute", "shots per minute over the whole trailer"],
        "shot_len_median": ["typical shot length", "median shot length in seconds"],
        "shot_len_cv": ["shot length spread", "how much shot lengths vary (spread divided by the average)"],
        **{f"pace_q{i + 1}": [f"cuts per minute, {q} quarter", f"shots per minute in the {q} quarter of the trailer"]
           for i, q in enumerate(_Q)},
        "pace_accel": ["speed-up", "how shot length changes over the trailer; negative means shots get shorter toward the end"],
    },
    "audio": {
        "rms_mean_db": ["average loudness", "mean loudness in dB below the trailer's loudest moment (0 = loudest)"],
        "rms_dynamic_range": ["loudness range", "gap in dB between the loud and the quiet parts (95th minus 5th percentile)"],
        "quiet_frac": ["quiet time", "share of the trailer more than 40 dB below its loudest moment"],
        "onset_rate": ["hits per minute", "sound onsets (beats, hits, impacts) per minute"],
        "centroid_mean": ["brightness", "average spectral centroid in Hz; higher means a brighter, sharper sound"],
        **{f"rms_q{i + 1}": [f"loudness, {q} quarter", f"mean loudness (dB) in the {q} quarter of the trailer"]
           for i, q in enumerate(_Q)},
    },
    "story": {
        "match_rate": ["shots found in the film", "share of trailer shots matched to a shot of the film"],
        "story_mean": ["average story point", "mean position in the film (0 = start, 1 = end) of the matched shots"],
        "story_median": ["median story point", "median position in the film of the matched shots"],
        "story_max": ["deepest shot", "latest point in the film the trailer shows"],
        "story_std": ["story spread", "how widely the matched shots range over the film"],
        "first_act_share": ["first-quarter shots", "share of matched shots from the film's first quarter"],
        "final_act_share": ["last-quarter shots", "share of matched shots from the film's last quarter"],
        "order_corr": ["in film order", "how closely the trailer keeps the film's order (-1 reversed, 1 same order)"],
    },
    "visual": {
        "scale_width_mean": ["shot width", "how wide the framing is on average, from close-up to long shot"],
        **{f"{c}_mean": [c.removeprefix("c_").replace("_", " "), f"how much the shots look like \"{p}\" (CLIP, mean over shots)"]
           for c, p in concepts.CONTENT.items()},
    },
    "talk": {
        "speech_share": ["time with talking", "share of the trailer with someone speaking (Whisper transcript)"],
        "words_per_min": ["words per minute", "spoken words per minute of trailer"],
        "line_words": ["words per line", "mean words per spoken line: long sentences or short punchy lines"],
        "question_share": ["questions", "share of spoken lines that are questions"],
        "talk_front": ["talk in the first half", "share of the talking that happens in the trailer's first half"],
        "talk_mood": ["mood of the words", "average mood of the spoken lines, -1 grim to +1 upbeat (English trailers only)"],
        "quoted_share": ["lines from the film", "share of spoken lines found in the film's subtitles; the rest are "
                         "new lines (narration, voice-over, other takes); blank when the film has no subtitles"],
        "sync_rate": ["lines over their own scene", "of the lines from the film, the share heard over a shot from the "
                      "same scene (within 30 s) rather than laid over other footage"],
        "lines_found": ["lines from the film (All)", "as \"lines from the film\", but 0 when the film has no subtitles"],
    },
    "film_dialogue": {
        "dlg_words_per_shot": ["film words per shot", "subtitle words in the film under the shots the trailer uses, "
                               "per shot (blank when the film has no subtitles)"],
        "dlg_sentiment_mean": ["film dialogue mood", "average mood of that film dialogue, -1 grim to +1 upbeat"],
        "dlg_sentiment_std": ["film dialogue mood spread", "how much the mood of that film dialogue varies"],
        "dlg_neg_share": ["negative film dialogue", "share of those shots whose dialogue reads negative"],
    },
}
# style names for maps whose names live here (the other maps' names are written in viz/js/trailerScope.js),
# read off the centroids in cluster_report.json (profiles): {map: {space: {cluster: name}}}
# Talk: the quiet group talks about half as much, its talk sits early (about 2/3 of it in the first half) and its
# lines from the film play over their own scene less often; the talky group keeps talking to the end
STYLE_NAMES = {"talk": {"base": {"0": "Sparse", "1": "Dialogue-heavy"},
                        "res": {"0": "Dialogue-heavy", "1": "Sparse"}}}

RNG = np.random.default_rng(0)
N_BOOT = 50


# def prep(df, cols):
#     X = SimpleImputer(strategy="median").fit_transform(df[cols])
#     return StandardScaler().fit_transform(X)

def prep(df, cols):
    # If cols is already an array/matrix, use it directly
    if isinstance(cols, np.ndarray):
        X_raw = cols
    else:
        X_raw = df[cols].values

    X_imp = SimpleImputer(strategy="median").fit_transform(X_raw)
    return StandardScaler().fit_transform(X_imp)

def compute_umap_2d(X, seed=42):
    """Deterministic 2D UMAP projection for a given feature matrix X."""
    reducer = umap.UMAP(
        n_components=2,
        n_neighbors=15,
        min_dist=0.1,
        metric="euclidean",
        random_state=seed,
    )
    return reducer.fit_transform(X)


def kmeans(X, k, seed=0):
    return KMeans(k, n_init=10, random_state=seed).fit_predict(X)


# def stability(X, k):
#     full = kmeans(X, k)
#     aris = []
#     for b in range(N_BOOT):
#         idx = RNG.choice(len(X), int(0.8 * len(X)), replace=False)
#         aris.append(adjusted_rand_score(full[idx], kmeans(X[idx], k, seed=b + 1)))
#     return float(np.mean(aris)), float(np.std(aris))


def association(labels, meta, n_perm=200):
    """NMI with metadata vs. the same NMI with shuffled metadata (95th pct)."""
    ok = meta.notna().values
    lab, m = labels[ok], meta[ok].astype(str).values
    nmi = normalized_mutual_info_score(m, lab)
    null = [normalized_mutual_info_score(RNG.permutation(m), lab) for _ in range(n_perm)]
    return dict(nmi=float(nmi), null_p95=float(np.percentile(null, 95)), p=float(np.mean(np.array(null) >= nmi)))


# def analyze(df, cols, name):
#     X = prep(df, cols)
#     sil = {k: float(silhouette_score(X, kmeans(X, k))) for k in range(2, 9)}
#     k = max(sil, key=sil.get)
#     labels = kmeans(X, k)
#     hdb = HDBSCAN(min_cluster_size=max(5, len(X) // 30)).fit_predict(X)
#     stab = stability(X, k)
#     return labels, dict(
#         modality=name, n_features=len(cols), best_k=k, silhouette=sil,
#         stability_ari_mean=stab[0], stability_ari_std=stab[1],
#         hdbscan_n_clusters=int(hdb.max() + 1), hdbscan_noise_frac=float((hdb < 0).mean()),
#         genre=association(labels, df.primary_genre), decade=association(labels, df.decade),
#     )

def cramers_v(labels_a, labels_b):
    """Bias-corrected Cramér's V for categorical/cluster independence (0 = orthogonal, 1 = identical)."""
    ct = pd.crosstab(labels_a, labels_b).values
    chi2, p, _, _ = chi2_contingency(ct)
    n = ct.sum()
    r, k = ct.shape
    phi2 = max(0, chi2 / n - ((k - 1) * (r - 1)) / (n - 1))
    r_corr = r - ((r - 1) ** 2) / (n - 1)
    k_corr = k - ((k - 1) ** 2) / (n - 1)
    denom = min(k_corr - 1, r_corr - 1)
    v = np.sqrt(phi2 / denom) if denom > 0 else 0.0
    return float(v), float(p)


def cross_modality_agreement(out_df, prefix="cluster_res_", space_label="res"):
    """Computes pairwise ARI, NMI, and Cramér's V across all modality clusterings."""
    names = ["all", *MAPS.keys()]
    n = len(names)
    ari_mat = np.eye(n)
    nmi_mat = np.eye(n)
    cv_mat = np.eye(n)
    results = {}

    for i in range(n):
        for j in range(i + 1, n):
            a = out_df[f"{prefix}{names[i]}"].values
            b = out_df[f"{prefix}{names[j]}"].values

            ari = float(adjusted_rand_score(a, b))
            nmi = float(normalized_mutual_info_score(a, b))
            cv, p_val = cramers_v(a, b)

            ari_mat[i, j] = ari_mat[j, i] = ari
            nmi_mat[i, j] = nmi_mat[j, i] = nmi
            cv_mat[i, j] = cv_mat[j, i] = cv

            results[f"{names[i]}_vs_{names[j]}"] = {
                "ari": round(ari, 4),
                "nmi": round(nmi, 4),
                "cramers_v": round(cv, 4),
                "chi2_p": round(p_val, 4),
            }

    print(f"\n=== CROSS-MODALITY INDEPENDENCE ({space_label.upper()}): ARI MATRIX ===")
    print(pd.DataFrame(ari_mat, index=names, columns=names).round(3).to_string())

    print(f"\n=== CROSS-MODALITY INDEPENDENCE ({space_label.upper()}): CRAMÉR'S V MATRIX ===")
    print(pd.DataFrame(cv_mat, index=names, columns=names).round(3).to_string())

    return {
        "modalities": names,
        "ari_matrix": np.round(ari_mat, 4).tolist(),
        "nmi_matrix": np.round(nmi_mat, 4).tolist(),
        "cramers_v_matrix": np.round(cv_mat, 4).tolist(),
        "pairs": results,
    }

def jaccard_cluster_stability(full_labels, sub_idx, sub_labels, k):
    """Per-cluster best-match Jaccard similarity between full clustering (restricted to sub_idx) and subsample clustering."""
    full_sub = full_labels[sub_idx]
    # Cost matrix: negative Jaccard between full cluster i and subsample cluster j
    jaccard_mat = np.zeros((k, k))
    for i in range(k):
        mask_f = full_sub == i
        if not mask_f.any():
            continue
        for j in range(k):
            mask_s = sub_labels == j
            union = np.logical_or(mask_f, mask_s).sum()
            if union > 0:
                jaccard_mat[i, j] = np.logical_and(mask_f, mask_s).sum() / union

    row_ind, col_ind = linear_sum_assignment(-jaccard_mat)
    per_cluster = np.zeros(k)
    per_cluster[row_ind] = jaccard_mat[row_ind, col_ind]
    return per_cluster

def stability(X, k):
    """Bootstrap ARI + per-cluster and overall best-match Jaccard stability on 80% subsamples."""
    full = kmeans(X, k)
    aris = []
    jaccards = np.zeros((N_BOOT, k))

    for b in range(N_BOOT):
        idx = RNG.choice(len(X), int(0.8 * len(X)), replace=False)
        sub_labels = kmeans(X[idx], k, seed=b + 1)
        aris.append(adjusted_rand_score(full[idx], sub_labels))
        jaccards[b] = jaccard_cluster_stability(full, idx, sub_labels, k)

    per_cluster_mean = np.round(jaccards.mean(axis=0), 4).tolist()
    per_cluster_std = np.round(jaccards.std(axis=0), 4).tolist()

    return {
        "ari_mean": float(np.mean(aris)),
        "ari_std": float(np.std(aris)),
        "jaccard_mean": float(jaccards.mean()),
        "jaccard_std": float(jaccards.mean(axis=1).std()),
        "jaccard_per_cluster_mean": per_cluster_mean,
        "jaccard_per_cluster_std": per_cluster_std,
    }

def compare_baseline_vs_residual(labels_base, labels_res, df, n_perm=500):
    """Permutation tests comparing baseline vs. residualized clusterings:
    1. Structural preservation: ARI and NMI between baseline and residual labels vs. shuffled null.
    2. Confound removal: drop in genre/decade NMI after residualization vs. random label-swap null.
    """
    obs_ari = float(adjusted_rand_score(labels_base, labels_res))
    obs_nmi = float(normalized_mutual_info_score(labels_base, labels_res))

    null_ari = np.empty(n_perm)
    null_nmi = np.empty(n_perm)
    for i in range(n_perm):
        perm = RNG.permutation(labels_res)
        null_ari[i] = adjusted_rand_score(labels_base, perm)
        null_nmi[i] = normalized_mutual_info_score(labels_base, perm)

    meta_shifts = {}
    for col in ["primary_genre", "decade"]:
        ok = df[col].notna().values
        m = df.loc[ok, col].astype(str).values
        lb, lr = labels_base[ok], labels_res[ok]

        nmi_b = float(normalized_mutual_info_score(m, lb))
        nmi_r = float(normalized_mutual_info_score(m, lr))
        obs_drop = nmi_b - nmi_r

        # Null distribution of NMI drop under random assignment swaps per trailer
        null_drops = np.empty(n_perm)
        for i in range(n_perm):
            swap = RNG.random(len(m)) < 0.5
            s1 = np.where(swap, lb, lr)
            s2 = np.where(swap, lr, lb)
            null_drops[i] = (
                normalized_mutual_info_score(m, s1)
                - normalized_mutual_info_score(m, s2)
            )

        meta_shifts[col] = {
            "nmi_baseline": round(nmi_b, 4),
            "nmi_residual": round(nmi_r, 4),
            "nmi_drop": round(obs_drop, 4),
            "drop_null_p95": round(float(np.percentile(null_drops, 95)), 4),
            "drop_p": round(float(np.mean(null_drops >= obs_drop)), 4),
        }

    return {
        "base_vs_res_ari": round(obs_ari, 4),
        "ari_null_p95": round(float(np.percentile(null_ari, 95)), 4),
        "ari_p": round(float(np.mean(null_ari >= obs_ari)), 4),
        "base_vs_res_nmi": round(obs_nmi, 4),
        "nmi_null_p95": round(float(np.percentile(null_nmi, 95)), 4),
        "nmi_p": round(float(np.mean(null_nmi >= obs_nmi)), 4),
        "confound_reduction": meta_shifts,
    }


def analyze(df, cols, name):
    X = prep(df, cols)
    sil = {k: float(silhouette_score(X, kmeans(X, k))) for k in range(2, 9)}
    k = FIXED_K.get(name) or max(sil, key=sil.get)
    labels = kmeans(X, k)
    hdb = HDBSCAN(min_cluster_size=max(5, len(X) // 30)).fit_predict(X)
    stab = stability(X, k)

    hdb_n = int(hdb.max() + 1)
    hdb_noise = float((hdb < 0).mean())
    hdb_ari_vs_km = float(adjusted_rand_score(labels, hdb)) if hdb_n > 0 else 0.0

    stab = stability(X, k)
    return labels, dict(
        modality=name,
        n_features=X.shape[1],
        best_k=k,
        silhouette=sil,
        stability_ari_mean=stab["ari_mean"],
        stability_ari_std=stab["ari_std"],
        stability_jaccard_mean=stab["jaccard_mean"],
        stability_jaccard_std=stab["jaccard_std"],
        stability_jaccard_per_cluster=stab["jaccard_per_cluster_mean"],
        hdbscan_n_clusters=hdb_n,
        hdbscan_noise_frac=hdb_noise,
        hdbscan_ari_vs_km=hdb_ari_vs_km,
        genre=association(labels, df.primary_genre),
        decade=association(labels, df.decade),
    )

def residualize_features(X, meta_df, alpha=1.0):
    meta = meta_df[["primary_genre", "decade"]].copy()

    meta["primary_genre"] = meta["primary_genre"].fillna("unknown").astype(str)
    meta["decade"] = meta["decade"].astype("string").fillna("unknown")

    encoder = OneHotEncoder(
        sparse_output=False,
        drop="first",
        handle_unknown="ignore"
    )

    confounds = encoder.fit_transform(meta)

    # Fit Ridge regression model to predict feature matrix X from confounds
    model = Ridge(alpha=alpha)
    model.fit(confounds, X)

    # Subtract linear metadata predictions to isolate residuals
    X_pred = model.predict(confounds)

    return X - X_pred


def plot(df, X, labels, path, title):
    import umap
    xy = umap.UMAP(random_state=0).fit_transform(X)
    fig, axes = plt.subplots(1, 3, figsize=(15, 4.6))
    top = df.primary_genre.value_counts().index[:6]
    g = df.primary_genre.fillna("unknown").where(df.primary_genre.isin(top), "other")
    for ax, (col, vals) in zip(axes, [("cluster", labels.astype(str)), ("primary genre", g), ("decade", df.decade.astype("string").fillna("unknown"))]):
        for v in sorted(pd.unique(np.asarray(vals, dtype=str))):
            msk = np.asarray(vals, dtype=str) == v
            ax.scatter(xy[msk, 0], xy[msk, 1], s=14, alpha=0.8, label=v)
        ax.set_title(f"colored by {col}")
        ax.set_xticks([]); ax.set_yticks([])
        ax.legend(fontsize=7, markerscale=0.8, frameon=False, loc="best")
    fig.suptitle(title)
    fig.tight_layout()
    # fig.savefig(path, dpi=150)
    # plt.close(fig)
    return xy

def cluster_profiles(df, X_std, feature_names, labels, top_n=4):
    profiles = {}
    unique_labels = sorted(int(c) for c in np.unique(labels))

    for cid in unique_labels:
        mask = labels == cid
        n_members = int(mask.sum())
        sub_df = df.loc[mask]

        # Since X_std is standardized across all rows, column mean == z-score vs. dataset
        mean_z = X_std[mask].mean(axis=0)
        order = np.argsort(np.abs(mean_z))[::-1]

        top_features = [
            {
                "feature": feature_names[idx],
                "mean_z": round(float(mean_z[idx]), 2),
                "direction": "high" if mean_z[idx] >= 0 else "low",
            }
            for idx in order[:top_n]
        ]

        top_genres = (
            sub_df["primary_genre"]
            .replace({"": np.nan, "nan": np.nan, "None": np.nan})
            .dropna()
            .value_counts()
            .head(3)
            .to_dict()
        )

        top_decades = (
            sub_df["decade"]
            .dropna()
            .astype(str)
            .value_counts()
            .head(2)
            .to_dict()
        )

        profiles[cid] = {
            "count": n_members,
            "pct": round(100.0 * n_members / len(df), 1),
            "top_features": top_features,
            "top_genres": top_genres,
            "top_decades": top_decades,
        }

    return profiles

def print_cluster_profiles(name, space_label, r):
    profiles = r["profiles"]
    jacc_per_c = r["stability_jaccard_per_cluster"]
    print(
        f"--- Profiles: {name} ({space_label}) | "
        f"ARI={r['stability_ari_mean']:.3f}, Jaccard={r['stability_jaccard_mean']:.3f} ---"
    )
    for cid, p in profiles.items():
        feat_str = ", ".join(
            f"{f['feature']} ({f['mean_z']:+.2f}σ)" for f in p["top_features"]
        )
        print(
            f"  C{cid} [n={p['count']}, {p['pct']}%, J={jacc_per_c[cid]:.2f}]: {feat_str}"
        )

def export_summary_tables(full_report, out_dir=FEATURES):
    """Generates a unified RQ2 summary table (Markdown & LaTeX) from full_report."""
    base_map = {r["modality"]: r for r in full_report["baseline"]}
    res_map = {r["modality"]: r for r in full_report["residual"]}
    bvr_map = full_report["baseline_vs_residual"]

    rows = []
    for mod in base_map:
        b = base_map[mod]
        r = res_map[mod]
        t = bvr_map[mod]
        g = t["confound_reduction"]["primary_genre"]
        d = t["confound_reduction"]["decade"]

        rows.append({
            "Modality": mod,
            "k (Base/Res)": f"{b['best_k']} / {r['best_k']}",
            "Sil (Base/Res)": f"{b['silhouette'][str(b['best_k']) if str(b['best_k']) in b['silhouette'] else b['best_k']]:.3f} / {r['silhouette'][str(r['best_k']) if str(r['best_k']) in r['silhouette'] else r['best_k']]:.3f}",
            "Boot ARI (Base/Res)": f"{b['stability_ari_mean']:.2f} / {r['stability_ari_mean']:.2f}",
            "Boot Jaccard (Base/Res)": f"{b['stability_jaccard_mean']:.2f} / {r['stability_jaccard_mean']:.2f}",
            "Base vs Res ARI": f"{t['base_vs_res_ari']:.3f} (p={t['ari_p']:.3f})",
            "Genre NMI (Base->Res)": f"{g['nmi_baseline']:.3f} -> {g['nmi_residual']:.3f} (p={g['drop_p']:.3f})",
            "Decade NMI (Base->Res)": f"{d['nmi_baseline']:.3f} -> {d['nmi_residual']:.3f} (p={d['drop_p']:.3f})",
        })

    summary_df = pd.DataFrame(rows)
    md_text = summary_df.to_markdown(index=False)
    tex_text = summary_df.to_latex(index=False, escape=True)

    (out_dir / "rq2_summary_table.md").write_text(md_text)
    (out_dir / "rq2_summary_table.tex").write_text(tex_text)
    print("\n=== RQ2 SUMMARY TABLE ===")
    print(md_text)
    return summary_df

def plot_rq2_diagnostics(full_report, save_path=FIGURES / "rq2_stability_and_permutation.png"):
    """Two-panel figure:
    Left: Per-cluster Bootstrap Jaccard stability (Baseline vs. Residualized) with 0.75 threshold.
    Right: Observed Base-vs-Res ARI vs. 95th-percentile permutation null across modalities.
    """
    base_list = full_report["baseline"]
    res_list = full_report["residual"]
    bvr_map = full_report["baseline_vs_residual"]
    modalities = [r["modality"] for r in base_list]

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14, 5.2))

    # --- Panel A: Per-cluster Jaccard scatter + mean bar ---
    x = np.arange(len(modalities))
    w = 0.36

    base_means = [r["stability_jaccard_mean"] for r in base_list]
    res_means = [r["stability_jaccard_mean"] for r in res_list]

    ax1.bar(x - w / 2, base_means, width=w, color="#4C78A8", alpha=0.85, label="Baseline (mean)")
    ax1.bar(x + w / 2, res_means, width=w, color="#F58518", alpha=0.85, label="Residualized (mean)")

    # Overlay individual cluster Jaccard scores so fragile sub-clusters (e.g., dialogue C2) are visible
    for i, (b, r) in enumerate(zip(base_list, res_list)):
        jb = b["stability_jaccard_per_cluster"]
        jr = r["stability_jaccard_per_cluster"]
        ax1.scatter(np.repeat(i - w / 2, len(jb)), jb, color="#1F3B5C", s=22, zorder=4)
        ax1.scatter(np.repeat(i + w / 2, len(jr)), jr, color="#8C4303", s=22, zorder=4)

    ax1.axhline(0.75, color="green", linestyle="--", linewidth=1, label="High stability (0.75)")
    ax1.axhline(0.50, color="red", linestyle=":", linewidth=1, label="Fragile threshold (0.50)")
    ax1.set_xticks(x)
    ax1.set_xticklabels(modalities, rotation=25, ha="right")
    ax1.set_ylim(0, 1.08)
    ax1.set_ylabel("Bootstrap Jaccard Similarity")
    ax1.set_title("A. Bootstrap Cluster Stability (Mean & Per-Cluster)")
    ax1.legend(fontsize=8, frameon=False, loc="lower left")

    # --- Panel B: Baseline vs. Residualized ARI vs. Null 95th Percentile ---
    obs_ari = [bvr_map[m]["base_vs_res_ari"] for m in modalities]
    null_ari = [bvr_map[m]["ari_null_p95"] for m in modalities]

    ax2.barh(x, obs_ari, color="#54A24B", alpha=0.88, height=0.55, label="Observed ARI (Base vs. Res)")
    ax2.scatter(null_ari, x, color="crimson", marker="|", s=220, linewidths=2.5, zorder=5, label="Permutation Null (95th pct)")

    for i, val in enumerate(obs_ari):
        p_val = bvr_map[modalities[i]]["ari_p"]
        sig = "***" if p_val < 0.001 else ("*" if p_val < 0.05 else "ns")
        ax2.text(val + 0.015, i, f"{val:.2f} ({sig})", va="center", fontsize=8.5)

    ax2.set_yticks(x)
    ax2.set_yticklabels(modalities)
    ax2.invert_yaxis()
    ax2.set_xlim(0, 0.98)
    ax2.set_xlabel("Adjusted Rand Index (ARI)")
    ax2.set_title("B. Archetype Persistence After Confound Removal")
    ax2.legend(fontsize=8, frameon=False, loc="lower right")

    fig.tight_layout()
    fig.savefig(save_path, dpi=200)
    plt.close(fig)
    print(f"Saved diagnostic figure -> {save_path}")


def keep_numbering(labels, ids, prev, col):
    """Renumber clusters to match the previous clusters.csv, so names written for cluster 0, 1, ... stay on
    the same groups after a rerun: each new cluster takes the number of the old one it overlaps most."""
    if prev is None or col not in prev:
        return labels
    old = pd.Series(ids).map(prev[col])
    ok = old.notna().values & (labels >= 0)
    if not ok.any():
        return labels
    ct = pd.crosstab(labels[ok], old[ok].astype(int))
    r, c = linear_sum_assignment(-ct.values)
    m = {ct.index[i]: ct.columns[j] for i, j in zip(r, c)}
    spare = iter(range(max(ct.columns.max(), labels.max()) + 1, 10 ** 6))
    m.update({k: next(spare) for k in np.unique(labels) if k >= 0 and k not in m})
    return np.array([m.get(k, k) for k in labels])


def feature_groups(report):
    """Every map's features, k and silhouette, and every feature's family, label and description, for the page."""
    info = {f: dict(key=f, label=v[0], desc=v[1], family=fam) for fam, feats in FEATURES_INFO.items() for f, v in feats.items()}
    used = {"all": ALL_COLS, **MAPS}
    base = {r["modality"]: r for r in report["baseline"]}
    res = {r["modality"]: r for r in report["residual"]}
    views = []
    for key, cols in used.items():
        missing = [c for c in cols if c not in info]
        assert not missing, f"no description for {missing}"
        sil = lambda r: round(float({str(k): v for k, v in r["silhouette"].items()}[str(r["best_k"])]), 3)
        v = dict(key=key, name=VIEW_NAMES[key], features=list(cols), k=int(base[key]["best_k"]),
                 silhouette=dict(base=sil(base[key]), res=sil(res[key])))
        if key in STYLE_NAMES:
            v["styles"] = STYLE_NAMES[key]
        if key == "talk":
            v["names_considered"] = TALK_NAMES_CONSIDERED
        views.append(v)
    families = [dict(key=fam, name=name, features=[dict(info[f], views=[v["key"] for v in views if f in v["features"]])
                                                   for f in FEATURES_INFO[fam]]) for fam, name in FAMILIES]
    return dict(views=views, families=families)


def main():
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="+", choices=["all", *MAPS], default=None,
                    help="refit only these maps; every other map's clusters, UMAP coordinates and report entries are "
                         "kept from the existing clusters.csv and cluster_report.json (feature columns are refreshed)")
    a = ap.parse_args()
    df = pd.read_parquet(FEATURES / "trailers.parquet")
    prev_path = FEATURES / "clusters.csv"
    prev = pd.read_csv(prev_path).set_index("imdb_id") if prev_path.exists() else None
    todo = a.only or ["all", *MAPS]
    if a.only:
        assert prev is not None and set(prev.index) == set(df.imdb_id), "--only needs a clusters.csv with the same trailers"
        prev_report = json.loads((FEATURES / "cluster_report.json").read_text())

    # Standardize column types
    df["decade"] = pd.to_numeric(df["decade"], errors="coerce").astype("Int64")
    df["primary_genre"] = df["primary_genre"].astype(str)

    report_baseline = []
    report_residual = []

    all_cols = ALL_COLS

    # Load the trailer status manifest alongside trailers.parquet
    status_df = pd.read_csv(IDS.parent / "trailer_status.csv")[["imdb_id", "youtube_id"]]

    # Include youtube_id when creating the export dataframe
    # out = df[["imdb_id", "title", "year", "primary_genre"]].merge(status_df, on="imdb_id", how="left")
    out = df.merge(status_df, on="imdb_id", how="left")

    print("=== RUNNING BASELINE CLUSTERING ===")
    for name, cols in [("all", all_cols), *MAPS.items()]:
        if name not in todo:
            continue
        X_base = prep(df, cols)
        labels, r = analyze(df, cols, name)
        labels = keep_numbering(np.asarray(labels), df.imdb_id.values, prev, f"cluster_{name}")
        out[f"cluster_{name}"] = labels
        r["profiles"] = cluster_profiles(df, X_base, cols, labels)
        report_baseline.append(r)
        print_cluster_profiles(name, "base", r)

        xy = compute_umap_2d(X_base)
        out[f"umap_base_{name}_x"] = np.round(xy[:, 0], 4)
        out[f"umap_base_{name}_y"] = np.round(xy[:, 1], 4)

        # labels, r = analyze(df, cols, name)
        # out[f"cluster_{name}"] = labels
        # report_baseline.append(r)
        # # print(f"{name:9s} k={r['best_k']} sil={r['silhouette'][r['best_k']]:.3f} "
        # #       f"stab={r['stability_ari_mean']:.2f} genreNMI={r['genre']['nmi']:.3f} (null95 {r['genre']['null_p95']:.3f}) "
        # #       f"decadeNMI={r['decade']['nmi']:.3f} (null95 {r['decade']['null_p95']:.3f})")
        # print(f"{name:9s} k={r['best_k']} sil={r['silhouette'][r['best_k']]:.3f} "
        #       f"stab={r['stability_ari_mean']:.2f} hdb_k={r['hdbscan_n_clusters']} "
        #       f"hdb_noise={r['hdbscan_noise_frac']:.2f} hdb_ari={r['hdbscan_ari_vs_km']:.2f} "
        #       f"genreNMI={r['genre']['nmi']:.3f} decadeNMI={r['decade']['nmi']:.3f}")

    print("\n=== RUNNING RESIDUAL CLUSTERING ===")
    for name, cols in [("all", all_cols), *MAPS.items()]:
        if name not in todo:
            continue
        X_base = prep(df, cols)
        X_res = residualize_features(X_base, df)

        labels, r = analyze(df, X_res, name)
        labels = keep_numbering(np.asarray(labels), df.imdb_id.values, prev, f"cluster_res_{name}")
        out[f"cluster_res_{name}"] = labels
        r["profiles"] = cluster_profiles(df, X_res, cols, labels)
        report_residual.append(r)
        print_cluster_profiles(name, "res", r)

        xy_res_mod = compute_umap_2d(X_res)
        out[f"umap_res_{name}_x"] = np.round(xy_res_mod[:, 0], 4)
        out[f"umap_res_{name}_y"] = np.round(xy_res_mod[:, 1], 4)

        # Residualized prep: prep features first, then subtract genre/decade signal
        # X_base = prep(df, cols)
        # X_res = residualize_features(X_base, df)

        # labels, r = analyze(df, X_res, name)
        # out[f"cluster_res_{name}"] = labels
        # report_residual.append(r)
        # # print(f"[RES]  {name:9s} k={r['best_k']} sil={r['silhouette'][r['best_k']]:.3f} "
        # #       f"stab={r['stability_ari_mean']:.2f} genreNMI={r['genre']['nmi']:.3f} "
        # #       f"decadeNMI={r['decade']['nmi']:.3f}")
        # print(f"{name:9s} k={r['best_k']} sil={r['silhouette'][r['best_k']]:.3f} "
        #       f"stab={r['stability_ari_mean']:.2f} hdb_k={r['hdbscan_n_clusters']} "
        #       f"hdb_noise={r['hdbscan_noise_frac']:.2f} hdb_ari={r['hdbscan_ari_vs_km']:.2f} "
        #       f"genreNMI={r['genre']['nmi']:.3f} decadeNMI={r['decade']['nmi']:.3f}")
        
    base_vs_res_tests = {}
    for name in ["all", *MAPS.keys()]:
        if name not in todo:
            base_vs_res_tests[name] = prev_report["baseline_vs_residual"][name]
            continue
        base_vs_res_tests[name] = compare_baseline_vs_residual(
            out[f"cluster_{name}"].values,
            out[f"cluster_res_{name}"].values,
            df,
        )
        res_t = base_vs_res_tests[name]
        g = res_t["confound_reduction"]["primary_genre"]
        d = res_t["confound_reduction"]["decade"]
        print(
            f"[BASE vs RES] {name:9s} | "
            f"ARI={res_t['base_vs_res_ari']:.3f} (null95={res_t['ari_null_p95']:.3f}, p={res_t['ari_p']:.3f}) | "
            f"Genre NMI: {g['nmi_baseline']:.3f}->{g['nmi_residual']:.3f} (drop={g['nmi_drop']:+.3f}, p={g['drop_p']:.3f}) | "
            f"Decade NMI: {d['nmi_baseline']:.3f}->{d['nmi_residual']:.3f} (drop={d['nmi_drop']:+.3f}, p={d['drop_p']:.3f})"
        )
    
    if "all" in todo:
        xy_base = plot(df, prep(df, all_cols), out.cluster_all.values, FIGURES / "clusters_all_umap.png",
                  f"Trailers (n={len(df)}), all features, k-means")
        xy_res = plot(df, residualize_features(prep(df, all_cols), df), out.cluster_res_all.values, FIGURES / "clusters_all_umap_res.png",
                      f"Trailers (n={len(df)}), Residualized (All Features)")
        out["umap_x_base"], out["umap_y_base"] = xy_base[:, 0], xy_base[:, 1]
        out["umap_x_res"], out["umap_y_res"] = xy_res[:, 0], xy_res[:, 1]

    if a.only:
        # keep every other map's columns as they were (values copied by trailer, in the old column order), and
        # every other map's report entries
        fitted = [c for c in out.columns if c.startswith(("cluster_", "umap_"))]
        kept = [c for c in prev.columns if c.startswith(("cluster_", "umap_")) and c not in fitted]
        prev_text = pd.read_csv(prev_path, dtype=str).set_index("imdb_id")   # as text, so they're written back unchanged
        for c in kept:
            out[c] = out.imdb_id.map(prev_text[c]).values
        order = [c for c in prev.columns if c.startswith(("cluster_", "umap_"))]
        out = out[[c for c in out.columns if not c.startswith(("cluster_", "umap_"))] + order
                  + [c for c in fitted if c not in order]]
        new_b = {r["modality"]: r for r in report_baseline}
        new_r = {r["modality"]: r for r in report_residual}
        report_baseline = [new_b.get(r["modality"], r) for r in prev_report["baseline"]]
        report_residual = [new_r.get(r["modality"], r) for r in prev_report["residual"]]

    agreement_base = cross_modality_agreement(out, prefix="cluster_", space_label="base")
    agreement_res = cross_modality_agreement(out, prefix="cluster_res_", space_label="res")

    out.to_csv(FEATURES / "clusters.csv", index=False)
    full_report = {
        "baseline": report_baseline,
        "residual": report_residual,
        "cross_modality_baseline": agreement_base,
        "cross_modality_residual": agreement_res,
        "baseline_vs_residual": base_vs_res_tests
    }
    full_report["feature_groups"] = feature_groups(full_report)
    (FEATURES / "cluster_report.json").write_text(json.dumps(full_report, indent=2))
    # the page's copy (site_code.py ships it next to clusters.csv)
    (FEATURES / "feature_groups.json").write_text(json.dumps(full_report["feature_groups"], indent=1))
    export_summary_tables(full_report)
    plot_rq2_diagnostics(full_report)


if __name__ == "__main__":
    main()
