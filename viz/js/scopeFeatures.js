// TrailerScope's feature list, in one place: the feature table, the one-line note under the legend for each
// feature group, and the numbers in fixed text (the how-to and the controls' "?" notes: trailer, feature and
// per-group counts, silhouettes).
// Kept apart from trailerScope.js (the map, legend, profile and drawer) so the two never edit the same lines.
// It only writes into elements it owns ([data-fill], #feature-table, the note spans' contents), and skips any that a
// page doesn't have, so another page (the feature appendix) can load it with d3 and get the same table. It never
// touches the selection, the side panel or the map.
(function () {
    // ---- the features, by family. Mirrors trailer_features.GROUPS and cluster.MAPS (src/trailercut). ----
    // ids: the column(s) in clusters.csv; several ids = one row (e.g. the four quarters). short: the name in the table
    // and in the note under the legend (label, when set, replaces it in the table). range: computed from clusters.csv (5th to 95th percentile of trailers) when it loads.
    const CONCEPTS = [["explosion", "explosion"], ["gun", "gun"], ["fight", "fight"], ["chase", "car chase"],
        ["running", "running"], ["kiss", "kiss"], ["crying", "crying"], ["scream", "scream"], ["laugh", "laugh"],
        ["crowd", "crowd"], ["night", "night"], ["day_outdoor", "sunny outdoors"], ["creature", "creature"],
        ["space", "space"], ["water", "water"], ["city", "city"], ["interior", "room"], ["text_card", "title card"],
        ["logo", "studio logo"], ["blood", "blood"]];
    const SHARE = "share";
    const FAMILIES = [
        {
            key: "pacing", name: "Pacing", view: "Pacing", sil: 0.293, hdb: 0, features: [
                { ids: ["n_shots"], short: "shot count", desc: "Shots in the trailer", unit: "shots", source: "TransNetV2 cuts" },
                { ids: ["duration"], short: "length", desc: "Trailer length, to the end of the last shot", unit: "s", source: "TransNetV2 cuts" },
                { ids: ["cuts_per_min"], short: "cuts per minute", desc: "Shots per minute over the whole trailer", unit: "/min", source: "TransNetV2 cuts" },
                { ids: ["shot_len_median"], short: "median shot length", desc: "Typical shot length", unit: "s", source: "TransNetV2 cuts" },
                { ids: ["shot_len_cv"], short: "shot length spread", desc: "Std / mean of shot lengths: how uneven the cutting is", unit: "ratio", source: "TransNetV2 cuts" },
                { ids: ["pace_q1", "pace_q2", "pace_q3", "pace_q4"], short: "cuts per minute in each quarter", desc: "Cuts per minute in each quarter of the trailer", unit: "/min", source: "TransNetV2 cuts" },
                { ids: ["pace_accel"], short: "speed-up", desc: "Slope of log shot length over the trailer; below 0 = cuts get faster toward the end", unit: "slope", source: "TransNetV2 cuts" },
            ]
        },
        {
            key: "audio", name: "Sound", view: "Sound", sil: 0.253, hdb: 0, features: [
                { ids: ["rms_mean_db"], short: "loudness", desc: "Mean loudness, relative to the trailer's loudest moment (0)", unit: "dB", source: "librosa RMS" },
                { ids: ["rms_dynamic_range"], short: "loud-quiet gap", desc: "95th minus 5th percentile of loudness", unit: "dB", source: "librosa RMS" },
                { ids: ["quiet_frac"], short: "time quiet", desc: "Share of the trailer below -40 dB", unit: SHARE, source: "librosa RMS" },
                { ids: ["onset_rate"], short: "hits per minute", desc: "Sound onsets (hits, beats, bangs) per minute", unit: "/min", source: "librosa onsets" },
                { ids: ["centroid_mean"], short: "brightness", desc: "Mean spectral centroid: higher = brighter, hissier sound", unit: "Hz", source: "librosa spectrum" },
                { ids: ["rms_q1", "rms_q2", "rms_q3", "rms_q4"], short: "loudness in each quarter", desc: "Mean loudness in each quarter of the trailer", unit: "dB", source: "librosa RMS" },
            ]
        },
        {
            key: "story", name: "Story", view: "Story", sil: 0.234, hdb: 0, features: [
                { ids: ["match_rate"], short: "footage found in the film", desc: "Share of trailer shots matched to a film shot", unit: SHARE, source: "shot alignment" },
                { ids: ["story_mean"], short: "average spot in the film", desc: "Mean film position of the matched shots (0 = start, 1 = end)", unit: "0 to 1", source: "shot alignment" },
                { ids: ["story_median"], short: "middle spot", desc: "Median film position of the matched shots", unit: "0 to 1", source: "shot alignment" },
                { ids: ["story_max"], short: "latest spot", desc: "Latest film position any matched shot comes from", unit: "0 to 1", source: "shot alignment" },
                { ids: ["story_std"], short: "spread", desc: "Std of the matched shots' film positions", unit: "0 to 1", source: "shot alignment" },
                { ids: ["first_act_share"], short: "share from the first quarter", desc: "Share of matched shots from the film's first quarter", unit: SHARE, source: "shot alignment" },
                { ids: ["final_act_share"], short: "share from the last quarter", desc: "Share of matched shots from the film's last quarter", unit: SHARE, source: "shot alignment" },
                { ids: ["order_corr"], short: "keeps the film's order", desc: "Spearman of trailer order vs film order (1 = same order)", unit: "-1 to 1", source: "shot alignment" },
            ]
        },
        {
            key: "visual", name: "Visuals", view: "Visuals", sil: 0.222, hdb: 0, features: [
                { ids: ["scale_width_mean"], short: "shot width", desc: "Expected shot scale over 5 prompts, 0 = extreme close-up, 4 = long shot", unit: "0 to 4", source: "CLIP zero-shot" },
                {
                    ids: CONCEPTS.map(([c]) => `c_${c}_mean`), code: "c_<tag>_mean", label: "scene tags",
                    short: `look of 20 scenes (${CONCEPTS.map(c => c[1]).join(", ")})`,
                    desc: `Cosine of each shot to "a movie still of ...", for 20 tags: ${CONCEPTS.map(c => c[1]).join(", ")}`,
                    unit: "cosine", source: "CLIP zero-shot"
                },
            ]
        },
        // the Dialogue view (cluster.MAPS["talk"], data/features/feature_groups.json): 8 features, all also in All
        // (a feature with allToo: false would be left out of the All count)
        {
            key: "talk", name: "Dialogue", view: "Dialogue", sil: 0.177, hdb: 0, features: [
                { ids: ["speech_share"], short: "time with talking", desc: "Share of the trailer with someone speaking", unit: SHARE, source: "Whisper transcript" },
                { ids: ["words_per_min"], short: "words per minute", desc: "Spoken words per minute of trailer", unit: "/min", source: "Whisper transcript" },
                { ids: ["line_words"], short: "words per line", desc: "Mean words per spoken line: long sentences or short punchy lines", unit: "words", source: "Whisper transcript" },
                { ids: ["question_share"], short: "questions", desc: "Share of spoken lines that are questions", unit: SHARE, source: "Whisper transcript" },
                { ids: ["talk_front"], short: "talk in the first half", desc: "Share of the talking that happens in the trailer's first half", unit: SHARE, source: "Whisper transcript" },
                { ids: ["talk_mood"], short: "mood of the words", desc: "Average sentiment of the spoken lines, -1 grim to +1 upbeat (English trailers only)", unit: "-1 to 1", source: "VADER on transcript" },
                { ids: ["quoted_share"], short: "lines from the film", desc: "Share of spoken lines found in the film's subtitles (blank when the film has none)", unit: SHARE, source: "Whisper + subtitles" },
                { ids: ["sync_rate"], short: "lines over their own scene", desc: "Of the lines from the film, share heard over a shot from the same scene (within 30 s)", unit: SHARE, source: "Whisper + alignment" },
            ]
        },
        // in All only: no single view clusters on these
        {
            key: "extra", name: "Film dialogue", view: null, features: [
                { ids: ["dlg_words_per_shot"], short: "subtitle words per shot", desc: "Film subtitle words under each matched shot (no subtitles: median)", unit: "words", source: "film subtitles" },
                { ids: ["dlg_sentiment_mean"], short: "dialogue mood", desc: "Mean sentiment of those subtitle lines", unit: "-1 to 1", source: "VADER on subtitles" },
                { ids: ["dlg_sentiment_std"], short: "mood swings", desc: "Std of that sentiment across shots", unit: "0 to 1", source: "VADER on subtitles" },
                { ids: ["dlg_neg_share"], short: "negative lines", desc: "Share of shots whose lines score below -0.05", unit: SHARE, source: "VADER on subtitles" },
                { ids: ["lines_found"], short: "lines found in the film", desc: "Share of transcribed lines found in the film's subtitles", unit: SHARE, source: "Whisper + subtitles" },
            ]
        },
    ];
    const ALL = { sil: 0.093, hdb: 0 };   // cluster_report.json baseline, modality "all", k = 2

    // ---- EXPORT HOOK (Data Engineer's per-group feature list) ----
    // Set to the export's path once it exists and site_code.py ships it (a missing file would log a 404, so it
    // stays null until then). Accepted shape, lenient on field names:
    //   { "groups": [ { "key": "talk", "name": "...", "silhouette": 0.4,
    //                   "features": [ "speech_share" | { "id": "speech_share", "short": "...", "desc": "...",
    //                                                    "unit": "...", "source": "..." } ] }, ... ],
    //     "all_only": [ same feature entries ] }
    // A group in the export replaces that family's feature list; fields it leaves out come from the list above.
    const FEATURE_EXPORT_URL = null;   // e.g. "data/features/feature_groups.json"

    const fieldsOf = f => typeof f === "string" ? { id: f } : {
        id: f.id ?? f.column ?? f.col ?? f.key ?? f.feature ?? f.name,
        short: f.short ?? f.label ?? f.title ?? ((f.id ?? f.column ?? f.col) ? f.name : undefined),
        desc: f.desc ?? f.description ?? f.what,
        unit: f.unit ?? f.units,
        source: f.source,
    };
    function mergeExport(ex) {
        const groups = Array.isArray(ex) ? ex : (ex.groups ?? ex.feature_groups ?? []);
        const known = new Map(FAMILIES.flatMap(fam => fam.features.map(f => [f.ids[0], f])));
        const toRow = raw => {
            const e = fieldsOf(raw), base = known.get(e.id) || {};
            return { ...base, ids: base.ids || [e.id], ...Object.fromEntries(Object.entries(e).filter(([k, v]) => k !== "id" && v != null)) };
        };
        for (const g of groups) {
            const key = g.key ?? g.id ?? g.modality;
            const fam = FAMILIES.find(x => x.key === key);
            if (!fam || !Array.isArray(g.features ?? g.cols)) continue;
            fam.features = (g.features ?? g.cols).map(toRow);
            if (g.name ?? g.label) fam.name = g.name ?? g.label;
            if (Number.isFinite(g.silhouette)) fam.sil = g.silhouette;
        }
        const extra = ex.all_only ?? ex.extras;
        if (Array.isArray(extra)) FAMILIES.find(x => x.key === "extra").features = extra.map(toRow);
    }

    // ---- small helpers ----
    const count = fam => fam.features.reduce((n, f) => n + f.ids.length, 0);
    const inAll = fam => fam.features.filter(f => f.allToo !== false).reduce((n, f) => n + f.ids.length, 0);
    const total = () => FAMILIES.reduce((n, fam) => n + inAll(fam), 0);   // the All map's features
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const fmt2 = d3.format(",.2~r");
    const codeOf = f => f.code || (f.ids.length > 1 ? `${f.ids[0]} to ${f.ids[f.ids.length - 1].split("_").pop()}` : f.ids[0]);
    const sil = v => v.toFixed(2);

    // middle 90% of trailers, pooled over a row's columns
    function rangeText(f, rows) {
        if (!rows) return "";
        const v = rows.flatMap(r => f.ids.map(id => r[id] === "" || r[id] == null ? NaN : +r[id])).filter(Number.isFinite).sort(d3.ascending);   // blank = missing, not 0
        if (!v.length) return "";
        const lo = d3.quantileSorted(v, 0.05), hi = d3.quantileSorted(v, 0.95);
        return f.unit === SHARE ? `${Math.round(100 * lo)} to ${Math.round(100 * hi)}%` : `${fmt2(lo)} to ${fmt2(hi)}`;
    }

    // ---- the table: one tbody per family, the family as its header row ----
    function renderTable(rows) {
        const host = document.getElementById("feature-table");
        if (!host) return;
        host.innerHTML = `<thead><tr><th scope="col">Feature</th><th scope="col">What it measures</th>
            <th scope="col">Unit</th><th scope="col" class="ft-num">Typical range</th><th scope="col">Source</th></tr></thead>` +
            FAMILIES.map(fam => `<tbody><tr class="ft-family"><th scope="colgroup" colspan="5">${esc(fam.name)}
                <span>${count(fam)} feature${count(fam) > 1 ? "s" : ""}, ${!fam.view ? "All only" : inAll(fam) === count(fam) ? `the ${esc(fam.view)} view and All` : `the ${esc(fam.view)} view (${inAll(fam)} also in All)`}</span></th></tr>` +
                fam.features.map(f => `<tr><td class="ft-feat"><span class="ft-name">${esc(f.label || f.short || f.ids[0])}</span>
                    <code>${esc(codeOf(f))}</code>${f.ids.length > 1 ? `<span class="ft-x">×${f.ids.length}</span>` : ""}</td>
                    <td class="ft-desc">${esc(f.desc || "")}</td><td class="ft-unit">${esc(f.unit === SHARE ? "%" : (f.unit || ""))}</td>
                    <td class="ft-num">${esc(rangeText(f, rows))}</td><td class="ft-src">${esc(f.source || "")}</td></tr>`).join("") +
                `</tbody>`).join("");
    }

    // ---- the note under the legend, one plain line: the group's features by name; on All, the count per group
    //      (what the toggles do is in their "?" notes, not here) ----
    const APPENDIX = `Learn more about the features <a href="features.html#trailer-features" target="_blank" rel="noopener">here</a>.`;
    function renderNotes() {
        const views = FAMILIES.filter(f => f.view);
        for (const fam of views) {
            const el = document.querySelector(`#view-note [data-view="${fam.key}"]`);
            if (!el) continue;
            const names = fam.features.map(f => f.short || f.ids[0]).join(", ");
            el.innerHTML = `<b>${esc(fam.name)}</b>, ${count(fam)} features: ${esc(names)}. ${APPENDIX}`;
        }
        // All also uses the film-dialogue features no single group has
        const all = document.querySelector('#view-note [data-view="all"]');
        // the film-dialogue features count under dialogue here (one dialogue number, not "8 plus 5")
        const extra = FAMILIES.find(f => f.key === "extra"), nExtra = extra ? inAll(extra) : 0;
        const parts = FAMILIES.filter(f => f.view && inAll(f))
            .map(f => `${esc(f.name.toLowerCase())} ${inAll(f) + (f.key === "talk" ? nExtra : 0)}`);
        if (all) all.innerHTML = `<b>All</b>, ${total()} features: ${parts.join(", ")}. ${APPENDIX}`;
    }

    // ---- numbers inside fixed text: [data-fill="total" | "trailers" | "count-<family key>" | "sil-range" |
    //      "silhouettes" | "hdbscan"] ----
    function fillText(rows) {
        const views = FAMILIES.filter(f => f.view);
        const talk = FAMILIES.find(f => f.key === "talk");
        const singles = views.filter(f => f !== talk).map(f => f.sil);
        const sils = [ALL.sil, ...views.map(f => f.sil)];
        const values = {
            total: String(total()),
            trailers: rows ? d3.format(",")(rows.length) : null,
            // each family's feature count, e.g. count-pacing; count-extra = the film-dialogue features only All uses
            ...Object.fromEntries(FAMILIES.map(fam => [`count-${fam.key}`, String(count(fam))])),
            "sil-range": `${sil(Math.min(...sils))} to ${sil(Math.max(...sils))}`,   // All and every group
            silhouettes: `${sil(ALL.sil)} for All, ${sil(Math.min(...singles))} to ${sil(Math.max(...singles))} for the other groups and ${sil(talk.sil)} for ${talk.name}`,
            hdbscan: views.filter(f => f.hdb > 0).map(f => f.name).join(" and ") || "any group",
        };
        document.querySelectorAll("[data-fill]").forEach(el => {
            const v = values[el.dataset.fill];
            if (v != null) el.textContent = v;
        });
    }

    function render(rows) {
        renderTable(rows);
        renderNotes();
        fillText(rows);
    }

    render(null);   // text first, ranges once the table loads
    const exportReady = FEATURE_EXPORT_URL ? d3.json(FEATURE_EXPORT_URL).then(mergeExport).catch(() => { }) : Promise.resolve();
    // the same file the map loads (cached by the browser); only the feature columns are read. Relative, so a page
    // in viz/ beside trailerScope.html finds it too
    Promise.all([exportReady, d3.csv("data/features/clusters.csv").catch(() => null)]).then(([, rows]) => render(rows));
})();
