// One source of truth: the video's clock. Every click seeks the video; every highlight follows it.
// Hovering while paused previews a shot; leaving the mark goes back to the shot under the playhead.
const PAD = { l: 56, r: 16 };
const GROUP_LABEL = {
    position: "position in film", dialogue: "dialogue", scale: "shot scale",
    content: "content", editing: "editing", clip: "look"
};
const vid = document.getElementById("vid"), tip = d3.select("#tip");
let D = null, starts = [], tx, fx, sndTx, Y, W = 1200;
let cur = -1;                    // shot under the playhead
let preview = null;              // hover while paused: {trailer?, film?}
let focusFilm = null;            // a clicked film shot that isn't in the trailer
let locked = false;              // a double-clicked shot stays in the panel ("pinned"); hovering only shows the tooltip
let expanded = null;             // feature group opened in the "why" bars
let ALL = [];                    // every trailer's order numbers (data/index.json), for the comparison panel
let allGroups = false;           // the "why" bars show the top 3 groups unless opened
const API = location.origin;   // the server that serves this page

// --------------------------------------------------
// Processing overlay
// --------------------------------------------------

function showLoading(msg = "Processing your trailer...") {
    const el = document.getElementById("loading-overlay");
    if (!el) return;
    el.hidden = false;
    if (msg) updateLoading(msg);
    // Force a frame so opacity transitions smoothly from 0 -> 1, unless it was hidden in the meantime
    // (data that loads within one frame would otherwise bring the overlay back for good)
    loadingWanted = true;
    requestAnimationFrame(() => { if (loadingWanted) el.classList.add("visible"); });
}
let loadingWanted = false;

function updateLoading(message) {
    document.querySelector("#loading-message").textContent = message;
}

function hideLoading() {
    const el = document.getElementById("loading-overlay");
    loadingWanted = false;
    if (!el) return;
    el.classList.remove("visible");
}

let filmTitles = new Map();

const FEAT_LABEL = {
    story_pos: "position in film", act: "act", synopsis_pos: "position in the plot summary",
    dlg_words: "words spoken", dlg_rate: "words per second", dlg_has: "has dialogue", dlg_sentiment: "dialogue tone",
    scale_ecu: "extreme close-up", scale_cu: "close-up", scale_ms: "medium shot", scale_fs: "full shot", scale_ls: "long shot",
    scale_width: "shot width", shot_len: "shot length (s)", visual_change: "visual change"
};
// a feature's value in the expanded reasons: yes/no for flags, a short number otherwise
const detailVal = (n, v) => v == null ? "n/a" : n === "dlg_has" ? (v ? "yes" : "no") : Number.isInteger(v) ? v : d3.format(".2~f")(v);
const featLabel = n => FEAT_LABEL[n] || n.replace(/^c_/, "").replace(/_/g, " ");
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmtT = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const pad4 = i => String(i).padStart(4, "0");
// the public site (window.SITE, set by site_build) has no server: page data are files and frames come
// from one thumbnail sheet per trailer and per film
const SITE = window.SITE || null;
function frame(kind, i) {
    if (!SITE) return img(kind === "t" ? tImg(i) : fImg(i));
    const s = D.sheets && D.sheets[kind];
    if (!s || i < 0 || i >= s.cols * s.rows) return `<div class="empty">no frame</div>`;
    const c = i % s.cols, r = Math.floor(i / s.cols);
    const pos = `${s.cols > 1 ? 100 * c / (s.cols - 1) : 0}% ${s.rows > 1 ? 100 * r / (s.rows - 1) : 0}%`;
    return `<div class="sprite-box"><div class="sprite" style="aspect-ratio:${s.w}/${s.h};` +
        `background-image:url('${SITE.frames}${s.file}');background-size:${s.cols * 100}% ${s.rows * 100}%;background-position:${pos}"></div></div>`;
}
const tImg = (i, k = 1) =>
    `${API}/api/trailer-frame/${D.id}/${i}/${k}`;

const fImg = (i, k = 1) =>
    `${API}/api/film-frame/${D.id}/${i}/${k}`;

const framePreloadCache = new Map();

function preloadFrame(src) {
    if (framePreloadCache.has(src)) {
        return framePreloadCache.get(src);
    }

    const promise = new Promise(resolve => {
        const image = new Image();

        image.onload = () => resolve(image);
        image.onerror = () => resolve(null);

        image.src = src;
    });

    framePreloadCache.set(src, promise);

    // Keep the browser-side cache bounded.
    if (framePreloadCache.size > 100) {
        const oldest = framePreloadCache.keys().next().value;
        framePreloadCache.delete(oldest);
    }

    return promise;
}

const img = src => `
  <img
    src="${src}"
    alt="Frame"
    loading="lazy"
    decoding="async"
    onerror="
      this.style.display='none';
      this.insertAdjacentHTML(
        'afterend',
        '<div class=empty>Frame unavailable</div>'
      );
    "
  >
`;
const shotAt = t => Math.max(0, d3.bisectRight(starts, t) - 1);
const usersOf = j => D.shots.map((s, i) => [s, i]).filter(d => d[0][3] === j).map(d => d[1]);

function showTip(ev, html) {
    tip.html(html).style("display", "block");
    const x = Math.min(ev.clientX + 14, innerWidth - 400), y = Math.min(ev.clientY + 14, innerHeight - 200);
    tip.style("left", x + "px").style("top", y + "px");
}
const hideTip = () => tip.style("display", "none");

async function init() {
    await loadClusters();

    const index = SITE ? (await d3.json("data/index.json")).map(d => ({ id: d.id, title: d.title }))
        : await d3.json("/api/films");
    // every trailer's order numbers for the comparison panel; absent when the page data is built one film at a time
    try { ALL = ((await d3.json("data/index.json")) || []).filter(d => d.order != null); } catch (e) { ALL = []; }
    index.sort((a, b) => d3.ascending(a.title, b.title));

    const input = document.getElementById("search");
    const dropdown = document.getElementById("search-results");

    function renderDropdown(query = "") {
        const q = query.trim().toLowerCase();
        const matches = q
            ? index.filter(d => d.title.toLowerCase().includes(q))
            : index;

        dropdown.innerHTML = "";
        matches.slice(0, 100).forEach(d => {
            const item = document.createElement("div");
            item.className = "search-item";
            item.textContent = d.title;
            item.title = d.title; // full title on hover
            item.addEventListener("mousedown", (e) => {
                e.preventDefault(); // fires before input blur
                input.value = d.title;
                dropdown.classList.remove("open");
                load(d.id);
            });
            dropdown.appendChild(item);
        });

        dropdown.classList.toggle("open", matches.length > 0);
    }

    input.addEventListener("focus", () => renderDropdown(input.value));
    input.addEventListener("input", () => renderDropdown(input.value));
    input.addEventListener("blur", () => dropdown.classList.remove("open"));

    load(new URLSearchParams(location.search).get("id") || index[0].id);
}

let clusters = [];

async function loadClusters() {
    try {
        clusters = await d3.csv("../data/features/clusters.csv");
    } catch (err) {
        console.warn("Could not load clusters.csv:", err);
        clusters = [];
    }
}

function getYoutubeId(id) {
    const imdbId = String(id).trim();

    const row = clusters.find(
        d => String(d.imdb_id).trim() === imdbId
    );

    return row?.youtube_id?.trim() || null;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function ensureViewerData(id) {
    if (SITE) return d3.json(`data/${id}.json`);   // every trailer is prepared ahead on the public site
    const response = await fetch(`${API}/api/trailer/${id}`);

    if (!response.ok) {
        throw new Error(`Preparation request failed: ${response.status}`);
    }

    let result = await response.json();

    while (result.status !== "ready") {

        if (result.status?.startsWith("error:")) {
            throw new Error(result.status);
        }

        updateLoading(
            result.status || "Processing film and generating features..."
        );

        await sleep(1000);

        const statusResponse = await fetch(
            `${API}/api/trailer/${id}/status`
        );

        if (!statusResponse.ok) {
            throw new Error("Could not check preparation status");
        }

        result = await statusResponse.json();
    }

    updateLoading("Loading visualization...");

    const data = await d3.json(`data/${id}.json`);

    if (!data) {
        throw new Error("Visualization data was not generated");
    }

    return data;
}

let loadVersion = 0;

async function load(id) {
    const version = ++loadVersion;
    const minDelay = new Promise(resolve => setTimeout(resolve, 600));
    showLoading("Loading film data...");
    const t0 = +new URLSearchParams(location.search).get("t") || 0;

    try {
        // Wait for both the data AND at least 600ms so the transition feels intentional
        const [data] = await Promise.all([ensureViewerData(id), minDelay]);

        // Ignore stale requests.
        if (version !== loadVersion) return;

        D = data;
        starts = D.shots.map(s => s[0]);

        cur = -1;
        preview = null;
        focusFilm = null;
        expanded = null;

        history.replaceState(null, "", t0 > 0 ? `?id=${id}&t=${t0}` : `?id=${id}`);

        const nUsed = d3.sum(D.film.in_trailer);

        const cleanTitle = D.title.replace(/\s*\(\d{4}\)$/, "");
        const genresText = (D.genres || []).slice(0, 2).join(", ");
        d3.select("#title").text(cleanTitle);
        d3.select("#sub-title").text([D.year, genresText].filter(Boolean).join(", "));

        const n = d3.format(","), b = v => `<b>${n(v)}</b>`;

        // the model on this film: it picks as many shots as the trailer used, from scores it made without
        // ever training on this film (out-of-fold); how many of those picks really made the trailer
        const tn = D.film.trailerness || [];
        const scored = tn.map((v, i) => [v, i]).filter(([v]) => v != null).sort((a, z) => z[0] - a[0]);
        if (nUsed && scored.length) {
            const hit = scored.slice(0, nUsed).filter(([, i]) => D.film.in_trailer[i]).length;
            d3.select("#model-line").style("display", null)
                .html(`Model picked ${b(nUsed)} candidates. ${`<b>${Math.round(100 * hit / nUsed)}%</b>`} made the trailer.`);
        } else d3.select("#model-line").style("display", "none");

        drawAll();

        // open on the shot the link asks for, else on the first shot that has a film match
        // no ?t: start on the first shot found in the film (shot 1 is often a studio logo), and cue the video
        // there too, so the YouTube setup's own seek doesn't move the panel back to shot 1
        const start = t0 > 0 ? t0 : (starts[Math.max(0, D.shots.findIndex(s => s[2]))] || 0) + 0.01;
        follow(start);
        hideLoading();   // the charts are up; the player can keep loading on its own (YouTube is sometimes slow or blocked)

        // Initialize and load YouTube after drawAll() has built the tx/fx scales
        const youtubeId = getYoutubeId(id) || D.yt;

        if (youtubeId) {
            await loadYouTubeVideo(youtubeId, start);
        }

    } catch (err) {
        console.error("Could not load viewer data:", id, err);

        updateLoading("Something went wrong: " + err.message);

        document.getElementById("retry-loading").hidden = false;

        return;
    }

    hideLoading();
}

let ytMedia = null;
let captionsOn = true;
let soundOn = true;

const pp = document.getElementById("pp");
const clock = document.getElementById("clock");
const ccBtn = document.getElementById("cc");
const muteBtn = document.getElementById("mute");

// Current YouTube playback state (using YTMedia's <video>-like API)
function isPlaying() {
    return ytMedia ? !ytMedia.paused : false;
}

function currentTime() {
    return ytMedia ? ytMedia.currentTime : 0;
}

function duration() {
    const d = ytMedia ? ytMedia.duration : NaN;
    return Number.isFinite(d) && d > 0 ? d : (D?.duration || 0);
}

// Size the player to the picture. Many trailers have bars baked into the video (a wide film inside a 16:9 or
// 4:3 frame), and a fixed 16:9 box added more around them. D.player (player_box.py) has the video's shape and
// the picture's box inside it as fractions; the player box takes the picture's own shape and the YouTube frame
// is sized to the video's shape and shifted so the baked-in bars fall outside the box (clipped).
const PLAYER_MAX_H = 280;
function fitPlayer() {
    const p = D && D.player, frame = vid.querySelector("iframe");
    if (!p || !frame) return;
    const [x0, y0, x1, y1] = p.box, cw = x1 - x0, ch = y1 - y0, shape = p.aspect * cw / ch;
    const h = Math.min(PLAYER_MAX_H, vid.parentElement.clientWidth / shape), w = h * shape;
    Object.assign(vid.style, { width: `${w}px`, height: `${h}px`, aspectRatio: "auto" });
    const fw = w / cw, fh = h / ch;
    frame.style.setProperty("inset", "auto");   // first: inset would reset left and top
    for (const [k, v] of Object.entries({ width: fw, height: fh, left: -x0 * fw, top: -y0 * fh }))
        frame.style.setProperty(k, `${v}px`, "important");
}

function ensureYTMedia() {
    if (ytMedia) return ytMedia;

    vid.innerHTML = '<div id="youtube-player"></div>';
    ytMedia = new YTMedia("youtube-player");
    ytMedia.ready.then(fitPlayer);

    ytMedia.addEventListener("play", () => {
        preview = null;
        focusFilm = null;
        render();
        syncBar();
    });

    ytMedia.addEventListener("pause", () => {
        syncBar();
        follow(currentTime());
    });

    ytMedia.addEventListener("timeupdate", () => {   // every animation frame while playing
        syncBar();
        if (!ytMedia.paused) {
            follow(currentTime(), false);
        }
    });

    ytMedia.addEventListener("seeked", () => {
        syncBar();
        follow(currentTime());
    });

    ytMedia.addEventListener("loadedmetadata", () => {
        syncBar();
        if (captionsOn && ytMedia?.p?.loadModule) {
            ytMedia.p.loadModule("captions");
            ytMedia.p.setOption("captions", "track", { languageCode: "en" });
        }
        if (D && D.duration) {
            console.log("YouTube duration:", duration(), "Timeline duration:", D.duration);
        }
    });

    ytMedia.addEventListener("error", () => {
        console.error("YouTube playback error for video:", ytMedia.videoId);
    });

    return ytMedia;
}

async function loadYouTubeVideo(videoId, startAt = 0) {
    const media = ensureYTMedia();
    await media.load(videoId, startAt);
    syncBar();
    follow(startAt);
}

// Playback
function toggle() {
    if (!ytMedia) return;

    if (isPlaying()) {
        ytMedia.pause();
    } else {
        locked = false;
        ytMedia.play();
    }
}

// Shot navigation
function stepShot(dir) {
    if (!D || !ytMedia) return;

    const t = currentTime();
    const i = shotAt(t);

    if (dir < 0 && t - starts[i] > 0.6) {
        return seek(starts[i] + 0.01);
    }

    const next = Math.max(
        0,
        Math.min(starts.length - 1, i + dir)
    );

    seek(starts[next] + 0.01);
}

// Playback controls
pp.addEventListener("click", toggle);

document.getElementById("prev")
    .addEventListener("click", () => stepShot(-1));

document.getElementById("next")
    .addEventListener("click", () => stepShot(1));

// Synchronise controls and clock
function syncBar() {
    if (!ytMedia) return;

    const playing = isPlaying();

    pp.textContent = playing ? "❚❚" : "▶";
    pp.setAttribute("aria-label", playing ? "Pause" : "Play");

    clock.textContent =
        `${fmtT(currentTime())} / ${fmtT(duration())}`;

    // our own state: YouTube's isMuted() lags after mute()/unMute(), and YTMedia mutes briefly while it seeks
    muteBtn.setAttribute("aria-pressed", soundOn);
    muteBtn.setAttribute("aria-label", soundOn ? "Mute" : "Unmute");
}

// Captions
function toggleCC() {
    captionsOn = !captionsOn;

    ccBtn.setAttribute("aria-pressed", captionsOn);

    if (!ytMedia?.p) return;

    if (captionsOn) {
        ytMedia.p.loadModule("captions");
        ytMedia.p.setOption("captions", "track", {
            languageCode: "en"
        });
    } else {
        ytMedia.p.unloadModule("captions");
    }
}

ccBtn.addEventListener("click", toggleCC);

// Mute
function toggleMute() {
    if (!ytMedia) return;

    soundOn = !soundOn;
    ytMedia.muted = !soundOn;

    syncBar();
}

muteBtn.addEventListener("click", toggleMute);

// Keyboard shortcuts
document.querySelectorAll(".controls button")
    .forEach(b => {
        b.addEventListener("mousedown", e => e.preventDefault());
    });

addEventListener("keydown", ev => {
    if (
        ev.target.tagName === "INPUT" ||
        ev.metaKey ||
        ev.ctrlKey ||
        ev.altKey ||
        !D
    ) return;

    const k = ev.key;

    if (
        ev.target.tagName === "BUTTON" &&
        (k === " " || k === "Enter")
    ) return;

    if (k === " " || k === "k") {
        ev.preventDefault();
        toggle();
    }

    else if (k === "ArrowRight" || k === "ArrowLeft") {
        ev.preventDefault();
        stepShot(k === "ArrowRight" ? 1 : -1);
    }

    else if (k === "Escape" && locked) {
        setLock(false);
    }

    else if (k === "Home") {
        ev.preventDefault();
        seek(0);
    }

    else if (k === "c") {
        toggleCC();
    }

    else if (k === "m") {
        toggleMute();
    }

    else if (k === "Escape") {
        preview = null;
        focusFilm = null;
        render();
    }
});

// Resize
let resizeT;

addEventListener("resize", () => {
    fitPlayer();
    clearTimeout(resizeT);

    resizeT = setTimeout(() => {
        if (D) {
            drawAll();
            follow(currentTime());
        }
    }, 150);
});

// full = false (the per-frame updates while playing): move the playhead and clock, and redraw the panel and
// highlights only when the shot under the playhead changes
function follow(t, full = true) {
    if (!D || typeof tx !== "function") return;

    const was = cur;
    cur = shotAt(t);

    // Update the playhead position
    d3.select("#playhead")
        .attr("x1", tx(t))
        .attr("x2", tx(t));
    if (typeof sndTx === "function") {
        d3.select("#snd-playhead")
            .attr("x1", sndTx(t))
            .attr("x2", sndTx(t));
    }

    // Update the clock
    if (ytMedia) {
        clock.textContent = `${fmtT(t)} / ${fmtT(duration())}`;
    }

    // Update the side panel and highlights
    if (full || cur !== was) render();
}

// ---- what is shown: preview > clicked film shot > shot under the playhead ----
function current() {
    if (preview) return preview;

    if (focusFilm !== null) {
        return { film: focusFilm };
    }

    return cur >= 0
        ? { trailer: cur, film: D.shots[cur][3] }
        : null;
}
const same = (a, b) => a === b || (a && b && a.trailer === b.trailer && a.film === b.film);
function hover(h) {
    if (locked) return;
    if (!isPlaying() && !same(h, preview)) {
        preview = h;
        render();
    }
}

function unhover() { hideTip(); if (preview) { preview = null; render(); } }
function setLock(on) { locked = on; preview = null; if (D) render(); }
// double-click a shot in any chart to pin it in the panel (hovering then leaves the panel alone); double-click
// again, press Esc or play to unpin. A single click only jumps there.
d3.select(document).on("dblclick.pin", ev => {
    if (ev.target.closest("#main, #order, #snd, #cmp")) { window.getSelection()?.removeAllRanges(); setLock(!locked); }
});
function render() { const h = current(); highlight(h); drawNow(h); }

function highlight(h) {
    updateJump(h);
    const t = h && h.trailer !== undefined ? h.trailer : null, f = h && h.film >= 0 ? h.film : null;
    const onLink = i => t !== null ? i === t : D.shots[i][3] === f;
    const links = d3.select("#main .links").selectAll("path");
    const none = !h || (f === null && t !== null);  // an unmatched trailer shot has no link to single out
    d3.selectAll("#order .dot").classed("cur", ([, i]) => t !== null && i === t);
    d3.selectAll("#order .dot.cur").raise();
    if (none) links.classed("hi", false);
    else {
        links.classed("hi", ([, i]) => onLink(i));
        links.filter(".hi").raise();  // draw the highlighted link on top of the others
    }
    const th = d3.select("#trailer-hi"), fh = d3.select("#film-hi");
    if (t === null) th.style("display", "none");
    else { const s = D.shots[t]; th.style("display", null).attr("x", tx(s[0]) - 2).attr("width", Math.max(5, tx(s[1]) - tx(s[0]) + 4)); }
    if (f === null) fh.style("display", "none");
    else { const a = fx(D.film.start[f]), b = fx(D.film.end[f]); fh.style("display", null).attr("x", a - 2).attr("width", Math.max(5, b - a + 4)); }
}

// the shot under the playhead (or the one hovered / clicked): its frame next to the film frame it matched

function drawNow(h) {
    const box = d3.select("#now");

    if (!h) {
        box.html("");
        return;
    }

    const f = D.film;
    const t = h.trailer !== undefined ? h.trailer : null;
    const j = h.film >= 0 ? h.film : null;

    const pos = j !== null
        ? `${Math.round(100 * f.story_pos[j])}% into the film`
        : "";

    let head;

    if (t !== null) {
        const s = D.shots[t];
        const when = fmtT(s[0]) === fmtT(s[1]) ? fmtT(s[0]) : `${fmtT(s[0])} to ${fmtT(s[1])}`;
        head = `<b>Trailer shot ${t + 1}</b>
      <span>${when}</span>
      ${j !== null ? `<span class="pos">film shot ${j + 1}, ${Math.round(100 * f.story_pos[j])}% in</span>` : ""}`;
    } else {
        const users = usersOf(j);
        head = `<b>Film shot ${j + 1}</b>
      <span class="tag">${users.length ? "in the trailer" : "not in the trailer"}</span>
      ${pos ? `<span class="pos">${pos}</span>` : ""}`;
    }

    // Only show the film frame. The trailer is already visible in the player.
    const frames = j !== null
        ? `<figure>${frame("f", j)}</figure>`
        : `<div class="trailer-only" role="img" aria-label="Trailer only, not in the film">
            <div class="static" aria-hidden="true"></div>
            <div class="to-text"><b>Trailer only</b><span>not in the film</span></div>
          </div>`;

    const lockBtn = locked ? `<span class="tag pinned" title="Double-click a shot again or press Esc to unpin">Pinned</span>` : "";
    box.html(`
    <div class="head">${head}${lockBtn}</div>
    <div class="body">
      <div class="frames">${frames}</div>
      <div class="why">
        <div class="why-h">
          <span>What moved the model's score, vs the average shot</span>
        </div>
        <p class="reason" id="reason"></p>
        <svg id="shap"></svg>
      </div>
    </div>
  `);

    shapFor = j;
    drawShap(j);
}

// the reasons chart is sized to the panel; redraw it whenever the panel's width settles or changes
let shapFor = null, panelW = 0;

// the top reason in words, with the shot's own value where we have it
const UP = "Helped by", DOWN = "Hurt by";   // the push on the model's score, not whether the trailer used the shot
function reasonText(i, g, v) {
    const f = D.film, det = f.detail[i], val = n => det ? det[f.detail_features.indexOf(n)][0] : null;
    const top = n => {   // the group's strongest named feature for this shot
        if (!det) return null;
        return f.detail_features.map((x, k) => ({ x, k })).filter(d => groupOf(d.x) === n)
            .sort((a, b) => Math.abs(det[b.k][1]) - Math.abs(det[a.k][1]))[0];
    };
    const p = f.story_pos[i], pct = Math.round(100 * p);
    const where = p < 0.2 ? "early" : p > 0.8 ? "late" : p < 0.4 ? "first half" : p > 0.6 ? "second half" : "the middle";
    const lens = f.shot_len.filter(x => x != null).sort(d3.ascending), med = d3.quantileSorted(lens, 0.5);
    let what;
    if (g === "position") what = `<b>its place in the film</b>: ${where} (${pct}% in)`;
    else if (g === "editing") {
        const t = top("editing");
        if (t && t.x === "visual_change") what = `<b>its movement</b>: ${val("visual_change") > 0.15 ? "a lot of change within the shot" : "little change within the shot"}`;
        else what = `<b>its length</b>: ${d3.format(".1f")(f.shot_len[i])} s (${f.shot_len[i] > med ? "longer" : "shorter"} than the film's typical ${d3.format(".1f")(med)} s)`;
    } else if (g === "scale") {
        const s = ["scale_ecu", "scale_cu", "scale_ms", "scale_fs", "scale_ls"], name = { scale_ecu: "an extreme close-up", scale_cu: "a close-up", scale_ms: "a medium shot", scale_fs: "a full shot", scale_ls: "a long shot" };
        what = det ? `<b>its framing</b>: ${name[s.reduce((a, b) => val(a) >= val(b) ? a : b)]}` : `<b>its framing</b>`;
    } else if (g === "content") {
        const t = top("content");
        what = t ? `<b>what's in it</b>: ${featLabel(t.x)}` : `<b>what's in it</b>`;
    } else if (g === "dialogue") {
        what = det ? (val("dlg_has") > 0 ? `<b>its dialogue</b>: ${Math.round(val("dlg_words"))} words` : `<b>its dialogue</b>: none`) : `<b>its dialogue</b>`;
    } else what = v >= 0 ? `<b>its overall look</b>: close to typical trailer shots` : `<b>its overall look</b>: unlike typical trailer shots`;
    return `${v >= 0 ? UP : DOWN} ${what}`;
}

new ResizeObserver(([e]) => {
    const w = Math.round(e.contentRect.width);
    if (w !== panelW) { panelW = w; if (D) drawShap(shapFor); }
}).observe(document.getElementById("now"));

function drawShap(i) {
    const f = D.film, svg = d3.select("#shap");
    if (i === null) {
        d3.select("#now .why").remove();
        return;
    }

    if (!f.shap || !f.trailerness || f.trailerness[i] == null) {
        svg.selectAll("*").remove();
        svg.attr("height", 0).attr("viewBox", null).style("display", "none");
        // no SHAP at all vs one shot the model skips (logos and credits at the film's edges)
        d3.select("#reason").text(!f.shap ? "No model scores in this export." : "No model score for this shot: logos and credits at the film's start and end are left out.");
        return;
    }

    svg.style("display", null);
    svg.selectAll("*").remove();   // redraws (expand a group, "more") replace the chart, not stack on it

    const w = document.getElementById("now").clientWidth - 30;  // the panel's inner width (padding 14px each side)
    // a few reasons read better than all of them: top 3 groups, the rest behind "more"
    let rows = f.shap_groups.map((g, k) => ({ key: g, label: GROUP_LABEL[g], v: f.shap[i][k], group: true }));
    rows.sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    const hidden = rows.length - 3;
    if (!allGroups && hidden > 0) rows = rows.slice(0, 3);
    const detail = f.detail[i];
    if (expanded && detail) {
        const at = rows.findIndex(r => r.key === expanded);
        const feats = f.detail_features.map((n, k) => ({ n, val: detail[k][0], v: detail[k][1] }))
            .filter(d => groupOf(d.n) === expanded).sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 6)
            .map(d => ({ key: d.n, label: `  ${featLabel(d.n)}: ${detailVal(d.n, d.val)}`, v: d.v, group: false }));
        rows.splice(at + 1, 0, ...feats);
    }
    const rh = 20, H = rows.length * rh + 4;
    svg.attr("width", w).attr("height", H).attr("viewBox", `0 0 ${w} ${H}`);
    const m = d3.max(rows, r => Math.abs(r.v)) || 1, x = d3.scaleLinear([-m, m], [Math.min(150, w * 0.42) + 40, w - 40]);
    svg.append("line").attr("x1", x(0)).attr("x2", x(0)).attr("y1", 0).attr("y2", H).attr("stroke", "var(--axis)");
    if (rows.length > 1) svg.append("line").attr("x1", 0).attr("x2", w).attr("y1", rh + 1).attr("y2", rh + 1).attr("stroke", "var(--grid)");
    const g = svg.selectAll("g.shap-row").data(rows).join("g").attr("class", "shap-row")
        .attr("transform", (_, k) => `translate(0,${k * rh})`)
        .on("click", (ev, r) => { if (r.group && r.key !== "clip" && detail) { expanded = expanded === r.key ? null : r.key; drawShap(i); } });
    // only the top reason is reliable across retrained models (76% vs 55% for the top-3 set, shap_stability.json):
    // it gets the weight, the rest read as secondary
    const top = rows[0];
    const g0 = f.shap_groups.map((gk, kk) => ({ gk, v: f.shap[i][kk] })).sort((a, b) => Math.abs(b.v) - Math.abs(a.v))[0];
    d3.select("#reason").html(reasonText(i, g0.gk, g0.v));   // the chart's top row, in words
    g.append("text").attr("y", 14).style("font-weight", r => r === top ? 600 : 400)
        .style("fill", r => r === top ? null : "var(--ink-2)")
        .text(r => r.group ? `${r.key === expanded ? "▾" : r.key === "clip" || !detail ? " " : "▸"} ${r.label}` : r.label);
    g.append("path").attr("d", r => bar(x(0), x(r.v), 4, 12))
        .attr("fill", r => r.v >= 0 ? "var(--pos)" : "var(--neg)").attr("opacity", r => r.group ? 1 : 0.7);
    // values are log-odds contributions, shown as the percent change they make to the odds (e^v - 1);
    // picks are rare (about 5% of shots), so that is within a point or two of the change in chance
    const pct = v => { const d = Math.round(100 * (Math.exp(v) - 1)); return d === 0 ? "0%" : d > 0 ? `+${d}%` : `\u2212${-d}%`; };
    g.append("text").attr("class", "val").attr("y", 14).attr("x", r => r.v >= 0 ? x(r.v) + 4 : x(r.v) - 4)
        .attr("text-anchor", r => r.v >= 0 ? "start" : "end").text(r => pct(r.v));
    if (hidden > 0) {
        svg.attr("height", H + 18).attr("viewBox", `0 0 ${w} ${H + 18}`);
        svg.append("text").attr("class", "lbl").attr("y", H + 12).style("cursor", "pointer")
            .text(allGroups ? "▴ fewer" : `▾ ${hidden} more`).on("click", () => { allGroups = !allGroups; drawShap(i); });
    }
}
// a horizontal bar from x0 (the baseline, square) to x1 (the data end, rounded 4px)
function bar(x0, x1, y, h) {
    const d = x1 - x0, w = Math.abs(d), r = Math.min(4, w / 2, h / 2), k = Math.sign(d) || 1;
    if (w < 1) return `M${x0},${y}h${k}v${h}h${-k}Z`;
    return `M${x0},${y}H${x1 - k * r}Q${x1},${y} ${x1},${y + r}V${y + h - r}Q${x1},${y + h} ${x1 - k * r},${y + h}H${x0}Z`;
}
function groupOf(n) {
    if (n.startsWith("c_")) return "content";
    if (n.startsWith("scale_")) return "scale";
    if (n.startsWith("dlg_")) return "dialogue";
    if (["story_pos", "act", "synopsis_pos"].includes(n)) return "position";
    return "editing";
}

function drawAll() { drawMain(); drawSound(); drawOrder(); drawCompare(); drawJump(); render(); }

// ---- "Where in the film", under the player: the film as a color barcode (start to end), ticks under every
// film shot the trailer uses, a marker on the source of the shot playing now, and fading arcs for the trailer's
// last few jumps, so you watch it hop around the film. Hover for the film frame; click a used shot to jump there.
let jx = null;
const JUMP = { arcTop: 4, bar: [46, 72], ticks: [75, 81], H: 84, trail: 5 };
function drawJump() {
    const svg = d3.select("#jumpmap"), node = svg.node();
    if (!node || !D) return;
    const f = D.film, n = f.n, w = Math.max(200, node.parentNode.clientWidth), J = JUMP;
    svg.attr("width", w).attr("height", J.H).attr("viewBox", `0 0 ${w} ${J.H}`).selectAll("*").remove();
    jx = d3.scaleLinear([f.start[0], f.end[n - 1]], [0, w]);
    const idx = d3.range(n);
    svg.append("g").selectAll("rect").data(idx).join("rect")
        .attr("x", i => jx(f.start[i])).attr("width", i => Math.max(0.6, jx(f.end[i]) - jx(f.start[i])))
        .attr("y", J.bar[0]).attr("height", J.bar[1] - J.bar[0]).attr("fill", i => (f.color && f.color[i]) || "var(--unmatched)");
    svg.append("g").selectAll("line").data(idx.filter(i => f.in_trailer[i])).join("line").attr("class", "jump-tick")
        .attr("x1", i => jx((f.start[i] + f.end[i]) / 2)).attr("x2", i => jx((f.start[i] + f.end[i]) / 2))
        .attr("y1", J.ticks[0]).attr("y2", J.ticks[1]);
    svg.append("g").attr("class", "jump-arcs");
    const mk = svg.append("g").attr("class", "jump-marker").style("display", "none");
    mk.append("line").attr("y1", J.bar[0] - 6).attr("y2", J.bar[1] + 2);
    mk.append("circle").attr("cy", J.bar[0] - 6).attr("r", 4);
    // hover: the film frame under the pointer; click: jump to the first trailer shot that uses it
    const at = ev => { const t = jx.invert(d3.pointer(ev, node)[0]); return Math.max(0, d3.bisectRight(f.start, t) - 1); };
    svg.append("rect").attr("width", w).attr("height", J.H).attr("fill", "transparent").style("cursor", "pointer")
        .on("pointermove", ev => { const i = at(ev); showTip(ev, `${frame("f", i)}<div>${Math.round(100 * f.story_pos[i])}% into the film${f.in_trailer[i] ? ", in the trailer" : ""}</div>`); })
        .on("pointerleave", hideTip)
        .on("click", ev => { const u = usersOf(at(ev)); hideTip(); if (u.length) { preview = null; locked = false; seek(D.shots[u[0]][0] + 0.01); } });
}
function updateJump(h) {
    const svg = d3.select("#jumpmap");
    if (!jx || svg.empty()) return;
    const f = D.film, mid = i => jx((f.start[i] + f.end[i]) / 2), J = JUMP;
    const t = h && h.trailer !== undefined ? h.trailer : null, j = h && h.film >= 0 ? h.film : null;
    svg.select(".jump-marker").style("display", j === null ? "none" : null).attr("transform", j === null ? null : `translate(${mid(j)},0)`);
    d3.select("#jump-pos").text(j === null ? (t !== null ? "this shot isn't in the film" : "") : `${Math.round(100 * f.story_pos[j])}% into the film`);
    // the trailer's last few jumps up to this shot (matched shots only), oldest faintest
    const path = t === null ? [] : D.shots.slice(0, t + 1).map(s => s[3]).filter(k => k >= 0).slice(-J.trail);
    const arcs = d3.pairs(path).filter(([a, b]) => a !== b);
    svg.select(".jump-arcs").selectAll("path").data(arcs).join("path")
        .attr("d", ([a, b]) => { const x1 = mid(a), x2 = mid(b), lift = Math.min(J.bar[0] - J.arcTop - 8, 10 + Math.abs(x2 - x1) * 0.35);
            return `M${x1},${J.bar[0] - 2}Q${(x1 + x2) / 2},${J.bar[0] - 2 - 2 * lift} ${x2},${J.bar[0] - 2}`; })
        .attr("opacity", (_, k) => 0.25 + 0.75 * (k + 1) / arcs.length);
}

// where this trailer sits among all 1,080: how closely it follows film order (x) and how far into the
// film it draws from on average (y, as in the order chart above); click a dot to open that trailer
function drawCompare() {
    const me = ALL.find(d => d.id === D.id), host = document.getElementById("cmp").parentNode;
    const card = document.getElementById("cmp").closest(".card");
    card.style.display = me ? "" : "none";
    if (!me) return;
    const w = Math.max(280, (innerWidth >= 1000 ? host.clientWidth * 1.6 / 2.6 - 8 : host.clientWidth)), H = 300;
    const m = { l: 44, r: 12, t: 24, b: 36 };
    const svg = d3.select("#cmp").attr("width", w).attr("height", H).attr("viewBox", `0 0 ${w} ${H}`);
    svg.selectAll("*").remove();
    const x = d3.scaleLinear([-1, 1], [m.l, w - m.r]), y = d3.scaleLinear([0, 1], [H - m.b, m.t]);
    svg.append("line").attr("class", "diag").attr("x1", x(0)).attr("x2", x(0)).attr("y1", m.t).attr("y2", H - m.b);
    svg.append("text").attr("class", "lbl-2").attr("x", x(0) + 4).attr("y", m.t + 10).text("no order");
    svg.append("text").attr("class", "lbl-2").attr("x", w - m.r).attr("y", m.t + 10).attr("text-anchor", "end").text("in film order");
    svg.append("text").attr("class", "lbl-2").attr("x", m.l + 4).attr("y", m.t + 10).text("backwards");
    svg.append("g").selectAll("circle").data(ALL.filter(d => d.id !== me.id)).join("circle").attr("class", "cdot")
        .attr("cx", d => x(d.order)).attr("cy", d => y(d.mean_pos)).attr("r", 2.5)
        .style("cursor", "pointer")
        .on("pointermove", (ev, d) => showTip(ev, `<div>${esc(d.title)}</div>`)).on("pointerleave", hideTip)
        .on("click", (ev, d) => { hideTip(); load(d.id); });
    svg.append("circle").attr("class", "cdot me").attr("cx", x(me.order)).attr("cy", y(me.mean_pos)).attr("r", 6);
    axes(svg, x, y, w, H, m, d3.format(".1f"), "follows film order", "");
    svg.append("text").attr("class", "lbl-2").attr("x", 4).attr("y", 10).text("average position in the film");
    // its numbers, each as a percentile among all trailers
    const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
    const pct = (k, v) => `${ord(Math.round(100 * d3.mean(ALL, d => d[k] < v)))} percentile`;
    // a quiet histogram of all trailers per number, this one marked, the percentile beside it
    // (follows film order and average position are the scatter's own axes, so they aren't repeated here)
    const dom = { first: [0, 1], last: [0, 1] };
    const hist = (k, W2 = 140) => {
        const H2 = 18, x2 = d3.scaleLinear(dom[k], [0, W2]);
        const bins = d3.bin().domain(dom[k]).thresholds(28)(ALL.map(d => d[k]));
        const y2 = d3.scaleLinear([0, d3.max(bins, b => b.length)], [0, H2 - 2]);
        return `<svg width="${W2}" height="${H2}" aria-hidden="true">` +
            bins.map(b => `<rect x="${x2(b.x0) + 0.5}" width="${Math.max(0, x2(b.x1) - x2(b.x0) - 1)}" y="${H2 - y2(b.length)}" height="${y2(b.length)}"></rect>`).join("") +
            `<line x1="${x2(me[k])}" x2="${x2(me[k])}" y1="0" y2="${H2}"></line></svg>`;
    };
    // first and last quarter share one row, side by side
    const ends = ["first", "last"].map(k => `<div><dd><small>${k}</small>${Math.round(100 * me[k])}%</dd>` +
        `<div class="dist">${hist(k, 96)}<span>${pct(k, me[k])}</span></div></div>`).join("");
    d3.select("#cmp-stats").html(`<div><dt>Shots from the film's first and last quarter</dt><div class="pair">${ends}</div></div>`);
}



// ---- timeline: trailer on top (the scrubber), film below, links between ----
// sound over the trailer's own time: music mood (where one stands out), music, loudness, and each
// spoken line as a bar, up and blue when upbeat, down and red when negative (VADER)
function drawSound() {
    const sp = D.speech || [], snd = D.sound, rms = D.curves && D.curves.rms_db;
    d3.select("#snd-card").style("display", snd || sp.length || rms ? null : "none");
    if (!snd && !sp.length && !rms) return;

    const host = document.getElementById("snd").parentNode;
    const rawW = host.clientWidth || document.querySelector(".card")?.clientWidth || 800;
    const w = Math.max(280, rawW - 28);
    const padL = 68, padR = 12;
    const sx = d3.scaleLinear([0, D.duration], [padL, w - padR]);
    sndTx = d3.scaleLinear([0, D.duration], [padL, w - padR]);

    const Ys = { mood: 12, music: [20, 30], loud: [38, 92], line: 124, lineH: 22 }, H = Ys.line + Ys.lineH + 28;
    const svg = d3.select("#snd").attr("width", w).attr("height", H).attr("viewBox", `0 0 ${w} ${H}`);
    svg.selectAll("*").remove();

    const label = (y, txt) => svg.append("text").attr("class", "lbl").attr("x", padL - 8).attr("y", y + 4).attr("text-anchor", "end").text(txt);
    if (snd) {
        const win = snd.music.map((m, k) => ({ t0: k * snd.win, t1: Math.min(D.duration, (k + 1) * snd.win), m, mood: snd.mood[k] }));
        label((Ys.music[0] + Ys.music[1]) / 2, "music");
        svg.append("g").selectAll("rect").data(win).join("rect").attr("x", w => sx(w.t0)).attr("width", w => Math.max(0, sx(w.t1) - sx(w.t0) - 1))
            .attr("y", Ys.music[0]).attr("height", Ys.music[1] - Ys.music[0]).attr("fill", "var(--ink-2)").attr("opacity", w => 0.08 + 0.7 * w.m);
        const runs = [];
        win.forEach(w => { const last = runs[runs.length - 1]; if (w.mood && last && last.mood === w.mood && last.t1 === w.t0) last.t1 = w.t1; else if (w.mood) runs.push({ ...w }); });
        svg.append("g").selectAll("text").data(runs).join("text").attr("class", "lbl-2").attr("x", r => (sx(r.t0) + sx(r.t1)) / 2).attr("y", Ys.mood)
            .attr("text-anchor", "middle").text(r => r.mood);
        svg.append("g").selectAll("rect").data(win).join("rect").attr("class", "hit").attr("x", w => sx(w.t0)).attr("width", w => sx(w.t1) - sx(w.t0))
            .attr("y", 0).attr("height", Ys.music[1]).attr("fill", "transparent")
            .on("pointermove", (ev, w) => showTip(ev, `${fmtT(w.t0)} to ${fmtT(w.t1)}: music ${Math.round(100 * w.m)}% likely` +
                (w.mood ? `<br>An AI that recognizes sounds hears <b>${w.mood}</b> music here, more than in most trailers.` : "")))
            .on("pointerleave", hideTip).on("click", (ev, w) => seek(w.t0 + 0.01));
    }
    if (rms) {
        label((Ys.loud[0] + Ys.loud[1]) / 2, "loudness");
        const live = rms.filter(v => v > -60), lo = d3.quantile([...live].sort(d3.ascending), 0.02) ?? -40;
        const y = d3.scaleLinear([lo - 2, d3.max(live) ?? 0], [Ys.loud[1], Ys.loud[0]]).clamp(true), t = k => k / (rms.length - 1) * D.duration;
        svg.append("path").attr("fill", "var(--grid)").attr("stroke", "var(--ink-2)").attr("stroke-width", 1.2)
            .attr("d", d3.area().x((_, k) => sx(t(k))).y0(Ys.loud[1]).y1(v => y(v)).curve(d3.curveMonotoneX)(rms));
    }
    label(Ys.line, "lines");
    svg.append("line").attr("class", "gridline").attr("x1", padL).attr("x2", w - padR).attr("y1", Ys.line).attr("y2", Ys.line);
    const tone = v => v == null || Math.abs(v) < 0.05 ? "neutral" : v > 0 ? "upbeat" : "negative";
    svg.append("g").selectAll("rect").data(sp).join("rect")
        .attr("x", s => sx(s[0])).attr("width", s => Math.max(2, sx(s[1]) - sx(s[0]) - 1))
        .attr("y", s => (s[6] || 0) > 0 ? Ys.line - Math.max(2, Ys.lineH * s[6]) : Ys.line)
        .attr("height", s => Math.max(2, Ys.lineH * Math.abs(s[6] || 0)))
        .attr("fill", s => ({ upbeat: "var(--pos)", negative: "var(--neg)", neutral: "var(--muted)" })[tone(s[6])])
        .on("pointermove", (ev, s) => showTip(ev, `<b>${tone(s[6])}</b> ${fmtT(s[0])}<br>${String(s[4]).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]))}`))
        .on("pointerleave", hideTip).on("click", (ev, s) => seek(s[0] + 0.01));
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${Ys.line + Ys.lineH + 4})`)
        .call(d3.axisBottom(sx).ticks(Math.round(w / 110)).tickFormat(fmtT).tickSizeOuter(0));

    // Click and drag scrubbing anywhere on the Sound & Dialogue chart
    const scrubTo = (ev) => {
        const [mx] = d3.pointer(ev, svg.node());
        const t = Math.max(0, Math.min(D.duration, sx.invert(mx)));
        preview = null;
        locked = false;
        hideTip();
        seek(t);
    };

    svg.style("cursor", "ew-resize")
        .on("click", (ev) => {
            if (ev.defaultPrevented) return;
            scrubTo(ev);
        })
        .call(
            d3.drag().on("start drag", (ev) => {
                scrubTo(ev.sourceEvent || ev);
            })
        );

    const curT = (ytMedia && typeof ytMedia.currentTime === "number") ? ytMedia.currentTime : 0;
    svg.append("line").attr("id", "snd-playhead").attr("class", "playhead").attr("y1", 0).attr("y2", Ys.line + Ys.lineH)
        .attr("x1", sx(curT)).attr("x2", sx(curT)).style("pointer-events", "none");
}

function drawMain() {
    const wrap = document.getElementById("main-wrap");
    const w = Math.max(560, Math.floor(wrap.clientWidth));
    const padL = 44, padR = 14;
    const f = D.film;
    Y = { tcolor: [6, 62], tmatch: [65, 72], tAxis: 76, link: [100, 235], used: [237, 247], barcode: [249, 305] };
    Y.fAxis = Y.barcode[1] + 4;
    const H = Y.fAxis + 24;
    const svg = d3.select("#main")
        .attr("width", "100%")
        .attr("height", H)
        .attr("viewBox", `0 0 ${w} ${H}`)
        .attr("preserveAspectRatio", "none");
    svg.selectAll("*").remove();
    tx = d3.scaleLinear([0, D.duration], [padL, w - padR]);
    fx = d3.scaleLinear([0, 1], [padL, w - padR]);
    const label = (y, t) => svg.append("text").attr("class", "lbl").attr("x", padL - 8).attr("y", y).attr("text-anchor", "end").text(t);

    const centre = r => (r[0] + r[1]) / 2 + 4;
    label(centre(Y.tcolor), "trailer");
    label(centre(Y.barcode), "film");

    const tcol = D.shot_colors || [];
    svg.append("g").selectAll("rect").data(D.shots).join("rect")
        .attr("x", s => tx(s[0])).attr("width", s => Math.max(0.5, tx(s[1]) - tx(s[0])))
        .attr("y", Y.tcolor[0]).attr("height", Y.tcolor[1] - Y.tcolor[0]).attr("fill", (_, i) => tcol[i] || "var(--unmatched)");
    svg.append("g").attr("class", "tcells").selectAll("rect").data(D.shots).join("rect")
        .attr("x", s => tx(s[0]) + 1).attr("width", s => Math.max(1, tx(s[1]) - tx(s[0]) - 2))
        .attr("y", Y.tmatch[0]).attr("height", Y.tmatch[1] - Y.tmatch[0])
        .attr("fill", s => s[2] ? "var(--matched)" : "none");  // no match is left empty
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${Y.tAxis})`)
        .call(d3.axisBottom(tx).ticks(Math.round(W / 110)).tickFormat(fmtT).tickSizeOuter(0));

    // links: trailer shot -> where it is in the film
    const y0 = Y.tAxis + 18, mid = (y0 + Y.link[1]) / 2;
    svg.append("g").attr("class", "links").selectAll("path").data(D.shots.map((s, i) => [s, i]).filter(d => d[0][3] >= 0))
        .join("path").attr("class", "link")
        .attr("d", ([s]) => { const a = tx((s[0] + s[1]) / 2), b = fx(f.story_pos[s[3]]); return `M${a},${y0} C${a},${mid} ${b},${mid} ${b},${Y.link[1]}`; });

    // film: shots used by the trailer, then the color barcode
    const shots = d3.range(f.n);
    svg.append("g").selectAll("rect").data(shots.filter(i => f.in_trailer[i])).join("rect")
        .attr("x", i => fx(f.story_pos[i]) - 1).attr("width", 2).attr("y", Y.used[0]).attr("height", Y.used[1] - Y.used[0]).attr("fill", "var(--used)");
    if (f.color) {
        svg.append("g").selectAll("rect").data(shots).join("rect")
            .attr("x", i => fx(f.start[i])).attr("width", i => Math.max(0.5, fx(f.end[i]) - fx(f.start[i])))
            .attr("y", Y.barcode[0]).attr("height", Y.barcode[1] - Y.barcode[0]).attr("fill", i => f.color[i] || "var(--unmatched)");
    }
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${Y.fAxis})`)
        .call(d3.axisBottom(fx).ticks(10).tickFormat(d3.format(".0%")).tickSizeOuter(0));

    svg.append("rect").attr("id", "trailer-hi").attr("class", "outline").attr("rx", 1)
        .attr("y", Y.tcolor[0] - 3).attr("height", Y.tmatch[1] - Y.tcolor[0] + 6).style("display", "none");
    svg.append("rect").attr("id", "film-hi").attr("class", "outline").attr("rx", 1)
        .attr("y", Y.used[0] - 3).attr("height", Y.barcode[1] - Y.used[0] + 6).style("display", "none");
    svg.append("line").attr("id", "playhead").attr("y1", Y.tcolor[0]).attr("y2", Y.tmatch[1]);

    // the trailer band is the scrubber: press or drag anywhere on it to seek
    let scrubbing = false;
    const t = ev => tx.invert(d3.pointer(ev, svg.node())[0]);
    svg.append("rect").attr("class", "scrub").attr("x", padL).attr("width", w - padL - padR)
        .attr("y", Y.tcolor[0]).attr("height", Y.tmatch[1] - Y.tcolor[0]).attr("fill", "transparent")
        .on("pointerdown", function (ev) { scrubbing = true; this.setPointerCapture(ev.pointerId); hideTip(); preview = null; locked = false; seek(t(ev)); })
        .on("pointerup pointercancel", () => { scrubbing = false; })
        .on("pointermove", ev => {
            const tt = t(ev);

            if (scrubbing) return seek(tt);

            const i = shotAt(tt);
            const s = D.shots[i];

            hover({ trailer: i, film: s[3] });
            hideTip();
        })
        .on("pointerleave", unhover);

    // film shots: click one the trailer uses to jump there (again for its next use); others just show
    svg.append("g").selectAll("rect").data(shots).join("rect").attr("class", "hit")
        .attr("x", i => fx(f.start[i])).attr("width", i => Math.max(4, fx(f.end[i]) - fx(f.start[i])))
        .attr("y", Y.used[0]).attr("height", Y.barcode[1] - Y.used[0]).attr("fill", "transparent")
        .on("pointermove", (ev, i) => { hover({ film: i }); showTip(ev, frame("f", i) + `<div>Film shot ${i + 1}, ${Math.round(100 * f.story_pos[i])}% in</div>`); })
        .on("pointerleave", unhover)
        .on("click", (ev, i) => {
            const users = usersOf(i);
            hideTip();

            focusFilm = i;
            preview = null;
            locked = false;
            render();

            if (users.length) {
                const nxt = users.find(u => u > cur) ?? users[0];
                seek(starts[nxt] + 0.01);
            }
        });
}

// seek
function seek(t) {
    t = Math.max(0, Math.min(D.duration, t));
    focusFilm = null;
    preview = null;

    if (ytMedia) {
        ytMedia.currentTime = t;

        // If currently paused, briefly play/pause so YouTube decodes and displays the new frame
        if (!isPlaying()) {
            ytMedia.play();
            clearTimeout(seek._pauseTimer);
            seek._pauseTimer = setTimeout(() => {
                ytMedia.pause();
                ytMedia.currentTime = t;
            }, 60);
        }
    }

    follow(t);
}

// scatter helpers: a visible dot plus a 24px transparent hit target
function scatter(svg, data, cls, cx, cy, on) {
    svg.append("g").selectAll("circle").data(data).join("circle").attr("class", cls).attr("r", 4.5).attr("cx", cx).attr("cy", cy);
    svg.append("g").selectAll("circle").data(data).join("circle").attr("class", "hit").attr("r", 12).attr("fill", "transparent")
        .attr("cx", cx).attr("cy", cy).on("pointermove", on.move).on("pointerleave", on.leave).on("click", on.click);
}
function axes(svg, x, y, w, H, m, xf, xl, yl) {
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(5).tickFormat(xf).tickSizeOuter(0));
    svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat(d3.format(".0%")).tickSizeOuter(0));
    svg.append("text").attr("class", "lbl").attr("x", w - m.r).attr("y", H - 4).attr("text-anchor", "end").text(xl);
    svg.append("text").attr("class", "lbl").attr("x", m.l).attr("y", 10).attr("text-anchor", "middle").text(yl);
}

function drawOrder() {
    const host = document.getElementById("order").parentNode;
    const w = host.clientWidth, H = 300, m = { l: 0, r: 12, t: 24, b: 34 };   // room for the axis name under the ticks
    const svg = d3.select("#order").attr("width", w).attr("height", H).attr("viewBox", `0 0 ${w} ${H}`);
    svg.selectAll("*").remove();
    const x = d3.scaleLinear([0, D.duration], [m.l, w - m.r]), y = d3.scaleLinear([0, 1], [H - m.b, m.t]);
    svg.append("line").attr("class", "diag").attr("x1", x(0)).attr("y1", y(0)).attr("x2", x(D.duration)).attr("y2", y(1));
    svg.append("text").attr("class", "lbl-2").attr("x", w - m.r).attr("y", 10).attr("text-anchor", "end").text("in film order");
    const pts = D.shots.map((s, i) => [s, i]).filter(d => d[0][3] >= 0);
    scatter(svg, pts, "dot", ([s]) => x((s[0] + s[1]) / 2), ([s]) => y(D.film.story_pos[s[3]]), {
        move: (ev, [s, i]) => { hover({ trailer: i, film: s[3] }); showTip(ev, `<div class="pair">${frame("t", i)}${frame("f", s[3])}</div><div>Shot ${i + 1}</div>`); },
        leave: unhover,
        click: (ev, [s]) => { preview = null; locked = false; hideTip(); seek(s[0] + 0.01); },
    });
    axes(svg, x, y, w, H, m, fmtT, "trailer time", "");
    svg.append("text").attr("class", "lbl-2").attr("x", 4).attr("y", 10).text("film position");
}

document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
        document.querySelectorAll(".tab-pane").forEach(p => p.classList.add("is-hidden"));

        btn.classList.add("active");
        document.getElementById(btn.dataset.tab).classList.remove("is-hidden");

        // each tab shows its own legend, if it has one
        document.querySelectorAll(".tab-legend").forEach(l => { l.style.display = l.dataset.for === btn.dataset.tab ? "flex" : "none"; });
    });
});

init();