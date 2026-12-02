const margin = { top: 30, right: 30, bottom: 30, left: 30 };
const width = 800 - margin.left - margin.right;
const height = 540 - margin.top - margin.bottom;

const svg = d3.select("#scatterplot")
    .attr("viewBox", `0 0 ${width + margin.left + margin.right} ${height + margin.top + margin.bottom}`)
    .style("cursor", "grab")
    .on("click", (event) => {
        if (event.defaultPrevented) return;
        if (event.target && event.target.closest("circle.dot, .legend-item")) return;
        activeLegendKey = null;
        resetSelection();
        updateLegendAndDocs();
        applyFilters();
        syncClusterProfile();
        svg.transition().duration(400).call(zoomBehavior.transform, d3.zoomIdentity);
    })
    ;

const plotArea = svg.append("g")
    .attr("transform", `translate(${margin.left},${margin.top})`);

// Dashed movement trails when remapping selected trailers across features
const trailsGroup = plotArea.append("g")
    .attr("class", "selected-trails")
    .style("pointer-events", "none");

const dotsGroup = plotArea.append("g")
    .attr("class", "dots-group");

// Edge-aware title labels for selected trailers (no separate floating rings to desync)
const selectedLabelsGroup = plotArea.append("g")
    .attr("class", "selected-labels")
    .style("pointer-events", "none");

const workspace = d3.select(".workspace");
const tooltip = d3.select("#tooltip");
const trailerMap = new Map();
let globalData = [];

let currentModality = "all";
let currentSpace = "base";   // genre and decade kept: on "removed" the decade and genre charts are flat by construction
let currentGenre = "all";
let activeLegendKey = null;

// Unified selection state: 1 item = single trailer view + Top 5 similar; 2+ items = multi-select list
let selectedIds = new Set();
let currentMapMode = "fixed"; // "remap" | "fixed"
const prevCoords = new Map();
const zStats = new Map();

// Base scales & current zoom transform (semantic zoom state)
let baseXScale = d3.scaleLinear().range([0, width]);
let baseYScale = d3.scaleLinear().range([height, 0]);
let currentTransform = d3.zoomIdentity;

let currentColorBy = "cluster";
// Genre: only the 3 biggest genres get a color, the rest are "Other" in grey. A scatter can only keep
// about 3 hues apart for every pair (dataviz palette validator); 11 genres repeated colors.
let TOP_GENRES = [];
const genreKey = d => { const g = d.primary_genre && d.primary_genre !== "nan" ? d.primary_genre : "Unknown"; return TOP_GENRES.includes(g) ? g : "Other"; };
const genreColorScale = k => k === "Other" ? cssVar("--muted") : cssVar(`--g${TOP_GENRES.indexOf(k) + 1}`);
// Decade is ordered, so one hue from light to dark (newer = more contrast in both themes), not 9 hues
let DECADES = [];
const decadeColorScale = k => {
    const i = DECADES.indexOf(k);
    return d3.interpolateLab(cssVar("--seq-old"), cssVar("--seq-new"))(DECADES.length > 1 ? Math.max(0, i) / (DECADES.length - 1) : 1);
};

function getClusterLabel(modality, clusterId, space = currentSpace) {
    const doc = modalityDocs[modality] || modalityDocs.all;
    const spaceLabels = doc.labels?.[space] || doc.labels?.res || doc.labels?.base || {};
    return spaceLabels[clusterId] ?? `Cluster ${clusterId}`;
}

function getDecadeLabel(d) {
    if (typeof d.decade === "string" && d.decade.trim() !== "" && d.decade !== "nan") {
        const trimmed = d.decade.trim();
        if (/^\d{4}s$/i.test(trimmed)) return trimmed;
        const num = Number(trimmed);
        if (Number.isFinite(num) && num > 0) {
            return num >= 1000 && num < 10 ? `${num}s` : `${Math.floor(num / 10) * 10}s`;
        }
    }
    if (Number.isFinite(d.decade) && d.decade > 0) {
        return d.decade >= 1000 ? `${Math.floor(d.decade / 10) * 10}s` : `${d.decade}s`;
    }
    if (Number.isFinite(d.year) && d.year > 0) {
        return `${Math.floor(d.year / 10) * 10}s`;
    }
    return "Unknown";
}

function getColorCategory(d) {
    if (currentColorBy === "genre") {
        const g = genreKey(d);
        return { key: g, label: g };
    }
    if (currentColorBy === "decade") {
        const dec = getDecadeLabel(d);
        return { key: dec, label: dec };
    }
    const c = getClusterValue(d);
    return {
        key: c,
        label: getClusterLabel(currentModality, c, currentSpace)
    };
}

function getDotColor(d) {
    const { key } = getColorCategory(d);
    if (currentColorBy === "genre") return genreColorScale(key);
    if (currentColorBy === "decade") return decadeColorScale(key);
    return colorScale(key);
}

// Attach zoom directly to the full SVG so pan/zoom works everywhere without blocking dot clicks
const zoomBehavior = d3.zoom()
    .scaleExtent([1, 12])
    .extent([[0, 0], [width + margin.left + margin.right, height + margin.top + margin.bottom]])
    .on("start", () => svg.style("cursor", "grabbing"))
    .on("zoom", (event) => {
        currentTransform = event.transform;
        applySemanticZoom();
    })
    .on("end", () => svg.style("cursor", "grab"));

svg.call(zoomBehavior);

function zoomToTrailerNeighborhood(d, targetScale = 2.4) {
    if (!d) return;
    const x = baseXScale(getX(d)) + margin.left;
    const y = baseYScale(getY(d)) + margin.top;
    const k = Math.max(currentTransform.k, targetScale); // don't zoom out if already zoomed closer

    const cx = (width + margin.left + margin.right) / 2;
    const cy = (height + margin.top + margin.bottom) / 2;

    const transform = d3.zoomIdentity
        .translate(cx - x * k, cy - y * k)
        .scale(k);

    svg.transition()
        .duration(450)
        .ease(d3.easeCubicInOut)
        .call(zoomBehavior.transform, transform);
}

const ROTATE = new URLSearchParams(location.search).get("rotate") !== "0";
const CONCEPTS = ["explosion", "gun", "fight", "chase", "running", "kiss", "crying", "scream", "laugh", "crowd",
    "night", "day_outdoor", "creature", "space", "water", "city", "interior", "text_card", "logo", "blood"];
const FEATURE_GROUPS = {
    pacing: ["n_shots", "duration", "cuts_per_min", "shot_len_median", "shot_len_cv", "pace_q1", "pace_q2", "pace_q3", "pace_q4", "pace_accel"],
    audio: ["rms_mean_db", "rms_dynamic_range", "quiet_frac", "onset_rate", "centroid_mean", "rms_q1", "rms_q2", "rms_q3", "rms_q4"],
    story: ["match_rate", "story_mean", "story_median", "story_max", "story_std", "first_act_share", "final_act_share", "order_corr"],
    dialogue: ["dlg_words_per_shot", "dlg_sentiment_mean", "dlg_sentiment_std", "dlg_neg_share"],
    visual: ["scale_width_mean", ...CONCEPTS.map(c => `c_${c}_mean`)],
    speech: ["speech_share", "words_per_min", "lines_found", "sync_rate"]
};
FEATURE_GROUPS.all = Object.values(FEATURE_GROUPS).flat();

function ranks(v) {
    const idx = v.map((x, i) => i).filter(i => Number.isFinite(v[i])).sort((a, b) => v[a] - v[b]);
    const r = new Array(v.length).fill(NaN);
    for (let i = 0; i < idx.length;) {
        let j = i;
        while (j + 1 < idx.length && v[idx[j + 1]] === v[idx[i]]) j++;
        for (let k = i; k <= j; k++) r[idx[k]] = (i + j) / 2;
        i = j + 1;
    }
    return r;
}

function pearson(a, b) {
    let n = 0, sa = 0, sb = 0;
    for (let i = 0; i < a.length; i++) if (Number.isFinite(a[i]) && Number.isFinite(b[i])) { n++; sa += a[i]; sb += b[i]; }
    if (n < 10) return 0;
    const ma = sa / n, mb = sb / n;
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < a.length; i++) if (Number.isFinite(a[i]) && Number.isFinite(b[i])) {
        const da = a[i] - ma, db = b[i] - mb; ab += da * db; aa += da * da; bb += db * db;
    }
    return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

function bestFeature(coord, featRanks) {
    const rc = ranks(coord);
    let best = { feature: null, rho: 0 };
    for (const [f, rf] of featRanks) {
        const rho = pearson(rc, rf);
        if (Math.abs(rho) > Math.abs(best.rho)) best = { feature: f, rho };
    }
    return best;
}

function orientMaps(data) {
    const allRanks = new Map(FEATURE_GROUPS.all.filter(f => f in data[0]).map(f => [f, ranks(data.map(d => +d[f]))]));
    for (const m of Object.keys(FEATURE_GROUPS)) {
        const featRanks = [...allRanks].filter(([f]) => FEATURE_GROUPS[m].includes(f));
        for (const sp of ["base", "res"]) {
            const kx = `umap_${sp}_${m}_x`, ky = `umap_${sp}_${m}_y`;
            if (!data.every(d => Number.isFinite(d[kx]) && Number.isFinite(d[ky]))) continue;
            let x = data.map(d => d[kx]), y = data.map(d => d[ky]);
            if (ROTATE) {
                let bestA = 0, bestRho = 0;
                for (let deg = 0; deg < 180; deg += 2) {
                    const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
                    const rho = bestFeature(x.map((xi, i) => xi * c + y[i] * s), featRanks).rho;
                    if (Math.abs(rho) > Math.abs(bestRho)) { bestA = a; bestRho = rho; }
                }
                const c = Math.cos(bestA), s = Math.sin(bestA);
                const sx = Math.sign(bestRho) || 1;
                [x, y] = [x.map((xi, i) => sx * (xi * c + y[i] * s)), y.map((yi, i) => sx * (-x[i] * s + yi * c))];
                if (bestFeature(y, featRanks).rho < 0) y = y.map(v => -v);
                data.forEach((d, i) => { d[kx] = x[i]; d[ky] = y[i]; });
            }
        }
    }
}

function computeFeatureZScores(data) {
    zStats.clear();
    for (const f of FEATURE_GROUPS.all) {
        const vals = data.map(d => +d[f]).filter(Number.isFinite);
        if (!vals.length) continue;
        const mean = d3.mean(vals);
        const std = d3.deviation(vals) || 1;
        zStats.set(f, { mean, std });
        data.forEach(d => {
            const v = +d[f];
            d[`_z_${f}`] = Number.isFinite(v) ? (v - mean) / std : 0;
        });
    }
}

function getTopSimilarTrailers(anchor, modality = currentModality, k = 5) {
    if (!anchor) return [];
    const kx = `umap_${currentSpace}_${modality}_x`;
    const ky = `umap_${currentSpace}_${modality}_y`;
    const ax = Number.isFinite(anchor[kx]) ? anchor[kx] : getX(anchor, modality);
    const ay = Number.isFinite(anchor[ky]) ? anchor[ky] : getY(anchor, modality);

    const scored = [];
    for (const d of globalData) {
        if (d.imdb_id === anchor.imdb_id) continue;
        const dx = (Number.isFinite(d[kx]) ? d[kx] : getX(d, modality)) - ax;
        const dy = (Number.isFinite(d[ky]) ? d[ky] : getY(d, modality)) - ay;
        const dist = Math.hypot(dx, dy);
        scored.push({ item: d, dist });
    }
    scored.sort((a, b) => a.dist - b.dist);
    return scored.slice(0, k);
}

const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const colorScale = d3.scaleOrdinal();

const modalityDocs = {
    all: {
        title: "All",
        desc: "Combines all features across modalities to capture overall trailer archetypes, and compares baseline vs. genre/decade-residualized structure.",
        labels: {
            base: { 0: "Calmer", 1: "Action-heavy" },
            res: { 0: "Action-heavy", 1: "Calmer" }
        }
    },
    pacing: {
        title: "Pacing",
        desc: "Captures editing tempo from shot cut rate, shot counts, and pacing across segments.",
        labels: {
            base: { 0: "Slow-cut", 1: "Fast-cut" },
            res: { 0: "Fast-cut", 1: "Slow-cut" }
        }
    },
    audio: {
        title: "Sound",
        desc: "Captures overall loudness (RMS), quiet fraction, and dynamic range swings across the trailer audio track.",
        labels: {
            base: { 0: "Dynamic / Quiet-to-Loud", 1: "Loud / Steady Mix" },
            res: { 0: "Loud / Steady Mix", 1: "Dynamic / Quiet-to-Loud" }
        }
    },
    story: {
        title: "Story",
        desc: "Reflects where matched story moments fall across the film's narrative arc (early setup vs. later/final act).",
        labels: {
            base: { 0: "Early-Act / Setup-Leaning", 1: "Late-Act / Climax-Leaning" },
            res: { 0: "Late-Act / Climax-Leaning", 1: "Early-Act / Setup-Leaning" }
        }
    },
    visual: {
        title: "Visuals",
        desc: "Captures visual concept activations across action, tension, and setting cues.",
        labels: {
            base: { 0: "Low-Action / Grounded Cues", 1: "Action & Intensity Cues" },
            res: { 0: "Low-Action / Grounded Cues", 1: "Action & Intensity Cues" }
        }
    },
    dialogue: {
        title: "Dialogue",
        desc: "Captures dialogue word density per shot alongside sentiment mean, negativity share, and emotional volatility.",
        labels: {
            base: {
                0: "Volatile / Wordy Dialogue", 1: "Positive / Upbeat Dialogue", 2: "Mildly Positive / Balanced",
                3: "Negative / Conflict-Heavy", 4: "Sparse Lines per Shot", 5: "High-Volume / High-Variance",
                6: "Flat / Low-Variance & Low-Neg", 7: "Dark / Negative Tilt"
            },
            res: {
                0: "Steady / Low-Negativity", 1: "Brief Lines per Shot", 2: "Wordy & Emotionally Swinging",
                3: "High-Negativity Dialogue", 4: "Positive & Wordy Dialogue"
            }
        }
    },
    speech: {
        title: "Speech",
        desc: "Captures spoken word rate, speech share, script line matching, and shot-to-speech synchronization.",
        labels: {
            base: {
                0: "High Speech Share, Few Matched Lines", 1: "High Shot-Sync Speech", 2: "Low Sync, Moderate Lines",
                3: "Low Speech / Sparse Talk", 4: "Dense / High-Word Speech"
            },
            res: {
                0: "Minimal Speech", 1: "Few Matched Script Lines", 2: "High Line Count & Word Rate",
                3: "Fast Word Rate / High Share", 4: "Out-of-Sync / Voiceover-Like", 5: "Low Sync & Low Speech Share",
                6: "Many Matched Lines, Lower Share", 7: "Strong Sync Alignment"
            }
        }
    }
};

const detailModalities = [
    { key: "all", label: "All" },
    { key: "pacing", label: "Pacing" },
    { key: "audio", label: "Sound" },
    { key: "story", label: "Story" },
    { key: "visual", label: "Visuals" },
    { key: "speech", label: "Speech" },
    { key: "dialogue", label: "Dialogue" }
];

const csvPaths = ["/data/features/clusters.csv", "data/features/clusters.csv"];

loadClustersCsv(csvPaths).then(data => {
    globalData = parseData(data);
    TOP_GENRES = d3.groupSort(globalData.filter(d => d.primary_genre && d.primary_genre !== "nan"), g => -g.length, d => d.primary_genre).slice(0, 3);
    DECADES = Array.from(new Set(globalData.map(getDecadeLabel))).filter(Boolean).sort();
    orientMaps(globalData);
    computeFeatureZScores(globalData);
    populateGenreDropdown();
    renderPlot(false);
    setupEventListeners();
    renderClusterProfile(null);
    resetSelection();
}).catch(err => {
    console.error("Failed to load clusters CSV:", err);
});

document.addEventListener("themechange", () => {
    if (!globalData.length) return;
    updateColorDomain();
    dotsGroup.selectAll("circle.dot").attr("fill", d => getDotColor(d));
    updateLegendAndDocs();
});

function loadClustersCsv(paths) {
    return paths.reduce(
        (chain, path) => chain.catch(() => d3.csv(path)),
        Promise.reject(new Error("No CSV paths tried"))
    );
}

function parseData(data) {
    trailerMap.clear();

    data.forEach(d => {
        d.year = +d.year;
        d.cluster_all = +d.cluster_all;
        d.cluster_pacing = +d.cluster_pacing;
        d.cluster_audio = +d.cluster_audio;
        d.cluster_story = +d.cluster_story;
        d.cluster_visual = +d.cluster_visual;
        d.cluster_speech = +d.cluster_speech;
        d.cluster_dialogue = +d.cluster_dialogue;
        d.decade = (d.decade === "" || d.decade == null || d.decade === "nan") ? NaN : +d.decade;

        d.cluster_res_all = +d.cluster_res_all;
        d.cluster_res_pacing = +d.cluster_res_pacing;
        d.cluster_res_audio = +d.cluster_res_audio;
        d.cluster_res_story = +d.cluster_res_story;
        d.cluster_res_visual = +d.cluster_res_visual;
        d.cluster_res_speech = +d.cluster_res_speech;
        d.cluster_res_dialogue = +d.cluster_res_dialogue;

        for (const f of FEATURE_GROUPS.all) {
            if (d[f] !== undefined && d[f] !== "" && d[f] !== "nan") {
                d[f] = +d[f];
            }
        }

        const mods = ["all", "pacing", "audio", "story", "visual", "speech", "dialogue"];
        for (const m of mods) {
            for (const sp of ["base", "res"]) {
                const kx = `umap_${sp}_${m}_x`;
                const ky = `umap_${sp}_${m}_y`;
                if (d[kx] !== undefined && d[kx] !== "") d[kx] = +d[kx];
                if (d[ky] !== undefined && d[ky] !== "") d[ky] = +d[ky];
            }
        }
        d.umap_x_base = +(d.umap_x_base ?? d.umap_base_all_x);
        d.umap_y_base = +(d.umap_y_base ?? d.umap_base_all_y);
        d.umap_x_res = +(d.umap_x_res ?? d.umap_res_all_x);
        d.umap_y_res = +(d.umap_y_res ?? d.umap_res_all_y);

        trailerMap.set(d.imdb_id, d);
    });

    return data;
}

function populateGenreDropdown() {
    const genres = Array.from(
        new Set(globalData.map(d => d.primary_genre).filter(Boolean))
    ).sort();

    d3.select("#genre-select")
        .selectAll("option.genre-option")
        .data(genres, d => d)
        .join("option")
        .attr("class", "genre-option")
        .attr("value", d => d)
        .text(d => d);
}

function getClusterValue(d, modality = currentModality, space = currentSpace) {
    const col = space === "res" ? `cluster_res_${modality}` : `cluster_${modality}`;
    const val = d[col];
    return val !== undefined && val !== null && val !== "" ? +val : null;
}

const getClusterPalette = () => [
    cssVar("--c1"),
    cssVar("--c2"),
    cssVar("--c3"),
    cssVar("--c4"),
    cssVar("--c5"),
    cssVar("--c6"),
    cssVar("--c7"),
    cssVar("--c8"),
];

function updateColorDomain() {
    const doc = modalityDocs[currentModality] || modalityDocs.all;
    const spaceLabels = doc.labels?.[currentSpace] || doc.labels || {};
    const keys = Object.keys(spaceLabels).map(Number).sort((a, b) => a - b);
    const palette = getClusterPalette();
    colorScale.domain(keys).range(palette.slice(0, keys.length));
}

function getX(d, modality = currentModality, space = currentSpace) {
    const mod = currentMapMode === "fixed" ? "all" : modality;
    const col = `umap_${space}_${mod}_x`;
    if (Number.isFinite(d[col])) return d[col];
    return space === "res" ? d.umap_x_res : d.umap_x_base;
}

function getY(d, modality = currentModality, space = currentSpace) {
    const mod = currentMapMode === "fixed" ? "all" : modality;
    const col = `umap_${space}_${mod}_y`;
    if (Number.isFinite(d[col])) return d[col];
    return space === "res" ? d.umap_y_res : d.umap_y_base;
}

function getZoomedScales() {
    return {
        zx: currentTransform.rescaleX(baseXScale),
        zy: currentTransform.rescaleY(baseYScale)
    };
}

// Edge-aware title labels + movement trails for selected trailers
function updateSelectedOverlay(animate = false) {
    const { zx, zy } = getZoomedScales();
    const selectedItems = Array.from(selectedIds)
        .map(id => trailerMap.get(id))
        .filter(Boolean);

    const t = d3.transition().duration(animate ? 500 : 0).ease(d3.easeCubicInOut);

    // Sort top-to-bottom so nearby selected labels stagger vertically instead of overlapping
    const placed = selectedItems
        .map(d => ({ d, px: zx(getX(d)), py: zy(getY(d)) }))
        .sort((a, b) => a.py - b.py);

    for (let i = 1; i < placed.length; i++) {
        if (Math.abs(placed[i].px - placed[i - 1].px) < 140 && Math.abs(placed[i].py - placed[i - 1].py) < 16) {
            placed[i].py = placed[i - 1].py + 16;
        }
    }

    const applyPlacement = (sel) => {
        sel.each(function (p) {
            const cleanTitle = p.d.title.replace(/\s*\(\d{4}\)$/, "");
            const estTextW = cleanTitle.length * 6.5 + 16;
            const flipLeft = p.px + estTextW > width;
            const flipDown = p.py < 18;

            d3.select(this)
                .attr("x", flipLeft ? -12 : 12)
                .attr("y", flipDown ? 18 : 4)
                .attr("text-anchor", flipLeft ? "end" : "start")
                .text(cleanTitle);
        });
    };

    selectedLabelsGroup.selectAll("text.selected-label")
        .data(placed, p => p.d.imdb_id)
        .join(
            enter => enter.append("text")
                .attr("class", "selected-label")
                .attr("transform", p => `translate(${p.px},${p.py})`)
                .style("font-size", "11px")
                .style("font-weight", "600")
                .style("fill", "var(--ink, #111)")
                .style("paint-order", "stroke")
                .style("stroke", "var(--surface)")   // halo in the card color, so the label reads in light and dark
                .style("stroke-width", "3px")
                .call(applyPlacement),
            update => {
                update.call(applyPlacement);
                update.interrupt().transition(t)
                    .attr("transform", p => `translate(${p.px},${p.py})`);
                return update;
            },
            exit => exit.remove()
        );
}

function snapshotSelectedScreenPositions() {
    prevCoords.clear();
    const { zx, zy } = getZoomedScales();
    for (const id of selectedIds) {
        const d = trailerMap.get(id);
        if (!d) continue;
        prevCoords.set(id, { x: zx(getX(d)), y: zy(getY(d)) });
    }
}

function applySemanticZoom() {
    const { zx, zy } = getZoomedScales();

    dotsGroup.selectAll("circle.dot")
        .attr("cx", d => zx(getX(d)))
        .attr("cy", d => zy(getY(d)));

    prevCoords.clear();
    updateSelectedOverlay(false);
}

function positionTooltip(event, svgWrapperNode) {
    const [px, py] = d3.pointer(event, svgWrapperNode);
    const wrapperRect = svgWrapperNode.getBoundingClientRect();
    const tooltipNode = tooltip.node();

    const tipWidth = tooltipNode ? tooltipNode.offsetWidth : 180;
    const tipHeight = tooltipNode ? tooltipNode.offsetHeight : 44;

    const pad = 10;
    const offsetX = 12;
    const offsetY = 12;

    let left = px + offsetX;
    if (left + tipWidth + pad > wrapperRect.width) {
        left = px - tipWidth - offsetX;
    }
    left = Math.max(pad, Math.min(left, wrapperRect.width - tipWidth - pad));

    let top = py - tipHeight - offsetY;
    if (top < pad) {
        top = py + offsetY;
    }
    top = Math.max(pad, Math.min(top, wrapperRect.height - tipHeight - pad));

    tooltip
        .style("left", `${left}px`)
        .style("top", `${top}px`);
}

function renderPlot(animate = true) {
    updateColorDomain();

    const xExtent = d3.extent(globalData, d => getX(d));
    const yExtent = d3.extent(globalData, d => getY(d));
    const xPad = (xExtent[1] - xExtent[0]) * 0.04;
    const ySpan = yExtent[1] - yExtent[0];

    baseXScale = d3.scaleLinear().domain([xExtent[0] - xPad, xExtent[1] + xPad]).range([0, width]);
    baseYScale = d3.scaleLinear().domain([yExtent[0] - ySpan * 0.10, yExtent[1] + ySpan * 0.02]).range([height, 0]);

    const { zx, zy } = getZoomedScales();
    const svgWrapperNode = d3.select(".svg-wrapper").node();
    const t = d3.transition().duration(animate ? 500 : 0).ease(d3.easeCubicInOut);

    dotsGroup.selectAll("circle.dot")
        .data(globalData, d => d.imdb_id)
        .join(
            enter => enter.append("circle")
                .attr("class", "dot")
                .attr("cx", d => zx(getX(d)))
                .attr("cy", d => zy(getY(d)))
                .attr("r", 5)
                .attr("fill", d => getDotColor(d))
                .attr("opacity", 0.85)
                .on("mouseover", function (event, d) {
                    if (!filterPasses(d)) return;
                    tooltip
                        .html(`<strong>${d.title}</strong><br/><span style="color: var(--muted);">${d.primary_genre}, ${d.year}</span>`)
                        .style("opacity", 1);
                    positionTooltip(event, svgWrapperNode);
                })
                .on("mousemove", function (event) {
                    if (!filterPasses(d3.select(this).datum())) return;
                    positionTooltip(event, svgWrapperNode);
                })
                .on("mouseout", function () {
                    tooltip.style("opacity", 0);
                })
                .on("click", function (event, d) {
                    event.stopPropagation();
                    if (event.metaKey || event.ctrlKey) {
                        toggleMultiSelectTrailer(d);
                    } else {
                        selectSingleTrailer(d);
                    }
                }),
            update => {
                update.interrupt().transition(t)
                    .attr("cx", d => zx(getX(d)))
                    .attr("cy", d => zy(getY(d)))
                    .attr("fill", d => getDotColor(d));
                return update;
            },
            exit => exit.remove()
        );

    updateSelectionHighlight();
    applyFilters();
    updateSelectedOverlay(animate);
    updateLegendAndDocs();
}

function getLegendKey(d) {
    if (currentColorBy === "genre") {
        return genreKey(d);
    }
    if (currentColorBy === "decade") {
        return getDecadeLabel(d);
    }
    return getClusterValue(d);
}

function filterPasses(d) {
    if (selectedIds.has(d.imdb_id)) return true;
    const searchTerm = d3.select("#search-input").property("value").trim().toLowerCase();
    const matchesGenre = currentGenre === "all" || d.primary_genre === currentGenre;
    const matchesSearch = !searchTerm || (d.title && d.title.toLowerCase().includes(searchTerm));
    const matchesLegend = activeLegendKey === null || getLegendKey(d) === activeLegendKey;
    return matchesGenre && matchesSearch && matchesLegend;
}

function applyFilters() {
    const searchTerm = d3.select("#search-input").property("value").trim().toLowerCase();
    const hasSel = selectedIds.size > 0;

    dotsGroup.selectAll("circle.dot")
        .attr("opacity", d => {
            if (selectedIds.has(d.imdb_id)) return 1;
            const isMatch = filterPasses(d);
            if (!isMatch) return 0.08;
            return hasSel ? 0.3 : 0.85;
        })
        .attr("r", d => {
            if (selectedIds.has(d.imdb_id)) return selectedIds.size === 1 ? 9 : 7.5;
            if (!filterPasses(d)) return 3;
            return (searchTerm || activeLegendKey !== null) ? 6.5 : 5;
        })
        .attr("stroke", d => selectedIds.has(d.imdb_id) ? "var(--ink, #111)" : "none")
        .attr("stroke-width", d => selectedIds.has(d.imdb_id) ? 2.2 : 0)
        .style("pointer-events", d => filterPasses(d) ? "all" : "none");
}

function syncClusterProfile() {
    if (selectedIds.size > 0) {
        renderClusterProfile(null);
        return;
    }

    if (activeLegendKey !== null) {
        renderClusterProfile({
            mode: currentColorBy,
            key: activeLegendKey
        });
        return;
    }

    renderClusterProfile(null);
}

function updateSelectionHighlight() {
    const hasSel = selectedIds.size > 0;
    svg.classed("has-selection", hasSel);
    dotsGroup.selectAll("circle.dot")
        .classed("selected", d => selectedIds.has(d.imdb_id))
        .filter(d => selectedIds.has(d.imdb_id))
        .raise();
}

function resetView({ resetProjection = false } = {}) {
    let needsPlotRecompute = false;

    currentGenre = "all";
    activeLegendKey = null;
    d3.select("#genre-select").property("value", "all");
    d3.select("#search-input").property("value", "");

    if (resetProjection) {
        if (currentModality !== "all" || currentSpace !== "base" || currentColorBy !== "cluster" || currentMapMode !== "remap") {
            currentModality = "all";
            currentSpace = "base";
            currentColorBy = "cluster";
            currentMapMode = "remap";
            d3.select("#modality-select").property("value", "all");
            d3.select("#space-select").property("value", "base");
            d3.select("#color-by-select").property("value", "cluster");
            d3.select("#map-mode-select").property("value", "remap");
            needsPlotRecompute = true;
        }
    }

    resetSelection();
    syncClusterProfile();
    tooltip.style("opacity", 0);

    if (needsPlotRecompute) {
        renderPlot(true);
    } else {
        updateLegendAndDocs();
        applyFilters();
    }

    svg.transition()
        .duration(400)
        .call(zoomBehavior.transform, d3.zoomIdentity);
}

function resetSelection() {
    selectedIds.clear();
    prevCoords.clear();
    workspace.classed("drawer-open", false);
    updateSelectionHighlight();
    applyFilters();
    updateSelectedOverlay(false);
    syncClusterProfile();

    d3.select("#detail-title").text("Pick a trailer");
    d3.select("#detail-meta").text("");
    d3.select("#detail-clusters").style("display", null).selectAll("*").remove();
    d3.select("#multi-select-list").remove();
    d3.select("#similar-trailers-section").remove();
    d3.select("#imdb-link").style("display", "none");
    d3.select("#trailer-player").attr("src", "");
    d3.select("#trailer-player-container").style("display", "none");
    d3.select("#trailer-view-link").style("display", "none");
}

function updateLegendAndDocs() {
    const doc = modalityDocs[currentModality] || modalityDocs.all;
    d3.select("#info-tooltip-trigger").attr("title", doc.desc);

    let entries = [];
    let getItemColor = d => colorScale(d.key);

    if (currentColorBy === "cluster") {
        const spaceLabels = doc.labels?.[currentSpace] || {};
        const validIds = new Set(Object.keys(spaceLabels).map(Number));
        if (activeLegendKey !== null && !validIds.has(activeLegendKey)) {
            activeLegendKey = null;
        }
        d3.select("#legend-title").text(`${doc.title} Archetypes`);
        entries = Object.entries(spaceLabels).map(([clusterId, label]) => ({
            key: +clusterId,
            label
        }));
        getItemColor = d => colorScale(d.key);
    } else if (currentColorBy === "genre") {
        d3.select("#legend-title").text("Colored by Primary Genre");
        entries = [...TOP_GENRES, "Other"].map(g => ({ key: g, label: g }));
        getItemColor = d => genreColorScale(d.key);
    } else if (currentColorBy === "decade") {
        d3.select("#legend-title").text("Colored by Decade");
        entries = DECADES.map(dec => ({ key: dec, label: dec }));
        getItemColor = d => decadeColorScale(d.key);
    }

    const items = d3.select("#legend-items")
        .selectAll("div.legend-item")
        .data(entries, d => d.key)
        .join(
            enter => {
                const row = enter.append("div")
                    .attr("class", "legend-item")
                    .style("cursor", "pointer");
                row.append("div").attr("class", "legend-color");
                row.append("span");
                return row;
            },
            update => update,
            exit => exit.remove()
        );

    items
        .classed("active", d => activeLegendKey === d.key)
        .classed("dimmed", d => activeLegendKey !== null && activeLegendKey !== d.key)
        .style("opacity", d => (activeLegendKey !== null && activeLegendKey !== d.key) ? 0.45 : 1)
        .style("font-weight", d => activeLegendKey === d.key ? "600" : "400")
        .on("click", function (event, d) {
            event.stopPropagation();
            activeLegendKey = activeLegendKey === d.key ? null : d.key;
            if (selectedIds.size > 0) {
                resetSelection();
            }
            updateLegendAndDocs();
            applyFilters();
            syncClusterProfile();
        });

    items.select(".legend-color")
        .style("background", d => getItemColor(d));

    items.select("span")
        .text(d => d.label);
}

function setupEventListeners() {
    d3.select("#modality-select").on("change", function () {
        if (currentMapMode !== "fixed" && selectedIds.size > 0) {
            snapshotSelectedScreenPositions();
        } else {
            prevCoords.clear();
        }

        currentModality = this.value;
        activeLegendKey = null;

        if (currentMapMode !== "fixed") {
            currentTransform = d3.zoomIdentity;
            svg.property("__zoom", d3.zoomIdentity);
        }

        renderPlot(true);
        syncClusterProfile();
        refreshDrawerFromSelection();
    });

    d3.select("#space-select").on("change", function () {
        if (selectedIds.size > 0) snapshotSelectedScreenPositions();
        currentSpace = this.value;
        currentTransform = d3.zoomIdentity;
        svg.property("__zoom", d3.zoomIdentity);
        updateColorDomain();
        renderPlot(true);
        syncClusterProfile();
        refreshDrawerFromSelection();
    });

    d3.select("#color-by-select").on("change", function () {
        currentColorBy = this.value;
        activeLegendKey = null;
        renderPlot(true);
        syncClusterProfile();
    });

    d3.select("#map-mode-select").on("change", function () {
        if (selectedIds.size > 0) snapshotSelectedScreenPositions();
        currentMapMode = this.value;
        currentTransform = d3.zoomIdentity;
        svg.property("__zoom", d3.zoomIdentity);
        renderPlot(true);
    });

    d3.select("#genre-select").on("change", function () {
        currentGenre = this.value;
        applyFilters();
    });

    d3.select("#search-input").on("input", function () {
        applyFilters();
    });

    d3.select("#reset-btn").on("click", function () {
        resetView({ resetProjection: true });
    });
}

function selectSingleTrailer(item) {
    activeLegendKey = null;
    selectedIds = new Set([item.imdb_id]);
    updateLegendAndDocs();
    updateSelectionHighlight();
    applyFilters();
    updateSelectedOverlay(false);
    syncClusterProfile();
    refreshDrawerFromSelection();
    zoomToTrailerNeighborhood(item);
}

function toggleMultiSelectTrailer(item) {
    activeLegendKey = null;
    updateLegendAndDocs();
    if (selectedIds.has(item.imdb_id)) {
        selectedIds.delete(item.imdb_id);
    } else {
        selectedIds.add(item.imdb_id);
    }

    if (selectedIds.size === 0) {
        resetSelection();
        return;
    }

    updateSelectionHighlight();
    applyFilters();
    updateSelectedOverlay(false);
    syncClusterProfile();
    refreshDrawerFromSelection();
}

function refreshDrawerFromSelection() {
    if (selectedIds.size === 0) return;

    workspace.classed("drawer-open", true);
    const items = Array.from(selectedIds).map(id => trailerMap.get(id)).filter(Boolean);

    // --- MULTI-SELECT VIEW (2+ trailers) ---
    if (items.length > 1) {
        d3.select("#multi-select-list").remove();
        d3.select("#similar-trailers-section").remove();

        d3.select("#detail-title").text(`${items.length} Trailers Selected`);
        d3.select("#detail-meta").text("Cmd/Ctrl + Click dots to add or remove");
        d3.select("#detail-clusters").style("display", "none");
        d3.select("#imdb-link").style("display", "none");
        d3.select("#trailer-player").attr("src", "");
        d3.select("#trailer-player-container").style("display", "none");
        d3.select("#trailer-view-link").style("display", "none");

        const host = d3.select("#detail-clusters").node().parentNode;
        const modTitle = (modalityDocs[currentModality] || modalityDocs.all).title;

        const listDiv = d3.select(host)
            .append("div")
            .attr("id", "multi-select-list")
            .style("margin-top", "12px")
            .style("display", "flex")
            .style("flex-direction", "column")
            .style("gap", "8px");

        items.forEach(item => {
            const cId = getClusterValue(item, currentModality, currentSpace);
            const cLabel = getClusterLabel(currentModality, cId, currentSpace);

            const card = listDiv.append("div")
                .style("padding", "8px 10px")
                .style("border", "1px solid var(--border)")
                .style("border-radius", "8px")
                .style("display", "flex")
                .style("justify-content", "space-between")
                .style("align-items", "flex-start")
                .style("gap", "8px")
                .style("cursor", "pointer")
                .on("click", () => selectSingleTrailer(item));

            const info = card.append("div");
            info.append("div")
                .style("font-weight", "600")
                .style("font-size", "0.875rem")
                .text(item.title.replace(/\s*\(\d{4}\)$/, ""));
            info.append("div")
                .style("font-size", "0.75rem")
                .style("color", "var(--muted)")
                .text(`${item.year}, ${item.primary_genre}`);
            info.append("div")
                .style("font-size", "0.75rem")
                .style("margin-top", "3px")
                .text(`${modTitle}: ${cLabel}`);

            card.append("button")
                .attr("type", "button")
                .style("border", "none")
                .style("background", "transparent")
                .style("cursor", "pointer")
                .style("font-size", "1rem")
                .style("line-height", "1")
                .style("color", "var(--muted)")
                .text("×")
                .on("click", (ev) => {
                    ev.stopPropagation();
                    toggleMultiSelectTrailer(item);
                });
        });
        return;
    }

    // --- SINGLE TRAILER VIEW (1 trailer) — preserves all details + Top 5 Similar ---
    const item = items[0];
    d3.select("#multi-select-list").remove();
    d3.select("#detail-clusters").style("display", null);

    d3.select("#detail-title").text(item.title.replace(/\s*\(\d{4}\)$/, ""));
    d3.select("#detail-meta").text(`${item.year}, ${item.primary_genre}`);

    const rowsData = detailModalities.map(m => {
        const cluster = getClusterValue(item, m.key, currentSpace);
        const description = getClusterLabel(m.key, cluster, currentSpace);
        return { ...m, description };
    });

    const rows = d3.select("#detail-clusters")
        .selectAll("div.modality-row")
        .data(rowsData, d => d.key)
        .join(
            enter => {
                const row = enter.append("div")
                    .attr("class", d => d.key === "all" ? "modality-row is-overall" : "modality-row");
                row.append("span").attr("class", "modality-row-label");
                row.append("span").attr("class", "modality-row-value");
                return row;
            },
            update => update,
            exit => exit.remove()
        );

    rows.select("span.modality-row-label").text(d => d.label);
    rows.select("span.modality-row-value")
        .attr("title", d => d.description)
        .text(d => d.description);

    d3.select("#imdb-link")
        .style("display", "inline-flex")
        .attr("href", `https://www.imdb.com/title/${item.imdb_id}/`);

    d3.select("#trailer-view-link")
        .style("display", "block")
        .attr("href", `trailerView.html?id=${encodeURIComponent(item.imdb_id)}`);

    // if (item.youtube_id && item.youtube_id !== "" && item.youtube_id !== "undefined") {
    //     d3.select("#trailer-player")
    //         .attr("src", `https://www.youtube.com/embed/${item.youtube_id}`);
    //     d3.select("#trailer-player-container")
    //         .style("display", "block");
    // } else {
    //     d3.select("#trailer-player").attr("src", "");
    //     d3.select("#trailer-player-container")
    //         .style("display", "none");
    // }
    d3.select("#trailer-player").attr("src", "");
    d3.select("#trailer-player-container").style("display", "none");

    // Top 5 Similar Trailers based on currently selected feature/modality
    d3.select("#similar-trailers-section").remove();
    const similar = getTopSimilarTrailers(item, currentModality, 5);
    const clustersNode = d3.select("#detail-clusters").node();
    if (similar.length && clustersNode && clustersNode.parentNode) {
        const modTitle = (modalityDocs[currentModality] || modalityDocs.all).title;
        const simBox = d3.select(clustersNode.parentNode)
            .append("div")
            .attr("id", "similar-trailers-section")
            .style("margin-top", "14px")
            .style("padding-top", "10px")
            .style("border-top", "1px solid var(--border)");

        simBox.append("div")
            .style("font-weight", "600")
            .style("font-size", "0.8125rem")
            .style("margin-bottom", "6px")
            .text(`Top 5 Most Similar (${modTitle})`);

        similar.forEach(({ item: simItem }, idx) => {
            const row = simBox.append("div")
                .style("display", "flex")
                .style("justify-content", "space-between")
                .style("align-items", "center")
                .style("padding", "6px 6px")
                .style("margin", "0 -6px")
                .style("border-radius", "6px")
                .style("font-size", "0.8rem")
                .style("cursor", "pointer")
                .style("transition", "background-color 0.12s ease")
                .on("mouseover", function () {
                    d3.select(this).style("background-color", "var(--page)");

                    dotsGroup.selectAll("circle.dot")
                        .filter(d => d.imdb_id === simItem.imdb_id)
                        .attr("r", 9)
                        .attr("opacity", 1)
                        .attr("stroke", "var(--matched)")
                        .attr("stroke-width", 2.5)
                        .raise();
                })
                .on("mouseout", function () {
                    d3.select(this).style("background-color", "transparent");
                    applyFilters();
                    updateSelectionHighlight();
                })
                .on("click", () => selectSingleTrailer(simItem));

            row.append("span")
                .style("overflow", "hidden")
                .style("text-overflow", "ellipsis")
                .style("white-space", "nowrap")
                .style("padding-right", "8px")
                .text(`${simItem.title.replace(/\s*\(\d{4}\)$/, "")} (${simItem.year})`);

            row.append("span")
                .style("color", "var(--muted)")
                .style("font-size", "0.75rem")
                .style("font-weight", "600")
                .style("flex-shrink", "0")
                .text(`#${idx + 1}`);
        });
    }
}

function getTopCounts(items, accessor, limit = 3) {
    const counts = new Map();
    for (const item of items) {
        const raw = accessor(item);
        if (raw == null) continue;
        const val = String(raw).trim();
        if (!val || ["nan", "none", "null", "unknown"].includes(val.toLowerCase())) continue;
        counts.set(val, (counts.get(val) || 0) + 1);
    }
    return Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit);
}

function getModalitySignatures(members) {
    if (!members || members.length === 0) return "";

    const modalities = [
        { key: "pacing", name: "Pacing" },
        { key: "audio", name: "Sound" },
        { key: "story", name: "Story" },
        { key: "visual", name: "Visuals" },
        { key: "speech", name: "Speech" },
        { key: "dialogue", name: "Dialogue" }
    ];

    const items = modalities
        .filter(m => m.key !== currentModality)
        .map(m => {
            const counts = getTopCounts(
                members,
                d => getClusterValue(d, m.key, currentSpace),
                1
            );
            if (!counts.length) return null;

            const [domId, count] = counts[0];
            return {
                name: m.name,
                pct: Math.round((count / members.length) * 100),
                label: getClusterLabel(m.key, +domId, currentSpace)
            };
        })
        .filter(Boolean)
        .sort((a, b) => b.pct - a.pct);

    if (!items.length) return "";

    const cards = items.map(item => {
        const barColor = item.pct >= 70 ? "var(--ink-2)" : "var(--muted)";   // theme colors, not a blue that means nothing here
        return `
            <div style="background: rgba(255, 255, 255, 0.03); border: 1px solid var(--border); border-radius: 6px; padding: 8px 10px; display: flex; flex-direction: column; gap: 4px;">
                <div style="display: flex; justify-content: space-between; align-items: baseline; font-size: 0.72rem;">
                    <span style="color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; font-weight: 600;">${item.name}</span>
                    <span style="color: var(--ink); font-weight: 600;">${item.pct}%</span>
                </div>
                <div style="width: 100%; height: 4px; background: var(--grid); border-radius: 2px; overflow: hidden;">
                    <div style="width: ${item.pct}%; height: 100%; background: ${barColor}; border-radius: 2px;"></div>
                </div>
                <div style="font-size: 0.75rem; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${item.label}">
                    ${item.label}
                </div>
            </div>
        `;
    });

    return `
        <div style="margin-top: 10px; display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px;">
            ${cards.join("")}
        </div>
    `;
}

// ---- style profile: plain numbers for the group's own features, and who ends up in it ----
const num = (d, k) => { const v = +d[k]; return Number.isFinite(v) ? v : null; };
const median = (rows, f) => d3.median(rows, f);
// "action on screen": mean z-score of the action picture tags; shown as a share of all trailers, not a raw score
const ACTION = ["c_explosion_mean", "c_gun_mean", "c_fight_mean", "c_chase_mean", "c_running_mean", "c_scream_mean"];
const actionScore = d => d3.mean(ACTION, k => d[`_z_${k}`]);
const pctile = (f, v) => Math.round(100 * d3.mean(globalData, d => f(d) < v));
const fmtN = (dp, unit = "") => v => `${d3.format(`.${dp}f`)(v)}${unit}`;
const fmtP = v => `${Math.round(100 * v)}%`;
// [label, accessor, formatter] per feature group; "rank" rows read "more than X% of trailers"
const STYLE_STATS = {
    all: [["cuts per minute", d => num(d, "cuts_per_min"), fmtN(0)], ["typical shot", d => num(d, "shot_len_median"), fmtN(1, " s")],
          ["action on screen", actionScore, null, "rank"]],
    pacing: [["cuts per minute", d => num(d, "cuts_per_min"), fmtN(0)], ["typical shot", d => num(d, "shot_len_median"), fmtN(1, " s")],
             ["shots in the trailer", d => num(d, "n_shots"), fmtN(0)]],
    audio: [["loudness", d => num(d, "rms_mean_db"), fmtN(0, " dB")], ["quiet moments", d => num(d, "quiet_frac"), fmtP],
            ["hits and beats per second", d => num(d, "onset_rate"), fmtN(1)]],
    story: [["footage from the film", d => num(d, "match_rate"), fmtP], ["average spot in the film", d => num(d, "story_mean"), fmtP],
            ["shots from the last quarter", d => num(d, "final_act_share"), fmtP]],
    dialogue: [["words per shot", d => num(d, "dlg_words_per_shot"), fmtN(1)], ["negative lines", d => num(d, "dlg_neg_share"), fmtP]],
    visual: [["action on screen", actionScore, null, "rank"], ["shot width", d => num(d, "scale_width_mean"), null, "rank"]],
    speech: [["time with talking", d => num(d, "speech_share"), fmtP], ["words per minute", d => num(d, "words_per_min"), fmtN(0)],
             ["lines over their own scene", d => num(d, "sync_rate"), fmtP]],
};
function styleStatsHtml(members) {
    const rows = (STYLE_STATS[currentModality] || []).map(([label, f, fmt, kind]) => {
        const v = median(members, f), all = median(globalData, f);
        if (v == null) return "";
        if (kind === "rank") return `<div>${label}: more than <b>${pctile(f, v)}%</b> of trailers</div>`;
        return `<div>${label}: <b>${fmt(v)}</b> <span style="color: var(--muted);">(all trailers ${fmt(all)})</span></div>`;
    }).join("");
    return `<div style="display: flex; flex-wrap: wrap; gap: 4px 18px; margin: 4px 0 8px;">${rows}</div>`;
}
// tiny bars: share of each decade's (genre's) trailers that are in this style; dashed line = share overall
function shareBars(host, title, groups, inStyle, W = 250) {
    const H = 96, m = { l: 4, r: 4, t: 16, b: 18 };
    const overall = d3.mean(globalData, inStyle);
    const rows = groups.map(([k, g]) => ({ k, v: d3.mean(g, inStyle), n: g.length }));
    const x = d3.scaleBand(rows.map(r => r.k), [m.l, W - m.r]).padding(0.25), y = d3.scaleLinear([0, 1], [H - m.b, m.t]);
    const cell = host.append("div");
    cell.append("div").style("font-size", "12px").style("color", "var(--ink-2)").text(title);
    const svg = cell.append("svg").attr("width", W).attr("height", H).attr("role", "img").attr("aria-label", title);
    svg.selectAll("rect").data(rows).join("rect").attr("x", r => x(r.k)).attr("width", x.bandwidth())
        .attr("y", r => y(r.v)).attr("height", r => y(0) - y(r.v)).attr("rx", 2).attr("fill", "var(--ink-2)")
        .append("title").text(r => `${r.k}: ${fmtP(r.v)} of ${r.n} trailers`);
    svg.selectAll("text.v").data(rows).join("text").attr("class", "v").attr("x", r => x(r.k) + x.bandwidth() / 2).attr("y", r => y(r.v) - 3)
        .attr("text-anchor", "middle").style("font-size", "10px").style("fill", "var(--muted)").text(r => fmtP(r.v));
    svg.selectAll("text.k").data(rows).join("text").attr("class", "k").attr("x", r => x(r.k) + x.bandwidth() / 2).attr("y", H - 5)
        .attr("text-anchor", "middle").style("font-size", "10px").style("fill", "var(--muted)").text(r => r.k);
    svg.append("line").attr("x1", m.l).attr("x2", W - m.r).attr("y1", y(overall)).attr("y2", y(overall))
        .attr("stroke", "var(--muted)").attr("stroke-dasharray", "3,3");
}
const GENRE_SHORT = { Biography: "Bio", Adventure: "Adv." };
function drawStyleShares(container, clusterId) {
    const inStyle = d => getClusterValue(d, currentModality, currentSpace) === clusterId ? 1 : 0;
    const host = container.append("div").style("display", "flex").style("flex-wrap", "wrap").style("gap", "8px 24px");
    // decades with at least 10 trailers (the 1930s to 1950s have 1 to 13)
    const byDec = d3.groups(globalData, getDecadeLabel).filter(([k, g]) => k && g.length >= 10).sort((a, b) => d3.ascending(a[0], b[0]))
        .map(([k, g]) => [k.replace(/^19|^20/, "'"), g]);
    shareBars(host, "Share of each decade's trailers in this style", byDec, inStyle);
    // genres with at least 30 trailers, biggest first
    const byGenre = d3.groups(globalData.filter(d => d.primary_genre && d.primary_genre !== "nan"), d => d.primary_genre)
        .filter(([, g]) => g.length >= 30).sort((a, b) => b[1].length - a[1].length).map(([k, g]) => [GENRE_SHORT[k] || k, g]);
    shareBars(host, "Share of each genre's trailers in this style", byGenre, inStyle, 320);
}

function renderClusterProfile(target) {
    const container = d3.select("#cluster-profile");
    if (!target || target.key == null) {
        container.style("display", "none").html("");
        d3.select("#legend-hint").style("display", "block");
        return;
    }

    d3.select("#legend-hint").style("display", "none");
    container.style("display", "block");

    let members = [];
    let heading = "";
    let breakdownHtml = "";

    if (target.mode === "cluster") {
        const clusterId = +target.key;
        if (!Number.isFinite(clusterId)) {
            container.html("");
            return;
        }
        members = globalData.filter(d => getClusterValue(d, currentModality, currentSpace) === clusterId);
        heading = getClusterLabel(currentModality, clusterId, currentSpace);
        breakdownHtml = `<div><strong>${heading}</strong></div>`;
    } else if (target.mode === "genre") {
        members = globalData.filter(d => {
            const g = d.primary_genre && d.primary_genre !== "nan" ? d.primary_genre : "Unknown";
            return g === target.key;
        });
        heading = `Genre: ${target.key}`;

        const topDecades = getTopCounts(members, d => getDecadeLabel(d), 2)
            .map(([dec, c]) => `${dec} (${c})`)
            .join(", ");
        const clusterSplit = getTopCounts(
            members,
            d => getClusterLabel(currentModality, getClusterValue(d, currentModality, currentSpace), currentSpace),
            3
        )
            .map(([lbl, c]) => `${lbl} (${c})`)
            .join(", ");

        breakdownHtml = `
            <div style="display: flex; flex-wrap: wrap; gap: 16px; margin-top: 2px;">
                <div><strong>Top Decades:</strong> ${topDecades || "N/A"}</div>
                <div><strong>Archetype Split:</strong> ${clusterSplit || "N/A"}</div>
            </div>
        `;
    } else if (target.mode === "decade") {
        members = globalData.filter(d => getDecadeLabel(d) === target.key);
        heading = `Decade: ${target.key}`;

        const topGenres = getTopCounts(members, d => d.primary_genre, 3)
            .map(([g, c]) => `${g} (${c})`)
            .join(", ");
        const clusterSplit = getTopCounts(
            members,
            d => getClusterLabel(currentModality, getClusterValue(d, currentModality, currentSpace), currentSpace),
            3
        )
            .map(([lbl, c]) => `${lbl} (${c})`)
            .join(", ");

        breakdownHtml = `
            <div style="display: flex; flex-wrap: wrap; gap: 16px; margin-top: 2px;">
                <div><strong>Top Genres:</strong> ${topGenres || "N/A"}</div>
                <div><strong>Archetype Split:</strong> ${clusterSplit || "N/A"}</div>
            </div>
        `;
    }

    const pct = globalData.length ? ((members.length / globalData.length) * 100).toFixed(1) : "0.0";
    const modalityProfileHtml = getModalitySignatures(members);

    container.html(`
        <div style="padding-top: 10px; border-top: 1px solid var(--border); font-size: 0.8125rem;">
            <div style="display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-bottom: 4px;">
                ${breakdownHtml}
                <span style="color: var(--muted); margin-left: auto;">
                    <strong style="color: var(--ink);">${members.length}</strong> trailers (${pct}% of dataset)
                </span>
            </div>
            ${target.mode === "cluster" ? styleStatsHtml(members) + '<div id="style-shares"></div>' : ""}
            ${modalityProfileHtml ? `<div style="font-size: 12px; color: var(--ink-2); margin: 10px 0 4px;">On the other feature maps, most of these trailers are</div>${modalityProfileHtml}` : ""}
        </div>
    `);
    if (target.mode === "cluster") drawStyleShares(container.select("#style-shares"), +target.key);
}