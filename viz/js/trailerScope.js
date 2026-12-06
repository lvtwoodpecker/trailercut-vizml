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
const currentSpace = "base";   // the trailers' own features (the genre/decade-removed version is no longer shown)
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
// Genre: every IMDb genre a film has (not primary_genre, which is just the alphabetically first one, so
// Thriller, Romance and Sci-Fi were never anyone's). A film has several genres, so a dot can't wear one
// genres: the Genre filter and the genre bars in a group's profile (dots are never colored by genre)
const N_GENRES = 11;   // menus and bars show the 11 genres with the most films (11th is Horror, 110)
let GENRES = [];   // [genre, n films], most films first, top N_GENRES
const genreList = d => d.genreList || [];
const genreText = d => genreList(d).join(", ");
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
    if (currentColorBy === "decade") return decadeColorScale(key);
    return colorScale(key);
}

// Zoom only on a pinch, so the map never traps a page scroll (the home page embeds this page full screen).
// A trackpad pinch arrives as a wheel event with ctrlKey (Chrome, Firefox, Edge); Ctrl or Cmd + mouse wheel
// does the same. Plain wheel and one-finger swipes scroll the page (touch-action pan-y); two fingers pinch.
// Mouse drag still pans.
const SVG_W = width + margin.left + margin.right, SVG_H = height + margin.top + margin.bottom;
const isZoomWheel = e => e.ctrlKey || e.metaKey;
const zoomBehavior = d3.zoom()
    .scaleExtent([1, 12])
    .extent([[0, 0], [SVG_W, SVG_H]])
    .translateExtent([[0, 0], [SVG_W, SVG_H]])   // can't pan the map out of its frame
    .filter(event => {
        if (event.type === "wheel") return isZoomWheel(event);
        if (event.type.startsWith("touch")) return event.touches.length >= 2;
        return !event.ctrlKey && !event.button;   // Ctrl/Cmd+click pins trailers, so it doesn't start a pan
    })
    // pinch deltas are small and many, a mouse notch is ~100: cap a notch at about 1.4x
    .wheelDelta(e => -Math.max(-50, Math.min(50, e.deltaY * (e.deltaMode === 1 ? 20 : 1))) * 0.01)
    .on("start", event => { if (event.sourceEvent?.type === "mousedown") svg.style("cursor", "grabbing"); })
    .on("zoom", (event) => {
        currentTransform = event.transform;
        applySemanticZoom();
    })
    .on("end", () => svg.style("cursor", "grab"));

svg.call(zoomBehavior)
    .style("touch-action", "pan-y")
    // at the zoom limit d3 lets the wheel through: keep a pinch from zooming the whole page or, embedded,
    // from reading as a scroll to the next section
    .on("wheel.pinchguard", event => {
        if (!isZoomWheel(event)) return;
        event.preventDefault();
        event.stopPropagation();
    }, { passive: false });

// Safari on a Mac sends a trackpad pinch as gesture events, not ctrl+wheel. Use them only there: on touch
// screens d3 already handles the two fingers.
(function safariPinch() {
    const node = svg.node();
    let k0 = 1, touching = false;
    node.addEventListener("touchstart", () => { touching = true; }, { passive: true });
    node.addEventListener("touchend", e => { touching = e.touches.length > 0; }, { passive: true });
    node.addEventListener("gesturestart", e => { e.preventDefault(); k0 = currentTransform.k; });
    node.addEventListener("gesturechange", e => {
        e.preventDefault();
        if (touching) return;
        const [px, py] = d3.pointer(e, node);
        svg.call(zoomBehavior.scaleTo, k0 * e.scale, [px, py]);
    });
    node.addEventListener("gestureend", e => e.preventDefault());
})();

// small "Reset zoom" button on the map, shown only while zoomed or panned
d3.select("#zoom-reset").on("click", () => svg.transition().duration(400).call(zoomBehavior.transform, d3.zoomIdentity));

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
    visual: ["scale_width_mean", ...CONCEPTS.map(c => `c_${c}_mean`)],
    // Dialogue density (cluster.py MAPS["talk"]): how much the trailer talks, 2 groups
    talk: ["speech_share", "words_per_min"]
};
// "all" clusters every feature, including dialogue mood and the line matching that no single map shows
FEATURE_GROUPS.all = [...new Set([...Object.values(FEATURE_GROUPS).flat(),
    "dlg_words_per_shot", "dlg_sentiment_mean", "dlg_sentiment_std", "dlg_neg_share", "lines_found", "sync_rate"])];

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
        labels: {
            base: { 0: "Light-hearted", 1: "Intense" },
            res: { 0: "Intense", 1: "Light-hearted" }
        }
    },
    pacing: {
        title: "Pacing",
        labels: {
            base: { 0: "Slow-cut", 1: "Fast-cut" },
            res: { 0: "Fast-cut", 1: "Slow-cut" }
        }
    },
    audio: {
        title: "Sound",
        labels: {
            base: { 0: "Dynamic / Quiet-to-Loud", 1: "Loud / Steady Mix" },
            res: { 0: "Loud / Steady Mix", 1: "Dynamic / Quiet-to-Loud" }
        }
    },
    story: {
        title: "Story",
        labels: {
            base: { 0: "Early-Act / Setup-Leaning", 1: "Late-Act / Climax-Leaning" },
            res: { 0: "Late-Act / Climax-Leaning", 1: "Early-Act / Setup-Leaning" }
        }
    },
    visual: {
        title: "Visuals",
        labels: {
            base: { 0: "Low-Action / Grounded Cues", 1: "Action & Intensity Cues" },
            res: { 0: "Low-Action / Grounded Cues", 1: "Action & Intensity Cues" }
        }
    },
    talk: {
        title: "Dialogue density",
        labels: {
            base: { 0: "Quiet", 1: "Talky" },
            res: { 0: "Talky", 1: "Quiet" }
        }
    }
};

const detailModalities = [
    { key: "all", label: "All" },
    { key: "pacing", label: "Pacing" },
    { key: "audio", label: "Sound" },
    { key: "story", label: "Story" },
    { key: "visual", label: "Visuals" },
    { key: "talk", label: "Dialogue density" }
];

const csvPaths = ["/data/features/clusters.csv", "data/features/clusters.csv"];

loadClustersCsv(csvPaths).then(data => {
    globalData = parseData(data);
    GENRES = d3.rollups(globalData.flatMap(genreList), v => v.length, g => g).sort((a, b) => b[1] - a[1] || d3.ascending(a[0], b[0])).slice(0, N_GENRES);
    DECADES = Array.from(new Set(globalData.map(getDecadeLabel))).filter(Boolean).sort();
    orientMaps(globalData);
    computeFeatureZScores(globalData);
    populateGenreDropdown();
    // the browser can restore old menu choices on reload or Back; show the state the page actually starts in
    d3.select("#map-mode-select").property("value", currentMapMode);
    d3.select("#modality-select").property("value", currentModality);
    d3.select("#color-by-select").property("value", currentColorBy);
    d3.select("#genre-select").property("value", currentGenre);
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
    syncClusterProfile();   // the profile's bars use the theme's colors too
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
        d.cluster_talk = +d.cluster_talk;
        d.decade = (d.decade === "" || d.decade == null || d.decade === "nan") ? NaN : +d.decade;
        d.genreList = (d.genres || "").split("|").map(g => g.trim()).filter(g => g && g !== "nan");

        d.cluster_res_all = +d.cluster_res_all;
        d.cluster_res_pacing = +d.cluster_res_pacing;
        d.cluster_res_audio = +d.cluster_res_audio;
        d.cluster_res_story = +d.cluster_res_story;
        d.cluster_res_visual = +d.cluster_res_visual;
        d.cluster_res_talk = +d.cluster_res_talk;

        for (const f of FEATURE_GROUPS.all) {
            if (d[f] !== undefined && d[f] !== "" && d[f] !== "nan") {
                d[f] = +d[f];
            }
        }

        const mods = ["all", "pacing", "audio", "story", "visual", "talk"];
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
    d3.select("#genre-select")
        .selectAll("option.genre-option")
        .data(GENRES, d => d[0])
        .join("option")
        .attr("class", "genre-option")
        .attr("value", d => d[0])
        .text(([g, n]) => `${g} (${n})`);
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

// The zoom transform lives in the whole SVG's coordinates (margins included, where the pointer is measured);
// the dots live in the plot area, shifted by the margins. Rescale in SVG coordinates and shift back, so the
// spot under the fingers or cursor stays put while zooming.
function getZoomedScales() {
    const shift = (scale, off, size, rescale) => {
        const z = rescale(scale.copy().range(scale.range().map(r => r + off)));
        return d3.scaleLinear().domain(z.domain()).range(size);
    };
    return {
        zx: shift(baseXScale, margin.left, [0, width], s => currentTransform.rescaleX(s)),
        zy: shift(baseYScale, margin.top, [height, 0], s => currentTransform.rescaleY(s))
    };
}

// UMAP axes along the left and bottom of the plot: thin, in the grid color, tick marks without numbers
// (UMAP units mean nothing); they follow zoom and pan, so they always frame what is on screen
const axesGroup = plotArea.insert("g", ":first-child").attr("class", "umap-axes").attr("aria-hidden", "true");
const xAxisG = axesGroup.append("g").attr("transform", `translate(0,${height})`);
const yAxisG = axesGroup.append("g");
axesGroup.append("text").attr("class", "umap-label").attr("x", width).attr("y", height + 20)
    .attr("text-anchor", "end").text("UMAP 1");
axesGroup.append("text").attr("class", "umap-label").attr("transform", "translate(-12,0) rotate(-90)")
    .attr("text-anchor", "end").text("UMAP 2");

// dots and trails stay inside the axes when zoomed in
svg.append("defs").append("clipPath").attr("id", "plot-clip")
    .append("rect").attr("x", 0).attr("y", 0).attr("width", width).attr("height", height);
trailsGroup.attr("clip-path", "url(#plot-clip)");
dotsGroup.attr("clip-path", "url(#plot-clip)");

function drawAxes() {
    const { zx, zy } = getZoomedScales();
    xAxisG.call(d3.axisBottom(zx).ticks(10).tickSize(4).tickSizeOuter(0).tickFormat(""));
    yAxisG.call(d3.axisLeft(zy).ticks(7).tickSize(4).tickSizeOuter(0).tickFormat(""));
    const zoomed = currentTransform.k !== 1 || currentTransform.x !== 0 || currentTransform.y !== 0;
    d3.select("#zoom-reset").property("hidden", !zoomed);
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

    drawAxes();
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
    drawAxes();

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
                        .html(`<strong>${d.title}</strong><br/><span style="color: var(--muted);">${d.year}, ${genreText(d)}</span>`)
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
    if (currentColorBy === "decade") {
        return getDecadeLabel(d);
    }
    return getClusterValue(d);
}

function filterPasses(d) {
    if (selectedIds.has(d.imdb_id)) return true;
    const searchTerm = d3.select("#search-input").property("value").trim().toLowerCase();
    const matchesGenre = currentGenre === "all" || genreList(d).includes(currentGenre);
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
        svg.transition()
            .duration(400)
            .call(zoomBehavior.transform, d3.zoomIdentity);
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
        // back to how the page opens (Fixed map), not Remap: the menu and the dots must agree
        if (currentModality !== "all" || currentColorBy !== "cluster" || currentMapMode !== "fixed") {
            currentModality = "all";
            currentColorBy = "cluster";
            currentMapMode = "fixed";
            d3.select("#modality-select").property("value", "all");
            d3.select("#color-by-select").property("value", "cluster");
            d3.select("#map-mode-select").property("value", "fixed");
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
    // the one-line note under the legend for this view (its text lives in the HTML), plus "dots stay on the
    // All map" while Map is Fixed and the view isn't All
    d3.selectAll("#view-note [data-view]").property("hidden", function () { return this.dataset.view !== currentModality; });
    d3.select("#view-note-fixed").property("hidden", currentMapMode !== "fixed" || currentModality === "all");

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

const getVisibleModalities = () => {
    if (!currentModality || currentModality === "all") {
        return detailModalities;
    }
    return detailModalities.filter(m => m.key === currentModality);
};

function refreshDrawerFromSelection() {
    if (selectedIds.size === 0) return;

    workspace.classed("drawer-open", true);
    const items = Array.from(selectedIds).map(id => trailerMap.get(id)).filter(Boolean);

    // --- MULTI-SELECT COMPARISON MATRIX (2+ trailers) ---
    if (items.length > 1) {
        d3.select("#multi-select-list").remove();
        d3.select("#similar-trailers-section").remove();

        d3.select("#detail-title").text(`Comparing ${items.length} Trailers`);
        d3.select("#detail-meta").text("Highlighted traits show where cuts differ");
        d3.select("#detail-clusters").style("display", "none");
        d3.select("#imdb-link").style("display", "none");
        d3.select("#trailer-player").attr("src", "");
        d3.select("#trailer-player-container").style("display", "none");
        d3.select("#trailer-view-link").style("display", "none");

        const host = d3.select("#detail-clusters").node().parentNode;

        // Precompute which modalities actually differ across the selected trailers
        const visibleMods = getVisibleModalities();
        const differsMap = {};
        visibleMods.forEach(m => {
            const vals = items.map(it => getClusterLabel(m.key, getClusterValue(it, m.key, currentSpace), currentSpace));
            differsMap[m.key] = new Set(vals).size > 1;
        });

        // 1. Selected Movie Chips (wrap cleanly at top so you can see & remove any film at a glance)
        const wrap = d3.select(host)
            .append("div")
            .attr("id", "multi-select-list")
            .style("margin-top", "12px")
            .style("display", "flex")
            .style("flex-direction", "column")
            .style("gap", "10px");

        const chipStrip = wrap.append("div")
            .style("display", "flex")
            .style("flex-wrap", "wrap")
            .style("gap", "6px");

        items.forEach(item => {
            const chip = chipStrip.append("div")
                .style("display", "inline-flex")
                .style("align-items", "center")
                .style("gap", "6px")
                .style("padding", "4px 9px")
                .style("border-radius", "999px")
                .style("border", "1px solid var(--border)")
                .style("background", "var(--surface)")
                .style("font-size", "0.76rem")
                .style("font-weight", "600");

            chip.append("span")
                .style("cursor", "pointer")
                .text(`${item.title.replace(/\s*\(\d{4}\)$/, "")} (${item.year})`)
                .on("click", () => selectSingleTrailer(item));

            chip.append("button")
                .attr("type", "button")
                .attr("title", "Remove")
                .style("border", "none")
                .style("background", "transparent")
                .style("cursor", "pointer")
                .style("padding", "0")
                .style("font-size", "0.9rem")
                .style("line-height", "1")
                .style("color", "var(--muted)")
                .text("×")
                .on("click", (ev) => {
                    ev.stopPropagation();
                    toggleMultiSelectTrailer(item);
                });
        });

        // 2. Vertical Modality-by-Modality Breakdown (each movie listed cleanly inside each feature)
        const diffAccent = "var(--used)";
        visibleMods.forEach(m => {
            const isDiff = differsMap[m.key];

            const section = wrap.append("div")
                .style("padding", "9px 11px")
                .style("border-radius", "9px")
                .style("border", isDiff ? `1.5px solid ${diffAccent}` : "1px solid var(--border)")
                .style("background", isDiff ? "color-mix(in srgb, var(--used) 8%, var(--surface))" : "var(--surface)");

            const header = section.append("div")
                .style("display", "flex")
                .style("justify-content", "space-between")
                .style("align-items", "center")
                .style("margin-bottom", "6px");

            header.append("span")
                .style("font-size", "0.7rem")
                .style("font-weight", "700")
                .style("text-transform", "uppercase")
                .style("letter-spacing", "0.04em")
                .style("color", isDiff ? diffAccent : "var(--muted)")
                .text(m.label);

            header.append("span")
                .style("font-size", "0.65rem")
                .style("font-weight", "700")
                .style("padding", "1px 6px")
                .style("border-radius", "999px")
                .style("background", isDiff ? diffAccent : "var(--page)")
                .style("color", isDiff ? "#fff" : "var(--muted)")
                .text(isDiff ? "Differs" : "All match");

            // If all trailers match, show the shared value once instead of repeating it 4 times!
            if (!isDiff) {
                const sharedVal = getClusterLabel(m.key, getClusterValue(items[0], m.key, currentSpace), currentSpace);
                section.append("div")
                    .style("font-size", "0.8rem")
                    .style("font-weight", "500")
                    .style("color", "var(--muted)")
                    .text(sharedVal);
                return;
            }

            // If they differ, list each movie -> its trait on clean aligned lines
            const rowsBox = section.append("div")
                .style("display", "flex")
                .style("flex-direction", "column")
                .style("gap", "4px");

            items.forEach(item => {
                const val = getClusterLabel(m.key, getClusterValue(item, m.key, currentSpace), currentSpace);
                const line = rowsBox.append("div")
                    .style("display", "flex")
                    .style("justify-content", "space-between")
                    .style("align-items", "baseline")
                    .style("gap", "10px")
                    .style("font-size", "0.78rem");

                line.append("span")
                    .style("color", "var(--muted)")
                    .style("white-space", "nowrap")
                    .style("overflow", "hidden")
                    .style("text-overflow", "ellipsis")
                    .style("max-width", "44%")
                    .text(item.title.replace(/\s*\(\d{4}\)$/, ""));

                line.append("span")
                    .style("font-weight", "600")
                    .style("text-align", "right")
                    .text(val);
            });
        });

        return;
    }

    // --- SINGLE TRAILER VIEW (1 trailer) ---
    const item = items[0];
    d3.select("#multi-select-list").remove();
    d3.select("#detail-clusters").style("display", null);

    d3.select("#detail-title").text(item.title.replace(/\s*\(\d{4}\)$/, ""));
    const meta = d3.select("#detail-meta").text("");
    meta.append("span").text(item.year);
    meta.append("span").attr("class", "meta-sep").attr("aria-hidden", "true").text("◆");
    meta.append("span").text(genreText(item));

    const rowsData = getVisibleModalities().map(m => {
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

    d3.select("#trailer-player").attr("src", "");
    d3.select("#trailer-player-container").style("display", "none");

    // Top 5 Similar Trailers
    d3.select("#similar-trailers-section").remove();
    const similar = getTopSimilarTrailers(item, currentModality, 5);
    const clustersNode = d3.select("#detail-clusters").node();
    if (similar.length && clustersNode && clustersNode.parentNode) {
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
            .text("Top 5 Most Similar");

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

// The maps every profile compares against, in a fixed order so nothing jumps between clicks
const PROFILE_MAPS = [
    { key: "all", name: "All" }, { key: "pacing", name: "Pacing" }, { key: "audio", name: "Sound" },
    { key: "story", name: "Story" }, { key: "visual", name: "Visuals" }, { key: "talk", name: "Dialogue density" }
];

// ---- style profile: the group's own number for each of the map's stats, next to the same number for all trailers ----
// Layout switches while we pick one: ?stats=1..3 (no parameter = the original one-line header), ?bars=1..3 for the
// By decade and genre tab (no parameter = 3)
const PROFILE_URL = new URLSearchParams(location.search);
const STATS_LAYOUT = ["0", "1", "2", "3"].includes(PROFILE_URL.get("stats")) ? +PROFILE_URL.get("stats") : 1;
const BARS_LAYOUT = ["1", "2", "3"].includes(PROFILE_URL.get("bars")) ? +PROFILE_URL.get("bars") : 2;
const num = (d, k) => { const v = +d[k]; return Number.isFinite(v) ? v : null; };
const fmtN = (dp, unit = "") => v => `${d3.format(`.${dp}f`)(v)}${unit}`;
const fmtP = v => `${Math.round(100 * v)}%`;
// "dark imagery": mean z-score of 4 picture tags; a trailer counts when it is above the median trailer, so it is
// true for half of all trailers (Light-hearted 5%, Intense 85%)
const DARK = ["c_scream_mean", "c_gun_mean", "c_night_mean", "c_explosion_mean"];
const darkScore = d => d3.mean(DARK, k => d[`_z_${k}`]);
const cuts = new Map();   // median over all trailers per accessor, computed on first use (the data loads once)
const aboveMedian = f => d => {
    if (!cuts.has(f)) cuts.set(f, d3.median(globalData, f));
    const v = f(d);
    return v == null ? null : v > cuts.get(f) ? 1 : 0;
};
const DARK_STAT = ["dark, violent scenes", aboveMedian(darkScore), fmtP, "share"];   // more guns, screams, night and explosions than the median trailer
// [label, accessor, formatter, kind]: "share" accessors return 1 or 0 per trailer and show the share of trailers;
// the rest show the median
const STYLE_STATS = {
    all: [DARK_STAT, ["upbeat dialogue", d => (+d.dlg_sentiment_mean > 0.05 ? 1 : 0), fmtP, "share"],
        ["words per minute", d => num(d, "words_per_min"), fmtN(0)]],
    pacing: [["cuts per minute", d => num(d, "cuts_per_min"), fmtN(0)], ["typical shot", d => num(d, "shot_len_median"), fmtN(1, " s")],
    ["shots in the trailer", d => num(d, "n_shots"), fmtN(0)]],
    audio: [["loudness", d => num(d, "rms_mean_db"), fmtN(0, " dB")], ["quiet moments", d => num(d, "quiet_frac"), fmtP],
    ["hits and beats per second", d => num(d, "onset_rate"), fmtN(1)]],
    story: [["footage from the film", d => num(d, "match_rate"), fmtP], ["average spot in the film", d => num(d, "story_mean"), fmtP],
    ["shots from the last quarter", d => num(d, "final_act_share"), fmtP]],
    visual: [DARK_STAT, ["wider shots than the typical trailer", aboveMedian(d => num(d, "scale_width_mean")), fmtP, "share"]],
    talk: [["time with talking", d => num(d, "speech_share"), fmtP], ["words per minute", d => num(d, "words_per_min"), fmtN(0)]],
};
// group value, all-trailer value, and pos() mapping a value onto a 0 to 1 track (shares: 0 to 100%; medians:
// 0, or the 2nd percentile if negative like dB, up to the 98th percentile of all trailers)
function statRows(members) {
    return (STYLE_STATS[currentModality] || []).map(([label, f, fmt, kind]) => {
        const share = kind === "share";
        const agg = rows => share ? d3.mean(rows, f) : d3.median(rows, f);
        const v = agg(members), all = agg(globalData);
        if (v == null || all == null) return null;
        let lo = 0, hi = 1;
        if (!share) {
            const vals = globalData.map(f).filter(Number.isFinite).sort(d3.ascending);
            lo = Math.min(0, d3.quantileSorted(vals, 0.02));
            hi = Math.max(d3.quantileSorted(vals, 0.98), v, all);
        }
        const pos = x => Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
        return { label, v, all, fmt, share, pos };
    }).filter(Boolean);
}
const statTip = (s, g) => `${s.label === DARK_STAT[0] ? "dark, violent scenes (more guns, screams, night and explosions than the typical trailer)" : s.label}: ${s.fmt(s.v)} for ${g.heading}, ${s.fmt(s.all)} for all trailers`;
// a track in grey, filled to the group's value in its color, with a thin ink line at the average trailer
const trackHtml = (s, color, cls = "") => `<span class="pf-track ${cls}" aria-hidden="true"><span class="pf-fill" style="width: ${(100 * s.pos(s.v)).toFixed(1)}%; background: ${color};"></span><span class="pf-avg" style="left: ${(100 * s.pos(s.all)).toFixed(1)}%;"></span></span>`;
// the panel title: the group's name with its color swatch, and how many trailers it holds
const titleHtml = g => `<span class="pf-titleblock"><span class="pf-name-line"><span class="pf-swatch" style="background: ${g.color};"></span><strong>${g.heading}</strong></span><span class="pf-sub">${g.members.length} of ${d3.format(",")(globalData.length)} trailers</span></span>`;

function profileHeadHtml(g) {
    const stats = statRows(g.members);
    if (STATS_LAYOUT === 1) {
        // metric blocks: label with the average on the same line (right, quiet), then the number beside a track
        // whose light tick marks the average
        return `${titleHtml(g)}<span class="pf-stats">${stats.map(s =>
            `<span class="pf-m" title="${statTip(s, g)}"><span class="pf-m-top"><span class="pf-m-label">${s.label}</span><span class="pf-m-avg">avg ${s.fmt(s.all)}</span></span>
                <span class="pf-m-row"><b class="pf-m-val">${s.fmt(s.v)}</b><span class="pf-m-chart">${trackHtml(s, g.color)}</span></span></span>`).join("")}</span>`;
    }
    if (STATS_LAYOUT === 2) {
        // cards: label, big number with the average beside it, a thin bar along the bottom
        return `${titleHtml(g)}<span class="pf-stats">${stats.map(s => `<span class="pf-card" title="${statTip(s, g)}">
            <span class="pf-m-label">${s.label}</span>
            <span class="pf-card-row"><b class="pf-m-val">${s.fmt(s.v)}</b><span class="pf-card-avg">average ${s.fmt(s.all)}</span></span>
            ${trackHtml(s, g.color, "pf-track-thin")}</span>`).join("")}</span>`;
    }
    if (STATS_LAYOUT === 3) {
        // a small table: stat names across the top, this group's row, then all trailers' row
        const n = stats.length;
        return `<span class="pf-table" style="grid-template-columns: auto repeat(${n}, auto);">
            <span class="pf-name-line"><span class="pf-swatch" style="background: ${g.color};"></span><strong>${g.heading}</strong></span>
            ${stats.map(s => `<span class="pf-th">${s.label}</span>`).join("")}
            <span class="pf-rh">These ${g.members.length} trailers</span>${stats.map(s => `<b class="pf-td" title="${statTip(s, g)}">${s.fmt(s.v)}</b>`).join("")}
            <span class="pf-rh">All ${d3.format(",")(globalData.length)} trailers</span>${stats.map(s => `<span class="pf-td pf-td-all">${s.fmt(s.all)}</span>`).join("")}
        </span>`;
    }
    return `<span class="pf-stat pf-who"><strong>${g.heading}</strong><span class="pf-stat-all">${g.members.length} trailers, ${g.pct}%</span></span>${stats.map(s =>
        `<span class="pf-stat"><span class="pf-stat-label">${s.label}</span><span class="pf-stat-val"><b>${s.fmt(s.v)}</b><span class="pf-stat-all">vs ${s.fmt(s.all)} avg</span></span></span>`).join("")}`;
}
// By decade and genre: narrow bars, one per decade and one per genre. Each bar sits on a grey track that runs
// to 100%, so its height reads as a share; the fill is the group's own color, like the Other maps cards.
// Percents above, names below. sets: [[key, rows], ...] per chart (decades, genres); avg: the share among all trailers.
// layout 1: one chart per set, side by side; 2: one chart, plain columns (no grey tracks) on one shared baseline,
// a thin divider between the sets; 3: one chart with the tracks, plus a thin ink line across the bars at the
// average trailer, named at its right end
function shareColumns(host, sets, inGroup, color, avg) {
    const barW = 24, H = 70, top = 14, plot = 38;
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.font = `11px ${getComputedStyle(host.node()).fontFamily}`;

    const row = host.append("div").attr("class", "pf-barsets");

    sets.forEach(groups => {
        const isDecade = /^\d{4}s$/.test(groups[0]?.[0] || "");
        const title = isDecade ? "By decade" : "By genre";

        let x = 0;
        const rows = groups.map(([k, g]) => {
            const w = Math.max(barW + 14, Math.ceil(ctx.measureText(k).width) + 12);
            const r = { k, v: d3.mean(g, inGroup), n: g.length, w, x: x + w / 2 };
            x += w;
            return r;
        });

        const card = row.append("div").attr("class", "pf-chip pf-barcard");
        const head = card.append("div").attr("class", "pf-top");
        head.append("span").attr("class", "pf-name").text(title);
        if (Number.isFinite(avg)) {
            head.append("span").attr("class", "pf-name");
        }

        const svg = card.append("svg")
            .attr("width", x)
            .attr("height", H)
            .style("width", `${x}px`)
            .style("height", `${H}px`)
            .attr("role", "img")
            .attr("aria-label", `${title}: ` + rows.map(r => `${r.k} ${fmtP(r.v)}`).join(", "));

        const col = svg.selectAll("g")
            .data(rows)
            .join("g")
            .attr("transform", r => `translate(${r.x}, 0)`);

        col.append("title").text(r => `${r.k}: ${fmtP(r.v)} of ${r.n} trailers`);

        col.append("rect")
            .attr("x", -barW / 2)
            .attr("y", top)
            .attr("width", barW)
            .attr("height", plot)
            .attr("rx", 3)
            .attr("fill", "var(--grid)");

        col.append("rect")
            .attr("x", -barW / 2)
            .attr("y", r => top + plot * (1 - r.v))
            .attr("width", barW)
            .attr("height", r => Math.max(2, plot * r.v))
            .attr("rx", 3)
            .attr("fill", color);

        col.append("text")
            .attr("y", 10)
            .attr("text-anchor", "middle")
            .style("font-size", "11px")
            .style("font-weight", "500")
            .style("fill", "var(--ink)")
            .text(r => fmtP(r.v));

        col.append("text")
            .attr("y", H - 3)
            .attr("text-anchor", "middle")
            .style("font-size", "11px")
            .style("fill", "var(--ink-2)")
            .text(r => r.k);
    });
}

// decades with at least 10 trailers (the 1930s to 1950s have 1 to 13)
const decadeGroups = () => d3.groups(globalData, getDecadeLabel).filter(([k, g]) => k && g.length >= 10)
    .sort((a, b) => d3.ascending(a[0], b[0]));
// every genre a film is tagged with (a film counts for each of its genres), most films first
const genreGroups = () => GENRES.map(([g]) => [g, globalData.filter(d => genreList(d).includes(g))]);


function renderClusterProfile(target) {
    const container = d3.select("#cluster-profile");
    if (!target || target.key == null) {
        container.style("display", "none").html("");
        d3.select("#legend-hint").style("display", "block");
        return;
    }

    d3.select("#legend-hint").style("display", "none");
    container.style("display", "block");


    let members = [], heading = "", inGroup = null, phrase = "", bars = {};
    if (target.mode === "cluster") {
        const clusterId = +target.key;
        if (!Number.isFinite(clusterId)) {
            container.html("");
            return;
        }
        inGroup = d => getClusterValue(d, currentModality, currentSpace) === clusterId ? 1 : 0;
        heading = getClusterLabel(currentModality, clusterId, currentSpace);
        phrase = "in this style";
    } else if (target.mode === "decade") {
        inGroup = d => getDecadeLabel(d) === target.key ? 1 : 0;
        heading = target.key;
        phrase = `from the ${target.key}`;
        bars = { decades: false };
    }
    if (!inGroup) {
        container.html("");
        return;
    }
    members = globalData.filter(inGroup);
    const pct = globalData.length ? Math.round((members.length / globalData.length) * 100) : 0;
    const color = target.mode === "cluster" ? colorScale(+target.key) : decadeColorScale(target.key);
    const g = { target, members, heading, inGroup, phrase, bars, pct, color, includeCurrent: target.mode !== "cluster" };
    profileTabs(container, g);
}

// ---- Group profile: header (name, count, the map's stats vs all trailers), then "Compare" tabs:
// Other maps, By decade and genre. One view at a time in a fixed-height body that spans the full width, so
// switching tabs never moves the map. The open tab is kept between clicks; arrow keys move between tabs. ----
let profileTab = "maps";

// Per map, in PROFILE_MAPS order: the style most of the group falls in, its share, and the 2-way split for the bar
function mapSplits(members, includeCurrent, target) {
    const activeStyle = target?.mode === "cluster" ? +target.key : null;

    return PROFILE_MAPS.filter(m => includeCurrent || m.key !== currentModality).map(m => {
        const p0 = Math.round(100 * d3.mean(members, d => getClusterValue(d, m.key, currentSpace) === 0 ? 1 : 0));
        const top = p0 >= 50 ? 0 : 1;
        const bright = activeStyle !== null ? activeStyle : top;
        return {
            name: m.name,
            label: getClusterLabel(m.key, top, currentSpace),
            pct: top === 0 ? p0 : 100 - p0,
            p0,
            bright,
            tip: `${p0}% ${getClusterLabel(m.key, 0, currentSpace)}, ${100 - p0}% ${getClusterLabel(m.key, 1, currentSpace)}`
        };
    });
}

const splitBarHtml = s => `<span class="pf-split" aria-hidden="true"><span style="width: ${s.p0}%; background: var(--c1); opacity: ${s.bright === 0 ? "1" : "0.22"} !important;"></span><span style="background: var(--c2); opacity: ${s.bright === 1 ? "1" : "0.22"} !important;"></span></span>`;
// one equal column per map: name and share on top, the style below, split bar along the bottom
const mapChipsHtml = splits => `<div class="pf-chips" style="grid-template-columns: repeat(${splits.length}, minmax(0, 1fr));">${splits.map(s => `
    <div class="pf-chip" title="${s.tip}"><span class="pf-top"><span class="pf-name">${s.name}</span><b>${s.pct}%</b></span>
    <span class="pf-label">${s.label}</span>${splitBarHtml(s)}</div>`).join("")}</div>`;

function profileTabs(container, g) {
    // decade and genre bars share one tab; a decade group only gets the genre bars and vice versa
    const sets = [g.bars.decades !== false && decadeGroups(), g.bars.genres !== false && genreGroups()].filter(Boolean);
    const mixName = g.bars.decades === false ? "By genre" : g.bars.genres === false ? "By decade" : "By decade and genre";
    const tabs = [["maps", g.includeCurrent ? "All maps" : "Other maps"], ["mix", mixName]];
    if (!tabs.some(([k]) => k === profileTab)) profileTab = tabs[0][0];
    const titles = {
        maps: g.includeCurrent ? "Styles these trailers have on each map" : "Styles these trailers have on the other maps",
        mix: `Share of trailers ${g.phrase}`
    };
    container.html(`
        <div class="pf-head pf-head-v${STATS_LAYOUT}">${profileHeadHtml(g)}
            <span class="pf-compare"><span class="pf-compare-label">Compare</span>
                <span class="pf-seg" role="tablist" aria-label="Compare">${tabs.map(([k, name]) =>
        `<button type="button" role="tab" data-tab="${k}">${name}</button>`).join("")}</span></span>
        </div>
        <div class="pf-tabbody" role="tabpanel"><div class="pf-title"></div><div class="pf-view"></div></div>`);
    const buttons = container.selectAll(".pf-seg button");
    const draw = () => {
        buttons.attr("aria-selected", function () { return this.dataset.tab === profileTab; })
            .attr("tabindex", function () { return this.dataset.tab === profileTab ? 0 : -1; });
        container.select(".pf-title").text(titles[profileTab]);
        const view = container.select(".pf-view").html("");
        if (profileTab === "mix") shareColumns(view, sets, g.inGroup, g.color, d3.mean(globalData, g.inGroup));
        else view.html(mapChipsHtml(mapSplits(g.members, g.includeCurrent, g.target)));
    };
    buttons.on("click", function () { profileTab = this.dataset.tab; draw(); })
        .on("keydown", function (event) {
            const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
            if (!step) return;
            event.preventDefault();
            const i = (tabs.findIndex(([k]) => k === profileTab) + step + tabs.length) % tabs.length;
            profileTab = tabs[i][0];
            draw();
            container.select(`.pf-seg button[data-tab="${profileTab}"]`).node().focus();
        });
    draw();
}
// the map panel fills the window from its top down (scatter.css --scope-top); measured, since the header and
// controls can wrap to more lines on narrow screens
function setScopeTop() {
    const w = document.querySelector(".svg-wrapper");
    if (!w) return;
    const bottomPad = parseFloat(getComputedStyle(document.body).paddingBottom) || 0;
    document.documentElement.style.setProperty("--scope-top", `${Math.ceil(w.getBoundingClientRect().top + window.scrollY + bottomPad)}px`);
}
setScopeTop();
document.fonts?.ready.then(setScopeTop);   // the header is shorter before the web font loads
window.addEventListener("resize", setScopeTop);
