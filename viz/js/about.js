// About, visual version: the project left to right in five stages; each stage is a tab that opens its
// detail panel below (only the open one takes room; Back and Next walk through them). Everything is plain SVG
// colored by CSS classes, so the theme switch needs no redraw. Figures keep their room while their data loads
// and have a stand-in or a text-only step for when it can't be had.
(function () {
    const SITE = window.SITE || null;
    const DATA = (SITE && SITE.data) || "data/";
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const $ = id => document.getElementById(id);
    const put = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
    const svg = (w, h, body, label) => `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}">${body}</svg>`;
    const hold = (w, h) => `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true"></svg>`;   // a figure's room, before its data
    const getJson = url => fetch(url).then(r => r.ok ? r.json() : Promise.reject(new Error(String(r.status))));
    const quiet = p => { p.catch(() => { }); return p; };   // a failed load is handled where the data is used
    const rq1 = quiet(getJson(`${DATA}rq1.json`));          // the Findings numbers
    const films = quiet(getJson(`${DATA}index.json`));      // every film with its year
    const pathOf = (pts, x, y) => "M" + pts.map(p => `${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join("L");
    const xm = l => `${+l.toPrecision(2)}x`;                // a multiple, as the Findings page writes it (1.47 is "1.5x")
    const phoneMq = window.matchMedia("(max-width: 640px)");   // two stages a row: mini text is set larger (about.css)
    // the feature counts (features.html, model_report.json, feature_groups.json): per film shot position, dialogue,
    // shot scale, content, editing and CLIP; per trailer pacing, visuals, story, sound, dialogue
    const SHOT_GROUPS = [3, 4, 6, 20, 2, 64], TRAILER_FAMS = [10, 21, 8, 9, 13];
    // a fixed shuffle, so the drawn stand-ins look the same on every load
    const hash = i => { const x = Math.sin(i * 12.9898 + 4.1414) * 43758.5453; return x - Math.floor(x); };
    // films per year as bars; `big` adds the axis, the title, the decade labels and, for each year, a column as
    // wide as its slot and as tall as the plot that shows the year's count over its bar while it is hovered
    // (about.css) or, on a touch screen, tapped (the listener under drawFilms)
    function yearBars(list, W, H, big) {
        const count = new Map();
        for (const f of list) if (Number.isFinite(f.year)) count.set(f.year, (count.get(f.year) || 0) + 1);
        const years = [...count.keys()];
        if (years.length < 2) return "";
        const y0 = Math.min(...years), y1 = Math.max(...years), top = Math.max(...count.values());
        // the small one's two year labels are set larger on a phone (about.css), so they get more room there
        const x0 = big ? 40 : 0, x1 = W - (big ? 4 : 0), t = big ? 34 : 2, base = H - (big ? 44 : phoneMq.matches ? 17 : 14), step = top > 40 ? 20 : 10;
        const pitch = (x1 - x0) / (y1 - y0 + 1), x = yr => x0 + (yr - y0) * pitch;
        const yMax = big ? Math.ceil(top / step) * step : top;   // the axis runs to a round number over the tallest bar
        const y = v => base - (base - t) * v / yMax;
        let out = "";
        if (big) {
            out += `<text class="name" x="${x0}" y="16">Films per year</text>` +
                `<text x="${x1}" y="16" text-anchor="end">${list.length.toLocaleString("en-US")} films, ${y0} to ${y1}</text>`;
            for (let v = 0; v <= yMax; v += step)
                out += `<line class="${v ? "tick" : "base"}" x1="${x0}" x2="${x1}" y1="${y(v)}" y2="${y(v)}"/>` +
                    `<text x="${x0 - 8}" y="${y(v) + 4.5}" text-anchor="end">${v}</text>`;
            for (let d = Math.ceil(y0 / 10) * 10; d <= y1; d += 10)
                out += `<text x="${(x(d) + pitch / 2).toFixed(1)}" y="${base + 22}" text-anchor="middle">${d}</text>`;
        } else {
            out += `<line class="base" x1="0" x2="${W}" y1="${base}" y2="${base}"/>` +
                `<text x="0" y="${H - 2}">${y0}</text><text x="${W}" y="${H - 2}" text-anchor="end">${y1}</text>`;
        }
        const pad = big ? 0.8 : 0.3;
        for (let yr = y0; yr <= y1; yr++) {
            const v = count.get(yr) || 0;
            if (!v) continue;
            const bar = `<rect class="yr" x="${(x(yr) + pad).toFixed(1)}" y="${y(v).toFixed(1)}" width="${(pitch - 2 * pad).toFixed(1)}" height="${(base - y(v)).toFixed(1)}"/>`;
            out += !big ? bar : `<g class="yrcol"><rect class="hit" x="${x(yr).toFixed(1)}" y="${t - 12}" width="${pitch.toFixed(1)}" height="${base - t + 12}"/>${bar}` +
                `<text class="cnt" x="${(x(yr) + pitch / 2).toFixed(1)}" y="${(y(v) - 5).toFixed(1)}" text-anchor="middle">${v}</text></g>`;
        }
        return svg(W, H, out, `Films per year, ${y0} to ${y1}: most are from after 1990`);
    }

    /* ---------- the summary: five stages, each with a small picture of its number ---------- */

    const FW = 200, FH = 76;
    function flowFigures() {
        const phone = phoneMq.matches;
        // step 2 in small: a row of trailer shots over the film's shots, each linked (in the matched-link blue, as
        // in the step's own figure) to the film shot it came from; 10 of the 11 find one, which is the 91%. The
        // links draw in one after the other when the stages come into view (about.css)
        const nT = 11, tw = 14.5, tg = (FW - nT * tw) / (nT - 1), nF = 48, fw = 2.6, fg = (FW - nF * fw) / (nF - 1);
        const to = [9, 3, 21, 23, 14, 33, -1, 38, 30, 44, 46];   // each trailer shot's film shot; -1: a title card, no match
        const tx = i => i * (tw + tg), fx = j => j * (fw + fg), hit = new Set(to);
        // the two rows sit closer together on a phone, where the labels are set larger
        const ty = phone ? 15 : 13, th = 11, fy = phone ? 49 : 52, fh = phone ? 11 : 12, y0 = ty + th, y1 = fy - 5;
        let m = `<text x="0" y="${phone ? 11 : 9}">trailer</text><text x="0" y="${phone ? 75 : 74}">film</text>`;
        for (let j = 0; j < nF; j++)
            m += `<rect class="${hit.has(j) ? "mf-hit" : "mf"}" x="${fx(j).toFixed(1)}" y="${fy}" width="${fw}" height="${fh}" rx="0.8"/>`;
        to.forEach((j, i) => {
            if (j < 0) return void (m += `<rect class="mt-miss" x="${(tx(i) + 0.5).toFixed(1)}" y="${ty + 0.5}" width="${tw - 1}" height="${th - 1}" rx="1.5"/>`);
            const x0 = (tx(i) + tw / 2).toFixed(1), x1 = fx(j) + fw / 2, mid = (y0 + y1) / 2;
            m += `<rect class="mt" x="${tx(i).toFixed(1)}" y="${ty}" width="${tw}" height="${th}" rx="1.5"/>` +
                `<g style="--d:${i * 70}ms"><path class="ml" pathLength="1" d="M${x0},${y0} C${x0},${mid + 1} ${x1.toFixed(1)},${mid - 1} ${x1.toFixed(1)},${y1}"/>` +
                `<path class="ml-head" d="M${(x1 - 2.6).toFixed(1)},${y1 - 1} h5.2 l-2.6,4.6z"/></g>`;
        });
        put("fv-1", svg(FW, FH, m, "10 of 11 trailer shots linked to the film shots they came from; one title card has no match"));
        // picture, sound and words go into a table of numbers: a frame, a waveform and subtitle lines feed a
        // grid whose columns are the features, per film shot (purple) then per trailer (blue), in proportion to
        // their counts. The cells fill in when the stages come into view (about.css)
        const nShot = SHOT_GROUPS.reduce((s, v) => s + v, 0), nTrailer = TRAILER_FAMS.reduce((s, v) => s + v, 0);
        const num = $("fnum-2");
        if (num) { num.dataset.to = nShot + nTrailer; num.textContent = `${nShot + nTrailer} features`; }
        const cols = 16, rows = 6, cs = Math.round(cols * nShot / (nShot + nTrailer)), gx = 58, cw = (FW - gx) / cols;
        let c = `<g class="mx-in">` +
            `<rect x="1" y="3" width="20" height="15" rx="2"/><path d="M5 3v15M17 3v15"/>` +
            `<path d="M1 37h3M6 33v8M9 30v14M12 34v6M15 31v12M18 35v4M21 37h0"/>` +
            `<rect x="1" y="56" width="20" height="15" rx="2"/><path d="M5 62h9M5 66h12"/>` +
            `<path class="mx-arrow" d="M25 10.5C38 10.5 38 37 50 37M25 37H50M25 63.5C38 63.5 38 37 50 37"/>` +
            `<path class="mx-head" d="M49 33.5l5 3.5-5 3.5z"/></g>`;
        for (let r = 0; r < rows; r++)
            for (let k = 0; k < cols; k++) {
                const v = 0.3 + 0.7 * hash(r * cols + k + 7);
                c += `<rect class="mx ${k < cs ? "mx-s" : "mx-t"}" style="--o:${v.toFixed(2)};--d:${(r * 70 + k * 18)}ms" ` +
                    `x="${(gx + k * cw).toFixed(1)}" y="${(4 + r * 11.5).toFixed(1)}" width="${(cw - 1.6).toFixed(1)}" height="9.5" rx="1.5"/>`;
            }
        put("fv-2", svg(FW, FH, c, `Picture, sound and words become a table: ${nShot} features per film shot and ${nTrailer} per trailer`));
        // two plain bars on one scale, each with its share: the stage's own figure (15%) is read here
        const LX = phone ? 66 : 46, x = v => LX + (FW - LX - (phone ? 34 : 30)) * v / 15;
        const row = (name, v, cls, y) => `<text x="0" y="${y + 15}">${name}</text>` +
            `<rect class="${cls}" x="${LX}" y="${y}" width="${x(v) - LX}" height="22" rx="2"/>` +
            `<text class="v" x="${x(v) + 5}" y="${y + 15}">${v}%</text>`;
        put("fv-3", svg(FW, FH, row("model", 15, "bar-m", 12) + row("random", 5.4, "bar-r", 44), "Model 15%, random picks 5.4%"));
    }
    async function flowData() {
        // without its drawing a stage keeps its text
        films.then(list => { const fig = Array.isArray(list) ? yearBars(list, FW, FH, false) : ""; if (fig) put("fv-0", fig); }).catch(() => { });
        let D;
        try { D = await rq1; } catch (e) { return put("fig-4a", ""); }   // the stage keeps its text
        const rows = D && D.story;
        if (!Array.isArray(rows) || rows.length < 3 || !rows.every(r => r.lift > 0)) return put("fig-4a", "");
        // one real finding: how often shots are picked, by where they sit in the film; the first point carries
        // its multiple (the number the stage's sentence quotes)
        const lo = Math.min(0.5, ...rows.map(r => r.lift)), hi = Math.max(2, ...rows.map(r => r.lift));
        const x = v => 2 + (FW - 4) * v, y = v => 56 - 52 * (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo));
        put("fv-4", svg(FW, FH,
            `<line class="ref" x1="0" x2="${FW}" y1="${y(1)}" y2="${y(1)}"/>` +
            `<text x="0" y="${y(1) + (phoneMq.matches ? 15 : 12)}">average</text>` +
            `<path class="spark" d="${pathOf(rows.map(r => [r.level, r.lift]), x, y)}"/>` +
            `<circle class="spark-dot" cx="${x(rows[0].level).toFixed(1)}" cy="${y(rows[0].lift).toFixed(1)}" r="3"/>` +
            `<text class="v" x="${(x(rows[0].level) + 7).toFixed(1)}" y="${(y(rows[0].lift) - 4).toFixed(1)}">${xm(rows[0].lift)}</text>` +
            `<text x="0" y="72">start of film</text><text x="${FW}" y="72" text-anchor="end">end</text>`,
            `Shots from the start of the film are picked ${xm(rows[0].lift)} as often as average; later shots less often`));
        const first = rows[0];
        if ($("fnum-4")) $("fnum-4").textContent = xm(first.lift);
        if ($("learn-x")) $("learn-x").textContent = `${first.lift.toFixed(1)} times`;   // "1.5 times as often"
        figLearned(D, rows, lo, hi);
        // what the bars' names mean, as notes for the site's tooltip, added from outside (figLearned is Estee's)
        const NAMES = {
            "wide shots": "wide shots: the camera far back",
            "long takes": "long takes: the longest 20% of a film's shots",
            "close-ups": "close-ups: the camera right on a face or an object",
        };
        document.querySelectorAll("#fig-4a text.name").forEach(t => {
            const tip = NAMES[t.textContent], lab = t.previousElementSibling, bar = lab && lab.previousElementSibling;
            if (tip) for (const el of [t, lab, bar]) if (el) el.dataset.tip = tip;
        });
    }
    // the last panel's findings: the position curve at full size, and three more effects read from the same data
    function figLearned(D, rows, lo, hi) {
        const W = 300, H = 175, x0 = 8, x1 = 292, t = 22, base = 148;
        const x = v => x0 + (x1 - x0) * v;
        const y = v => base - (base - t) * (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo));

        const first = rows[0];
        const last = rows[rows.length - 1];

        const curve = `
        <line class="ref" x1="${x0}" x2="${x1}" y1="${y(1)}" y2="${y(1)}"/>
        <text x="${x0}" y="${y(1) + 16}">average</text>
        <path class="slope pos" d="${pathOf(rows.map(r => [r.level, r.lift]), x, y)}"/>
        <circle class="dot pos" cx="${x(first.level)}" cy="${y(first.lift)}" r="6"/>
        <text class="big" x="${x(first.level) + 12}" y="${y(first.lift) + 2}">${xm(first.lift)}</text>
        <circle class="dot pos" cx="${x(last.level)}" cy="${y(last.lift)}" r="4"/>
        <text x="${x0}" y="${H - 6}">start of film</text>
        <text x="${x1}" y="${H - 6}" text-anchor="end">end</text>
    `;

        const curveCol = `
        <div class="fig-col">
            <p class="fig-note">How often a shot is picked, by where it sits in the film</p>
            ${svg(W, H, curve, `Shots from the start of the film are picked ${xm(first.lift)} as often as average`)}
        </div>
    `;

        const pick = (key, level, name) => {
            const r = (D[key] || []).find(q => q.level === level);
            return r && r.lift > 0 ? [name, r.lift] : null;
        };

        const more = [
            pick("scale", "long", "wide shots"),
            pick("length", "longest 20%", "long takes"),
            pick("scale", "close-up", "close-ups")
        ].filter(Boolean);

        let barCol = "";
        if (more.length) {
            const BW = 300, BH = 175, mid = 145, k = 320;
            const bx = v => mid + k * Math.log(v);
            const rowGap = 52;
            const startY = 38;

            let rowsSvg = `
            <line class="ref" x1="${mid}" x2="${mid}" y1="22" y2="${BH - 14}"/>
            <text x="${mid}" y="14" text-anchor="middle">average</text>
        `;

            more.forEach(([name, v], i) => {
                const yy = startY + i * rowGap;
                const a = Math.min(mid, bx(v));
                const b = Math.max(mid, bx(v));
                const up = v >= 1;

                rowsSvg += `
                <rect class="${up ? "up" : "dn"}" x="${a}" y="${yy}" width="${Math.max(3, b - a)}" height="22" rx="3"/>
                <text class="lab" x="${up ? b + 8 : a - 8}" y="${yy + 16}" text-anchor="${up ? "start" : "end"}">${xm(v)}</text>
                <text class="name" x="${up ? mid - 10 : mid + 10}" y="${yy + 16}" text-anchor="${up ? "end" : "start"}">${name}</text>
            `;
            });

            barCol = `
            <div class="fig-col">
                <p class="fig-note">Against the average shot</p>
                ${svg(BW, BH, rowsSvg, more.map(m => `${m[0]} ${xm(m[1])}`).join(", "))}
            </div>
        `;
        }

        put("fig-4a", `${curveCol}${barCol}`);
    }

    // numbers count up and the flow draws itself, once, when the card scrolls into view
    function flowMotion() {
        const flow = $("flow");
        if (!flow || reduced.matches || !("IntersectionObserver" in window)) return;
        // on a slow line the page can be painted before this script arrives: what was already shown stays put
        if (performance.getEntriesByName && performance.getEntriesByName("first-contentful-paint").length) return;
        const all = [...flow.querySelectorAll(".stage")], nums = [...flow.querySelectorAll(".stage-num[data-to]")];
        const fmt = (el, v) => {
            const dp = +el.dataset.dp;
            return (el.dataset.pre || "") + (dp ? v.toFixed(dp) : Math.round(v).toLocaleString("en-US")) + (el.dataset.unit || "");
        };
        flow.classList.add("anim");
        nums.forEach(el => { el.textContent = fmt(el, 0); });
        const io = new IntersectionObserver(entries => {
            if (!entries.some(e => e.isIntersecting)) return;
            io.disconnect();
            flow.classList.add("go");
            nums.forEach(el => {
                const to = +el.dataset.to, t0 = performance.now() + all.indexOf(el.closest(".stage")) * 220, dur = 900;
                const tick = now => {
                    const k = Math.max(0, Math.min(1, (now - t0) / dur)), e = 1 - Math.pow(1 - k, 3);
                    el.textContent = fmt(el, to * e);
                    if (k < 1) requestAnimationFrame(tick);
                };
                requestAnimationFrame(tick);
            });
        }, { threshold: 0.25 });
        io.observe(flow.querySelector(".flow-row") || flow);   // the stages, not the card: an open step can make the card taller than the screen
    }

    /* ---------- Jurassic Park: the intro strip, and real frames for step 2 ---------- */

    const FILM_ID = "tt0107290";
    const dkData = quiet(getJson(`${DATA}${FILM_ID}.json`));   // small; the intro needs it first

    // intro: every shot of the film as a thin bar in its own color, placed by time; ticks above mark the
    // shots the trailer used. Its room is kept from the first paint (about.css), so the text under it doesn't
    // jump when the film arrives; without the data the strip is taken away.
    async function introStrip() {
        const fig = $("intro-strip"), plot = $("strip-plot");
        if (!fig || !plot) return;
        const gone = () => fig.classList.add("is-gone");
        let D;
        try { D = await dkData; } catch (e) { return gone(); }
        const f = D && D.film;
        const n = f && f.n, col = f && f.color, used = f && f.in_trailer;
        if (!(n > 1) || !Array.isArray(col) || col.length !== n || !Array.isArray(used) || used.length !== n) return gone();
        const timed = Array.isArray(f.start) && Array.isArray(f.end) && f.start.length === n && f.end.length === n &&
            f.end[n - 1] <= 1.001;
        const a = i => timed ? f.start[i] : i / n, b = i => timed ? f.end[i] : (i + 1) / n;
        const hex = c => /^#[0-9a-f]{3,8}$/i.test(c) ? c : "#777";
        const nUsed = used.reduce((s, v) => s + (v ? 1 : 0), 0);
        const name = String(D.title || "Jurassic Park").replace(/\s*\(\d{4}\)\s*$/, "").replace(/[&<>"]/g, "");
        const label = `${name}: ${n.toLocaleString("en-US")} shots, the trailer used ${nUsed}`;
        $("strip-label").textContent = label;
        fig.classList.add("is-drawn");
        let lastW = 0;
        const draw = () => {
            const W = Math.round(plot.clientWidth), H = Math.round(plot.clientHeight);
            if (!W || !H || W === lastW) return;
            lastW = W;
            const tk = H > 60 ? 10 : 8, gap = 4, y0 = tk + gap, bh = H - y0, x = v => v * W;
            let bars = "", ticks = "";
            for (let i = 0; i < n; i++) {
                const xa = x(a(i)), w = Math.max(x(b(i)) - xa, 0.6) + 0.6;   // a hair of overlap, so no seams
                bars += `<rect x="${xa.toFixed(2)}" y="${y0}" width="${w.toFixed(2)}" height="${bh}" fill="${hex(col[i])}"/>`;
                if (used[i]) ticks += `<rect x="${(x((a(i) + b(i)) / 2) - 1).toFixed(2)}" y="0" width="2" height="${tk}"/>`;
            }
            plot.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${label}. ` +
                `Each shot of the film is a thin bar in its own color, in film order; marks above show the shots in the trailer.">` +
                `<g shape-rendering="crispEdges">${bars}</g>` +
                `<rect class="edge" x="0.5" y="${y0 + 0.5}" width="${W - 1}" height="${bh - 1}" shape-rendering="crispEdges"/>` +
                `<g class="used">${ticks}</g></svg>`;
        };
        draw();
        if ("ResizeObserver" in window) {
            let raf = 0;
            new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); }).observe(plot);
        }
    }
    introStrip();
    const WANT = [30, 35, 59];   // trailer shots picked by eye: bright, clearly the same shot
    const clock = s => {
        s = Math.round(s);
        const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), ss = String(s % 60).padStart(2, "0");
        return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
    };
    const loadImage = src => new Promise((ok, no) => {
        const im = new Image();
        im.onload = () => ok(im);
        im.onerror = () => no(new Error("no image"));
        im.src = src;
    });
    // one frame of a thumbnail sheet: its box is there at full size from the start, in a calm waiting state, and
    // the frame fades in when the sheet has loaded
    const sprite = (sheet, i, kind) =>
        `<div class="box is-waiting" data-sheet="${kind}" data-i="${i}" style="aspect-ratio:${sheet.w}/${sheet.h}"></div>`;
    // the thumbnail sheets ("t" trailer, "m" the film still each trailer shot matched), each loaded once and only when frames are wanted:
    // the film's sheet is big, so it waits until the stages are on screen or the step that shows frames is opened
    let wantFrames;
    const framesWanted = new Promise(ok => { wantFrames = ok; });
    const sheets = {};
    function sheet(kind) {
        if (!sheets[kind]) sheets[kind] = quiet((async () => {
            if (!SITE || !SITE.frames) throw new Error("no frames here");
            const D = await dkData, S = D && D.sheets && D.sheets[kind];
            if (!S || !S.file || !(S.cols > 0) || !(S.rows > 0)) throw new Error("no sheet");
            await framesWanted;
            const im = await loadImage(SITE.frames + S.file);
            if (im.decode) await im.decode().catch(() => { });   // decoded off the main thread, where the browser can
            return { im, cols: S.cols, rows: S.rows };
        })());
        return sheets[kind];
    }
    // one frame cut out of a loaded sheet into a canvas of its own. The film's sheet is about 16,000 by 4,600
    // pixels: painted as a background it froze the page for a second or more each time a step with frames
    // opened, so each frame is copied out once (off the main thread where createImageBitmap can) and the
    // sheet itself is never painted.
    async function cutFrame({ im, cols, rows }, i) {
        const w = Math.round(im.naturalWidth / cols), h = Math.round(im.naturalHeight / rows);
        const sx = (i % cols) * w, sy = Math.floor(i / cols) * h;
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d");
        let bm = null;
        if (window.createImageBitmap) try { bm = await createImageBitmap(im, sx, sy, w, h); } catch (e) { /* drawn from the sheet below */ }
        if (bm) { ctx.drawImage(bm, 0, 0); if (bm.close) bm.close(); }
        else ctx.drawImage(im, sx, sy, w, h, 0, 0, w, h);
        return c;
    }
    // puts a frame into every box of a figure that waits for this sheet
    const develop = (el, kind) => sheet(kind).then(sh => Promise.all(
        [...el.querySelectorAll(`.box[data-sheet="${kind}"]`)].map(async b => {
            b.appendChild(await cutFrame(sh, +b.dataset.i));
            b.classList.remove("is-waiting");
        })));
    const filmAt = (D, j) => {
        const starts = D.film.start, run = D.film.runtime;
        if (!starts || starts[j] == null) return "";
        return clock(starts[starts.length - 1] <= 1 && run ? starts[j] * run : starts[j]);
    };
    const title = D => String(D.title || "Jurassic Park").replace(/[&<>"]/g, "");

    // step 2: three matched pairs. The layout is drawn as soon as the film's data is in, with waiting boxes; the
    // frames fade into them. Where there are no frames, or they fail, the drawn version stands in.
    let cap1 = "";   // the caption written in the page: it goes with the drawn version
    async function showPairs() {
        const drawn = () => { put("fig-1", figMatchDrawn()); put("cap-1", cap1); };
        if (!SITE || !SITE.frames) return drawn();
        let D;
        try { D = await dkData; } catch (e) { return drawn(); }
        const S = D && D.sheets;
        if (!S || !S.t || !S.m || !Array.isArray(D.shots) || !D.film) return drawn();
        const ok = i => {
            const s = D.shots[i];
            return s && s[2] === 1 && s[3] >= 0 && i < S.t.cols * S.t.rows && i < S.m.cols * S.m.rows;
        };
        const picks = WANT.filter(ok);   // if the data changed under these, the drawn version stays
        if (!picks.length) return drawn();
        let html = `<span class="col-h">Trailer shot</span><span></span><span class="col-h">Film shot</span>`;
        for (const i of picks) {
            const s = D.shots[i];
            // the link points from the trailer shot to its film shot and carries the match's cosine similarity
            html += `<div class="shot">${sprite(S.t, i, "t")}<span class="t">${clock(s[0])}</span></div>` +
                `<div class="wire" aria-hidden="true">${Number.isFinite(s[4]) ? `<span>${s[4].toFixed(2)}</span>` : ""}</div>` +
                `<div class="shot">${sprite(S.m, i, "m")}<span class="t">${filmAt(D, s[3])}</span></div>`;
        }
        put("fig-1", `<div class="pairs is-waiting" role="img" aria-label="Three trailer shots, each next to the film shot it was matched to">${html}</div>`);
        put("cap-1", `${title(D)}. <a href="trailerView.html?id=${FILM_ID}">See other shots from the trailer.</a>`);
        const el = $("fig-1").firstElementChild;
        Promise.all([develop(el, "t"), develop(el, "m")]).then(() => el.classList.remove("is-waiting"), drawn);
    }

    /* ---------- drawn figures ---------- */

    // step 2, drawn version (stands in where there are no frames, or they fail to load)
    function figMatchDrawn() {
        const W = 700, H = 380, tw = 60, th = 38, fw = 11, fh = 44, ty = 40, fy = 292;
        const nT = 9, nF = 46, tGap = (W - nT * tw) / (nT - 1), fGap = (W - nF * fw) / (nF - 1);
        const links = [[0, 9], [1, 3], [2, 21], [3, 22], [4, 14], [6, 37], [7, 30], [8, 44]];   // trailer block to film block
        const hit = new Set(links.map(l => l[1])), found = new Set(links.map(l => l[0]));
        const tx = i => i * (tw + tGap), fx = j => j * (fw + fGap);
        let out = `<text class="name" x="0" y="20">Trailer</text><text class="name" x="0" y="${fy + fh + 28}">Film</text>`;
        for (const [i, j] of links) {
            const x0 = tx(i) + tw / 2, x1 = fx(j) + fw / 2, y0 = ty + th, y1 = fy;
            out += `<path class="link" d="M${x0},${y0} C${x0},${y0 + 110} ${x1},${y1 - 110} ${x1},${y1}"/>`;
        }
        for (let i = 0; i < nT; i++)
            out += `<rect class="${found.has(i) ? "frame-t" : "frame-miss"}" x="${tx(i)}" y="${ty}" width="${tw}" height="${th}" rx="4"/>`;
        for (let j = 0; j < nF; j++)
            out += `<rect class="${hit.has(j) ? "frame-t" : "frame-f"}" x="${fx(j)}" y="${fy}" width="${fw}" height="${fh}" rx="2"/>`;
        out += `<text x="${tx(5) + tw / 2}" y="${ty + th + 20}" text-anchor="middle">title card</text>`;
        return svg(W, H, out, "Trailer shots linked to the film shots they came from; one title card has no match");
    }

    // step 3: from the raw inputs and the Shot-matching Model's matches through the tools to both feature tables,
    // 61 features per trailer (blue, for TrailerScope) and 99 per film shot (purple, for the Shot-selection Model).
    // Drawn at the width it is shown at, so its labels are their real size; under PIPE_MIN it isn't made, and
    // the two tables under it (about.html) carry the step with a bar per group (about.css).
    // It reads left to right in seven rows. The input cards are the first design's (the user's favorite part: an
    // outlined card, an icon, a name over one small line); the rest is built around them. The rows are ordered so that every tool sits level with the features
    // it makes and the links barely cross (3 crossings; the first layout had 17): CLIP is drawn twice because it
    // runs twice (on the trailer's keyframes, on the film's stills), and the shot matches, an input the step
    // before made, run through a row of their own next to the three things they feed.
    // Links are thin soft lines in the color of the table they feed (grey before a tool); they carry no
    // quantity, so they are all one width. Every box and bar has a note, shown in the site's tooltip on hover or tap
    // (pipeTips, below); hovering one also brings its own links forward. Inputs and feature families: what the
    // thing is, in a line. Tools and methods: a sentence or two on what it is and what we use it for
    // (TransNetV2, CLIP, librosa, Whisper and VADER are the user's own wording: change them only on request).
    // None of our settings or counts in the notes.
    const PIPE_MIN = 900;
    const esc = t => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const CLIP_NOTE = "CLIP (OpenCLIP ViT-B/32): trained on about two billion image and caption pairs (LAION-2B), so pictures and text share one embedding space. That's how we tag shots with plain prompts like \"a car chase\" without labeling anything.";
    const PIPE_IN = [   // name, small label, row, icon, note, the tool rows it feeds
        ["Trailer video", "YouTube, 360p", 0, "video", "each film's trailer, from YouTube", [0]],
        ["Trailer audio", "ffmpeg, mono 22 kHz", 2.5, "wave", "the trailer's soundtrack, pulled out of the video with ffmpeg", [2, 3]],
        ["Film subtitles", "MovieNet .srt", 4, "subs", "the film's dialogue as timed text", [4]],
        ["Shot matches", "Shot-matching Model", 5, "link", "which film shot each trailer shot came from, found by the Shot-matching Model", []],
        ["Film shots", "MovieNet, 3 stills each", 6, "frames", "the films, already cut into shots by MovieNet, three stills a shot", [6]],
    ];
    const PIPE_TOOLS = [   // by row: name, small label, ran on the GPU cluster, note ("name: what it is", a "|" between two tools in one card)
        ["TransNetV2", "cuts, 3 keyframes a shot", true, "TransNetV2: A 2020 neural network built to find shot boundaries, including slow fades and dissolves, on tiny downscaled frames, so it's fast and still pretty good."],
        ["CLIP ViT-B/32", "tags the trailer's keyframes", true, CLIP_NOTE],
        ["librosa", "waveform analysis", false, "librosa: A Python library for audio analysis, a staple of music-information-retrieval research. It reads loudness, onsets and brightness straight off the waveform, no training needed."],
        ["Whisper small", "speech-to-text transcriber", false, "Whisper: Speech-to-text trained on 680,000 hours of audio. We use it for voice transcription."],
        ["rapidfuzz, VADER", "lines in subtitles, mood", false, "rapidfuzz: A fast fuzzy string matcher built on edit distance. We use it to find the trailer's spoken lines in the film's subtitles.|VADER: A rule-based sentiment scorer made for short, informal text. No training, and it picks up emphasis like caps and \"!!!\"."],
        null,   // the shot matches' own row: an input, with nothing to run
        ["CLIP ViT-B/32", "tags and embeds film stills", true, CLIP_NOTE],
    ];
    const MATCH = 5, CHAINS = [0, 3];   // the matches' row; tools that hand their output to the tool under them
    // the two tables, top to bottom: [name, count, note]; "t" per trailer, "s" per film shot
    const [N_PACING, N_VISUALS, N_STORY, N_SOUND, N_DIALOGUE] = TRAILER_FAMS;
    const PIPE_T = [
        ["Pacing", N_PACING, "how fast the trailer cuts"],
        ["Visuals", N_VISUALS, "what the trailer's shots show"],
        ["Sound", N_SOUND, "how loud and how busy the trailer sounds"],
        ["Dialogue", N_DIALOGUE, "how much the trailer talks, and whether the lines are the film's"],
        ["Story", N_STORY, "where in the film the trailer's shots come from"],
    ];
    const READABLE_N = SHOT_GROUPS.slice(0, 5).reduce((s, v) => s + v, 0), CLIP_N = SHOT_GROUPS[5];
    const PIPE_S = [
        ["Readable", READABLE_N, "features you can name, like position in the film, shot size and what's on screen"],
        ["CLIP", CLIP_N, "CLIP look: the look of the shot, as a compressed CLIP embedding|PCA: Keeps the directions along which the embeddings vary most. We use it to shrink each shot's CLIP embedding to a few features."],
    ];
    const PIPE_EDGES = [   // row it starts in (a tool, or the shot matches), table, row in that table
        [0, "t", 0], [1, "t", 1], [2, "t", 2], [3, "t", 3], [4, "t", 3], [MATCH, "t", 3], [MATCH, "t", 4],
        [4, "s", 0], [6, "s", 0], [6, "s", 1],
    ];
    const ICONS = {
        video: `<rect x="1" y="3" width="18" height="14" rx="3"/><path class="solid" d="M8 7l5 3-5 3z"/>`,
        frames: `<rect x="1" y="6" width="12" height="10" rx="1.5"/><path d="M4 3h12.5a1.5 1.5 0 0 1 1.5 1.5V13"/>`,
        wave: `<path d="M1 10h2M5 6v8M8 3v14M11 7v6M14 4v12M17 8v4"/>`,
        subs: `<rect x="1" y="3" width="18" height="14" rx="2"/><path d="M4 9h8M4 13h12"/>`,
        link: `<rect x="1" y="2" width="7" height="6" rx="1"/><rect x="12" y="12" width="7" height="6" rx="1"/><path d="M4.5 8v3.5a3 3 0 0 0 3 3H12"/>`,
    };
    function figPipeline(W) {
        const top = 24, nh = 42, pitch = 48, rows = PIPE_TOOLS.length;
        const bottom = top + (rows - 1) * pitch + nh, H = bottom + 4;
        const inW = 182, toolW = 192, labW = 84, barW = 22, outW = 196;
        const rest = W - (inW + toolW + 8 + labW + 6 + barW + outW);
        // across: inputs, tools, then for each feature group its name, its block, and the band on to the card
        // that uses it. The spare width goes mostly to the links between tools and features
        const xTool = inW + rest * 0.22, xEnd = xTool + toolW + rest * 0.48, xLab = xEnd + 8, xBar = xLab + labW + 6;
        const xRib = xBar + barW, xOut = W - outW;
        const rowY = r => top + nh / 2 + r * pitch;
        const f1 = v => +v.toFixed(1);
        const attr = t => esc(t).replace(/"/g, "&quot;");
        // a note that doesn't name its own subject ("name: ...", one or two words) gets the card's name
        const note = (name, tip) => attr(/^[\w-]+( [\w-]+)?: /.test(tip) ? tip : `${name}: ${tip}`);
        // a link: a soft line that leaves and arrives level; `a` and `b` name the two things it joins
        const flow = (x0, y0, x1, y1, cls, a, b, lead = 0) => {
            const m = (x1 - x0 - lead) * 0.5;
            return `<path class="flow ${cls}" data-a="${a}" data-b="${b}" d="M${f1(x0)},${f1(y0)}${lead ? ` H${f1(x0 + lead)}` : ""} ` +
                `C${f1(x0 + lead + m)},${f1(y0)} ${f1(x1 - m)},${f1(y1)} ${f1(x1)},${f1(y1)}"/>`;
        };
        // a card: its name over one small line, both in the middle of it
        const card = (x, y, w, h, id, name, sub, cls, tip, extra = "", tx = 12) =>
            `<g class="node ${cls}" data-id="${id}" data-tip="${note(name, tip)}">` +
            `<rect x="${f1(x)}" y="${f1(y)}" width="${w}" height="${f1(h)}" rx="8"/>${extra}` +
            `<text class="nm" x="${f1(x + tx)}" y="${f1(y + h / 2 - 2.5)}">${esc(name)}</text>` +
            `<text class="sb" x="${f1(x + tx)}" y="${f1(y + h / 2 + 12.5)}">${esc(sub)}</text></g>`;

        // the two tables, one under the other, each ONE stacked bar on one shared scale: a segment per group, as
        // tall as its feature count (so the 64 CLIP features are the tallest and the 8 story ones the shortest)
        const gap = 0, between = 34;
        const units = [...PIPE_T, ...PIPE_S].reduce((u, r) => u + r[1], 0);
        const unit = (bottom - top - between) / units;
        const lay = (items, y0) => {
            let y = y0;
            return items.map(([name, n, tip]) => { const g = { name, n, tip, y0: y, y1: y + n * unit }; y = g.y1 + gap; return g; });
        };
        const segT = lay(PIPE_T, top), tBot = segT[segT.length - 1].y1, sTop = tBot + between, segS = lay(PIPE_S, sTop);
        const seg = { t: segT, s: segS };

        let out = `<text class="hd" x="0" y="11">Raw inputs</text><text class="hd" x="${f1(xTool)}" y="11">Tools</text>` +
            `<text class="hd" x="${f1(xLab)}" y="11">Per trailer, ${TRAILER_FAMS.reduce((u, v) => u + v, 0)} features</text>` +
            `<text class="hd" x="${f1(xLab)}" y="${f1(sTop - 13)}">Per film shot, ${READABLE_N + CLIP_N} features</text>` +
            `<text class="hd" x="${f1(xOut)}" y="11">Used by</text>`;

        // from each table's bar straight on to the card that uses it: one band as tall as the bar, level all the
        // way, so the card is exactly as tall as its table
        const ends = {};
        for (const tb of ["t", "s"]) {
            const g = seg[tb], y0 = g[0].y0, y1 = g[g.length - 1].y1;
            ends[tb] = { y: y0, h: y1 - y0 };
            const band = (a0, a1, cls, a) => `<rect class="pour ${cls}" data-a="${a}" data-b="o${tb}" x="${f1(xRib)}" y="${f1(a0)}" ` +
                `width="${f1(xOut - xRib)}" height="${f1(a1 - a0)}"/>`;
            out += band(y0, y1, `${tb} one`, "");
        }

        // links, under the cards. Where several leave one card or reach one group they sit side by side, in the
        // order of where they are going, so they never cross each other on the way out or in. Each ends in a
        // small dot just before its group's name
        const step = 5;
        for (const [i, tb, j] of PIPE_EDGES) {
            const g = seg[tb][j], into = PIPE_EDGES.filter(e => e[1] === tb && e[2] === j), k = into.findIndex(e => e[0] === i);
            const from = PIPE_EDGES.filter(e => e[0] === i), q = from.findIndex(e => e[1] === tb && e[2] === j);
            const y0 = rowY(i) + (q - (from.length - 1) / 2) * step, y1 = (g.y0 + g.y1) / 2 + (k - (into.length - 1) / 2) * step;
            // the shot matches start at their own card and run level across the tools' column before they turn
            out += (i === MATCH ? flow(inW, y0, xEnd, y1, tb, `i${MATCH}`, `${tb}${j}`, xTool + toolW - inW)
                : flow(xTool + toolW, y0, xEnd, y1, tb, `r${i}`, `${tb}${j}`)) +
                `<circle class="stop ${tb}" cx="${f1(xEnd)}" cy="${f1(y1)}" r="2.2"/>`;
        }
        for (const [, , r, , , feeds] of PIPE_IN)
            feeds.forEach((to, q) => { out += flow(inW, rowY(r) + (q - (feeds.length - 1) / 2) * step, xTool, rowY(to), "n", `i${r}`, `r${to}`); });
        // a tool that hands its output to the one under it: a short link down, with a small mark of its direction
        for (const i of CHAINS) {
            const x = xTool + 22, y0 = rowY(i) + nh / 2, y1 = rowY(i + 1) - nh / 2;
            out += `<path class="flow n" data-a="r${i}" data-b="r${i + 1}" d="M${f1(x)},${f1(y0)} V${f1(y1)}"/>` +
                `<path class="tri" d="M${f1(x - 3.5)},${f1(y1 - 4)} h7 l-3.5,4z"/>`;
        }

        // the input cards as first drawn: outlined, an icon, a name over one small line
        PIPE_IN.forEach(([name, sub, r, icon, tip]) => {
            const yy = rowY(r) - nh / 2;
            out += card(0, yy, inW, nh, `i${r}`, name, sub, r === MATCH ? "in m1" : "in", tip,
                `<g class="ic" transform="translate(11,${f1(yy + nh / 2 - 13)}) scale(1.3)">${ICONS[icon]}</g>`, 48);
        });
        PIPE_TOOLS.forEach((t, i) => {
            if (!t) return;
            const [name, sub, gpu, tip] = t, yy = rowY(i) - nh / 2;
            const badge = gpu ? `<rect class="gpu" x="${f1(xTool + toolW - 38)}" y="${f1(yy + 7)}" width="28" height="13" rx="6.5"/>` +
                `<text class="gpu-t" x="${f1(xTool + toolW - 24)}" y="${f1(yy + 16.5)}" text-anchor="middle">GPU</text>` : "";
            out += card(xTool, yy, toolW, nh, `r${i}`, name, sub, "tool", tip, badge);
        });
        // a group: its name and count, then its block
        for (const tb of ["t", "s"]) seg[tb].forEach((g, j) => {
            const mid = (g.y0 + g.y1) / 2;
            out += `<g class="fam ${tb}" data-id="${tb}${j}" data-tip="${note(g.name, g.tip)}">` +
                `<rect class="hit" x="${f1(xEnd)}" y="${f1(g.y0 - gap / 2)}" width="${f1(xRib - xEnd)}" height="${f1(g.y1 - g.y0 + gap)}"/>` +
                `<rect class="bar seg" x="${f1(xBar)}" y="${f1(g.y0)}" width="${barW}" height="${f1(g.y1 - g.y0)}" rx="0"/>` +
                `<text class="fm" x="${f1(xLab)}" y="${f1(mid + 4.2)}">${g.name} <tspan class="cnt">${g.n}</tspan></text></g>`;
        });
        // the two cards at the end of the line: as tall as the bands that reach them
        out += card(xOut, ends.t.y, outW, ends.t.h, "ot", "TrailerScope", "z-score, UMAP, k-means", "out t",
                "TrailerScope: the map of trailer styles|UMAP: A 2018 method that flattens many features into a 2-D map while keeping near neighbors near. We use it to lay out the trailers.|k-means: The classic clustering method, where each point joins the nearest of k centers. We use it to split the trailers into styles.", "", 16) +
            card(xOut, ends.s.y, outW, ends.s.h, "os", "Shot-selection Model", "LightGBM", "out s",
                "LightGBM: Gradient-boosted decision trees.", "", 16);
        return svg(W, H, out, "The trailer's video, its audio, the film's subtitles and the film's shots go through TransNetV2, CLIP, librosa, " +
            "Whisper, rapidfuzz and VADER into two tables: 61 features per trailer (pacing 10, visuals 21, sound 9, dialogue 13, story 8), " +
            "median-filled and z-scored for TrailerScope, and 99 per film shot (35 readable, 64 from CLIP), for the " +
            "Shot-selection Model. The Shot-matching Model's matches give the story features and part of the dialogue ones");
    }

    // step 4's four small pictures: the label, the inputs, the folds and the score. Fixed drawings, no data
    const key = items => `<div class="tile-key">${items.map(([cls, t]) => `<span><i class="${cls}"></i>${t}</span>`).join("")}</div>`;
    function tiles() {
        // 500 film shots, 23 of them (4.6%) in the trailer
        const on = new Set([...Array(500).keys()].sort((a, b) => hash(a) - hash(b)).slice(0, 23));
        let c = "";
        for (let i = 0; i < 500; i++)
            c += `<rect class="${on.has(i) ? "u" : "cell"}" x="${(i % 50) * 6}" y="${Math.floor(i / 50) * 6}" width="5" height="5" rx="1"/>`;
        put("tile-label", svg(300, 60, c, "500 film shots, 23 of them in the trailer: 4.6%") +
            key([["k-u", "in the trailer: 23 of 500, 4.6%"]]));

        // 99 inputs: 35 readable (position 3, dialogue 4, shot size 6, content 20, editing 2) and 64 from CLIP
        const groups = SHOT_GROUPS.map((n, i) => [n, i < 5 ? "a" : "b"]), g = 3;
        const u = (300 - g * (groups.length - 1)) / 99;
        let x = 0, b = "";
        for (const [n, cls] of groups) {
            b += `<rect class="in-${cls}" x="${x.toFixed(1)}" y="0" width="${(n * u).toFixed(1)}" height="26" rx="2"/>`;
            x += n * u + g;
        }
        put("tile-inputs", svg(300, 26, b, "99 inputs per shot: 35 readable features and 64 CLIP components") +
            key([["k-a", "35 readable"], ["k-b", "64 CLIP (PCA)"]]));

        // 5 folds over 10 films of different sizes; in each fold two films are scored, the rest trained on
        const sizes = [9, 14, 7, 11, 16, 8, 12, 10, 6, 13], tot = sizes.reduce((s, v) => s + v, 0);
        const fx = 22, fg = 2, fu = (300 - fx - fg * (sizes.length - 1)) / tot;
        let f = "";
        for (let r = 0; r < 5; r++) {
            f += `<text x="0" y="${r * 18 + 11}">${r + 1}</text>`;
            let xx = fx;
            sizes.forEach((n, j) => {
                f += `<rect class="${Math.floor(j / 2) === r ? "fold-t" : "cell"}" x="${xx.toFixed(1)}" y="${r * 18}" width="${(n * fu).toFixed(1)}" height="13" rx="2"/>`;
                xx += n * fu + fg;
            });
        }
        put("tile-folds", svg(300, 85, f, "Five folds over the films: each film is scored once, by a model that never trained on it") +
            key([["k-t", "scored"], ["k-c", "trained on"]]));

        // one film's shots in film order: the trailer used 5, the model's top 5 picks catch 1 of them
        const used = new Set([3, 11, 18, 24, 27]), picks = new Set([1, 11, 14, 20, 26]);
        let t = "";
        for (let i = 0; i < 30; i++) {
            const xx = i * 10;
            if (used.has(i)) t += `<rect class="u" x="${xx + 3}" y="0" width="2" height="9"/>`;
            t += `<rect class="${picks.has(i) ? "pick" : "cell"}" x="${xx}" y="13" width="8" height="26" rx="1.5"/>`;
        }
        put("tile-topk", svg(300, 39, t, "One film: the trailer used 5 shots; of the model's top 5, 1 is one of them: 20%") +
            key([["k-u", "trailer used (k = 5)"], ["k-p", "model's top 5"]]) +
            `<div class="tile-out">1 hit of 5: 20% for this film</div>`);
    }

    // step 2: how sure the matches are. Every non-blank trailer shot's best cosine similarity to a shot of its
    // film, in bins of 0.025 from 0.165 (the cutoff, 0.515, sits on a bin edge). Counted once from
    // data/features/alignment/*.csv (89,530 shots; the 3,082 blank ones are never matched and left out). One shot
    // is stored as 0.5150 but scored just under the cutoff before rounding (its `matched` is False), so it is
    // counted on the no-match side: the two totals are the alignment's own, 6,180 and 83,350
    const SCORE_BINS = { lo: 0.165, step: 0.025, cut: 0.515, n: [6, 8, 40, 71, 164, 250, 432, 560, 757, 773, 834, 804, 782, 699, 759,
        853, 972, 1420, 2159, 3262, 4805, 6535, 8222, 9964, 10701, 10968, 9769, 7233, 4036, 1323, 292, 61, 14, 2] };
    function figScores(W) {
        // the two counts sit in a band over the bars, either side of the cutoff; the cutoff's value on the axis
        const { lo, step, cut, n } = SCORE_BINS, H = 162, x0 = 2, x1 = W - 2, top = 46, base = 126;
        const hi = lo + step * n.length, x = v => x0 + (x1 - x0) * (v - lo) / (hi - lo);
        const max = Math.max(...n), y = v => base - (base - top) * v / max;
        const below = n.reduce((s, v, i) => s + (lo + step * i < cut - 1e-9 ? v : 0), 0), above = n.reduce((s, v) => s + v, 0) - below;
        const f = v => v.toLocaleString("en-US");
        let out = "";
        n.forEach((v, i) => {
            const a = lo + step * i, on = a >= cut - 1e-9;
            out += `<rect class="${on ? "sc-on" : "sc-off"}" x="${(x(a) + 0.6).toFixed(1)}" y="${y(v).toFixed(1)}" width="${(x(a + step) - x(a) - 1.2).toFixed(1)}" ` +
                `height="${(base - y(v)).toFixed(1)}" data-tip="${a.toFixed(3)} to ${(a + step).toFixed(3)}: ${f(v)} shots"/>`;
        });
        const xc = x(cut);
        out += `<line class="base" x1="${x0}" x2="${x1}" y1="${base}" y2="${base}"/>` +
            `<line class="cut" x1="${xc}" x2="${xc}" y1="4" y2="${base + 4}"/>` +
            `<text x="${xc - 8}" y="14" text-anchor="end">no match</text>` +
            `<text class="lab" x="${xc - 8}" y="31" text-anchor="end">${f(below)}</text>` +
            `<text x="${xc + 8}" y="14">matched</text>` +
            `<text class="lab" x="${xc + 8}" y="31">${f(above)}</text>` +
            `<text class="lab" x="${xc}" y="${base + 18}" text-anchor="middle">${cut}</text>`;
        for (const t of [0.2, 0.8, 1])
            out += `<text x="${x(t)}" y="${base + 18}" text-anchor="middle">${t.toFixed(1)}</text>`;
        out += `<text x="${x1}" y="${H - 2}" text-anchor="end">best cosine similarity per trailer shot</text>`;
        return svg(W, H, out, `Best-match cosine similarity of ${f(below + above)} trailer shots: ${f(above)} clear the ${cut} cutoff, ${f(below)} don't`);
    }

    // step 4: the Findings page's model chart, cut down to two bars (out of fold, all films), with the published
    // models as one dashed line at about 18% (the middle of TGT, MMSC, SSMP and BEAT, as on the Findings page)
    function figModel(W = 700) {
        const narrow = W < 700, H = 250, x0 = narrow ? 96 : 124, x1 = narrow ? W - 26 : W - 40, top = 40, base = 196, bh = 36;
        const x = v => x0 + (x1 - x0) * v / 20, PUB = 18;
        const rows = [["random", 5.4, "bar-r", 62], ["our model", 15.0, "bar-m", 128]];
        let out = `<line class="pub-line" x1="${x(PUB)}" x2="${x(PUB)}" y1="${top - 4}" y2="${base}"/>` +
            `<text x="${narrow ? W - 2 : x(PUB)}" y="${top - 12}" text-anchor="${narrow ? "end" : "middle"}">published models: about 18%</text>`;
        for (const t of [0, 5, 10, 15, 20])
            out += `<line class="tick" x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${base}"/>` +
                `<text x="${x(t)}" y="${base + 20}" text-anchor="middle">${t}%</text>`;
        out += `<line class="base" x1="${x0}" x2="${x1}" y1="${base}" y2="${base}"/>`;
        for (const [name, v, cls, y] of rows)
            out += `<text class="name" x="${x0 - 12}" y="${y + bh / 2 + 5}" text-anchor="end">${name}</text>` +
                `<path class="${cls}" d="M${x0},${y} H${x(v) - 3} a3,3 0 0 1 3,3 V${y + bh - 3} a3,3 0 0 1 -3,3 H${x0} Z"/>` +
                `<text class="lab" x="${x(v) + 8}" y="${y + bh / 2 + 5}">${v.toFixed(1)}%</text>`;
        out += `<text x="${x1}" y="${H - 4}" text-anchor="end">share of picks that made the trailer</text>`;
        return svg(W, H, out, "Random picks 5.4%, our model 15.0%; published models about 18% on their own films");
    }

    // step 5's second row: every trailer on the TrailerScope pacing map, colored by its style
    function parseCsv(text) {
        const rows = [];
        let row = [], cell = "", q = false;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (q) {
                if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
                else cell += ch;
            } else if (ch === '"') q = true;
            else if (ch === ",") { row.push(cell); cell = ""; }
            else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
            else if (ch !== "\r") cell += ch;
        }
        if (cell || row.length) { row.push(cell); rows.push(row); }
        return rows;
    }
    const FAST = 1;             // TrailerScope's pacing map: style 0 is Slow-cut (--c1), style 1 is Fast-cut (--c2)
    const SW = 300, SH = 175;   // the map's frame: the same box as the two charts it sits beside (figLearned)
    // the films the step's text names, marked on the map with their short names (ids as in clusters.csv)
    const NAMED = [["tt0071562", "The Godfather Part II"], ["tt0099348", "Dances with Wolves"], ["tt0137523", "Fight Club"], ["tt0947798", "Black Swan"]];
    // the map with its title; called first with an empty frame, so the real one lands in the same room
    const stylesHtml = map => `<div class="fig-col"><p class="fig-note">Every trailer is a dot, grouped by how they are cut</p>` +
        `<a href="trailerScope.html" aria-label="Open TrailerScope">${map}</a></div>`;
    // second key right after the first one's real width (run again once the page font is in)
    function placeKeys() {
        const keys = document.querySelectorAll("#fig-4 text.mapkey");
        const w1 = keys.length === 2 ? keys[0].getComputedTextLength() : 0;
        if (!w1) return;
        const at = +keys[0].getAttribute("x") + w1 + 16 + 4;
        keys[1].previousElementSibling.setAttribute("cx", at);
        keys[1].setAttribute("x", at + 9);
    }
    function figStylesReal(T) {
        // the plot band runs from t down to base; the key sits under it
        const W = SW, H = SH, t = 2, base = 148;
        // the map, fitted to the shape of the cloud and centered in the plot band
        const pad = 6;
        const xs = T.map(d => d.x), ys = T.map(d => d.y);
        const xa = Math.min(...xs), xb = Math.max(...xs), ya = Math.min(...ys), yb = Math.max(...ys);
        const k = Math.min((W - 2 * pad) / (xb - xa), (base - t) / (yb - ya));
        const ox = (W - k * (xb - xa)) / 2, oy = t + (base - t - k * (yb - ya)) / 2;
        let dots = "";
        for (const d of T)
            dots += `<circle class="${d.c === FAST ? "fastc" : "slowc"}" cx="${(ox + k * (d.x - xa)).toFixed(1)}" cy="${(oy + k * (yb - d.y)).toFixed(1)}" r="1.7"/>`;
        // the named films: a larger, outlined dot in its style's color, and its name at the end of a short leader.
        // The films named are next-door neighbors on this map, so their dots nearly touch: each name is pushed out
        // to a corner (first the side of the group its dot is on, then the other three), a step further if that
        // corner is taken, and takes the first place that stays inside the frame and clear of the other names
        const px = d => ox + k * (d.x - xa), py = d => oy + k * (yb - d.y);
        const marks = NAMED.map(([id, name]) => ({ name, d: T.find(q => q.id === id) })).filter(m => m.d).map(m => ({ ...m, x: px(m.d), y: py(m.d) }));
        const cx = marks.reduce((u, m) => u + m.x, 0) / (marks.length || 1), cy = marks.reduce((u, m) => u + m.y, 0) / (marks.length || 1);
        const hits = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
        const placed = [];
        let names = "", leads = "", rings = "";
        for (const m of marks) {
            const w = m.name.length * 5.8, h = 11, sx = m.x <= cx ? -1 : 1, sy = m.y <= cy ? -1 : 1;
            const spots = [];
            for (const far of [1, 1.7, 2.4]) for (const [qx, qy] of [[sx, sy], [-sx, sy], [sx, -sy], [-sx, -sy]]) {
                const tx = m.x + qx * 13 * far, ty = m.y + qy * 11 * far + (qy > 0 ? 8 : 0);   // the text's near end, its baseline
                spots.push({ tx, ty, anchor: qx > 0 ? "start" : "end", box: [qx > 0 ? tx : tx - w, ty - h + 2, qx > 0 ? tx + w : tx, ty + 2], qx });
            }
            const fit = spots.find(p => p.box[0] >= 1 && p.box[2] <= W - 1 && p.box[1] >= t && p.box[3] <= base + 4 && !placed.some(b => hits(p.box, b))) || spots[0];
            placed.push([fit.box[0] - 2, fit.box[1] - 1, fit.box[2] + 2, fit.box[3] + 1]);
            leads += `<line x1="${m.x.toFixed(1)}" y1="${m.y.toFixed(1)}" x2="${(fit.tx - fit.qx * 2).toFixed(1)}" y2="${(fit.ty - 3.5).toFixed(1)}"/>`;
            rings += `<circle class="${m.d.c === FAST ? "fastc" : "slowc"}" cx="${m.x.toFixed(1)}" cy="${m.y.toFixed(1)}" r="3"/>`;
            names += `<text x="${fit.tx.toFixed(1)}" y="${fit.ty.toFixed(1)}" text-anchor="${fit.anchor}">${m.name}</text>`;
        }
        if (marks.length) dots += `<g class="named">${leads}${rings}${names}</g>`;
        const nFast = T.filter(d => d.c === FAST).length;
        let kx = pad + 5;
        for (const [c, label] of [["fastc", `Fast-cut, ${nFast}`], ["slowc", `Slow-cut, ${T.length - nFast}`]]) {
            dots += `<circle class="${c}" cx="${kx}" cy="${base + 17}" r="4"/><text class="mapkey" x="${kx + 9}" y="${base + 21}">${label}</text>`;
            kx += 9 + label.length * 6.2 + 16;   // rough text width; fixed below once the text can be measured
        }
        put("fig-4", stylesHtml(svg(W, H, dots, `Map of every trailer, colored by style: ${nFast} fast-cut, ${T.length - nFast} slow-cut` +
            (marks.length ? `; marked: ${marks.map(m => m.name).join(", ")}` : ""))));
        placeKeys();
        return true;
    }
    // the trailer table is big, so it is asked for when the stages come on screen or the last step is opened;
    // until it lands the map's frame is kept empty, and if it can't be had the row has two panels
    let stylesAsked = false;
    async function loadStyles() {
        if (stylesAsked) return;
        stylesAsked = true;
        let done = false;
        try {
            let res = await fetch("/data/features/clusters.csv").catch(() => null);
            if (!res || !res.ok) res = await fetch("data/features/clusters.csv");
            if (res.ok) {
                const rows = parseCsv(await res.text()), head = rows.shift();
                const col = name => head.indexOf(name);
                const ix = col("umap_base_pacing_x"), iy = col("umap_base_pacing_y"), ic = col("cluster_pacing"), ii = col("imdb_id");
                if (![ix, iy, ic].some(i => i < 0)) {
                    const T = rows.filter(r => r.length === head.length && r[ix] !== "" && r[iy] !== "" && r[ic] !== "")
                        .map(r => ({ x: +r[ix], y: +r[iy], c: +r[ic], id: ii < 0 ? "" : r[ii] }))
                        .filter(d => Number.isFinite(d.x) && Number.isFinite(d.y));
                    if (T.length >= 50) done = figStylesReal(T);
                }
            }
        } catch (e) { /* text only, below */ }
        if (!done) put("fig-4", "");   // the row keeps its two charts
    }

    /* ---------- the stages are the tabs ---------- */

    flowFigures();
    flowData();
    flowMotion();

    const root = $("how"), flow = $("flow");
    if (!root || !flow) return;
    const tabs = [...flow.querySelectorAll(".stage")];
    const steps = [...root.querySelectorAll(".step")];
    const n = steps.length;
    let cur = -1;
    let hideTip = () => { };   // set where the pipeline's notes are wired (pipeTips)
    const noFig = k => { if (steps[k]) steps[k].classList.add("no-fig"); };   // a step whose figure can't be had: text only
    const back = $("step-back"), next = $("step-next"), count = $("step-count"), nextName = $("step-next-name");

    flow.querySelector(".flow-row").setAttribute("role", "tablist");
    tabs.forEach((t, k) => {
        t.parentElement.setAttribute("role", "presentation");
        t.setAttribute("role", "tab");
        t.setAttribute("aria-controls", steps[k].id);
        steps[k].setAttribute("role", "tabpanel");
        steps[k].tabIndex = 0;
    });

    // only the open step takes room, so the card is as tall as that step; the change of height is eased
    let sizeTimer = 0;
    const settle = () => { clearTimeout(sizeTimer); root.classList.remove("is-sizing"); root.style.height = ""; };
    root.addEventListener("transitionend", ev => { if (ev.target === root && ev.propertyName === "height") settle(); });
    function easeHeight(from) {
        clearTimeout(sizeTimer);
        root.classList.remove("is-sizing");
        root.style.height = "";
        const to = root.getBoundingClientRect().height;
        if (reduced.matches || Math.abs(to - from) < 2) return to;
        root.style.height = `${from}px`;
        void root.offsetHeight;                 // start from the old height
        root.classList.add("is-sizing");
        root.style.height = `${to}px`;
        sizeTimer = setTimeout(settle, 500);    // in case the transition never reports back
        return to;
    }
    // a picked stage's detail is brought on screen when it opened below the fold: down just far enough to
    // show it and the buttons under it, never past its own top. By keyboard only when the stages stay in
    // view too, so the focused stage doesn't leave the screen.
    function reveal(height, byKey) {
        const vh = window.innerHeight, row = flow.querySelector(".flow-row").getBoundingClientRect();
        const nav = next ? next.closest(".step-nav") : null;
        const top = root.getBoundingClientRect().top, bottom = top + height + (nav ? nav.offsetHeight + 22 : 0) + 28;
        const dy = Math.min(bottom - vh, top - 12);
        if (dy < 4 || (byKey && dy > row.top - 12)) return;
        window.scrollBy({ top: dy, behavior: reduced.matches ? "auto" : "smooth" });
    }

    // how: "tab" (a stage card: the page stays put), "click" (Next or Back), "key" (focus moves with the open stage), or none
    function go(i, how) {
        i = Math.max(0, Math.min(n - 1, i));
        if (i !== cur) {
            const first = cur < 0, from = root.getBoundingClientRect().height;
            const dir = first ? 0 : (i > cur ? 1 : -1);
            steps[i].style.setProperty("--dir", dir);
            if (!first) steps[cur].style.setProperty("--dir", -dir);
            cur = i;
            steps.forEach((s, k) => s.classList.toggle("is-on", k === i));
            tabs.forEach((t, k) => {
                t.setAttribute("aria-selected", k === i ? "true" : "false");
                t.tabIndex = k === i ? 0 : -1;
            });
            // under the step: where it stands in the run, and the name of the stage that comes next
            if (count) count.textContent = `${i + 1} of ${n}`;
            if (back) back.disabled = i === 0;
            if (next) next.disabled = i === n - 1;
            if (nextName && i < n - 1) nextName.textContent = tabs[i + 1].querySelector(".stage-k").textContent;
            hideTip();
            if (i === 1) wantFrames();
            if (i === 4) loadStyles();
            if (!first) {
                const to = easeHeight(from);
                if (how && how !== "tab") reveal(to, how === "key");
                // the address follows the open step (not inside the home page, whose address it isn't)
                if (how && window.top === window) try { history.replaceState(null, "", `#${steps[i].id}`); } catch (e) { }
            }
        }
        else if (how === "click") reveal(root.getBoundingClientRect().height);   // picked again: its detail may be off screen
        if (how === "key") tabs[i].focus({ preventScroll: true });
    }

    tabs.forEach((t, k) => t.addEventListener("click", ev => { ev.preventDefault(); go(k, "tab"); }));
    // arrow keys, Home and End only while focus is on a stage (the tabs): inside a step they belong to what
    // is focused there (a link, the page's own scrolling)
    flow.addEventListener("keydown", ev => {
        if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || !tabs.includes(ev.target)) return;
        if (ev.key === "ArrowRight") go(cur + 1, "key");
        else if (ev.key === "ArrowLeft") go(cur - 1, "key");
        else if (ev.key === "Home") go(0, "key");
        else if (ev.key === "End") go(n - 1, "key");
        else if (ev.key === " ") go(tabs.indexOf(ev.target), "tab");
        else return;
        ev.preventDefault();
    });
    // one step on or back; a button that just ran out of road hands the focus to the other one
    const walk = (btn, other, by) => btn && btn.addEventListener("click", () => {
        go(cur + by, "click");
        if (btn.disabled && other) other.focus({ preventScroll: true });
    });
    walk(next, back, 1);
    walk(back, next, -1);
    // #step-N in the address opens that step: on load, on a link to it, and going back and forward
    const hashStep = () => { const m = /^#step-([0-4])$/.exec(location.hash); return m ? +m[1] : -1; };
    window.addEventListener("hashchange", () => { const k = hashStep(); if (k >= 0) go(k); });

    flow.classList.add("is-live");
    go(Math.max(0, hashStep()));
    void root.offsetHeight;             // the first step is simply there: nothing fades or slides on load
    flow.classList.add("is-eased");

    /* ---------- draw ---------- */

    // a drawing is made at the width it is shown at (within limits), so its labels come out at their real
    // size on every screen; it is made again when that width changes (window resized, phone turned)
    const figWidth = id => { const w = $(id) ? Math.round($(id).clientWidth) : 0; return w ? Math.max(380, Math.min(780, w)) : 700; };
    let filmList = null, w0 = 0, w3 = 0;
    // films per year runs the panel's full width, so every bar has room for its count
    const filmsWidth = () => { const w = $("fig-0") ? Math.round($("fig-0").clientWidth) : 0; return w ? Math.max(380, Math.min(1400, w)) : 700; };
    function drawFilms() {
        const W = filmsWidth(), H = Math.round(Math.max(250, Math.min(300, 0.26 * W)));
        w0 = W;
        put("fig-0", (filmList && yearBars(filmList, W, H, true)) || hold(W, H));
    }
    function drawModel() { w3 = figWidth("fig-3"); put("fig-3", figModel(w3)); }
    // the match scores at the width of the step's text column
    let wS = -1;
    const scoresWidth = () => { const el = $("fig-scores"); return el ? Math.max(280, Math.min(640, Math.round(el.clientWidth))) : 0; };
    function drawScores() { wS = scoresWidth(); if (wS) put("fig-scores", figScores(wS)); }
    // the pipeline at its real width, up to 1400 (so its labels stay the size of the text around them);
    // narrower than PIPE_MIN the two tables under it carry the step instead
    let wP = -1;
    const pipeWidth = () => { const el = $("fig-2"); return el ? Math.min(1400, Math.round(el.clientWidth)) : 0; };
    function drawPipe() {
        wP = pipeWidth();
        const wide = wP >= PIPE_MIN;
        hideTip();
        put("fig-2", wide ? figPipeline(wP) : "");
        if (steps[2]) steps[2].classList.toggle("is-drawn", wide);
    }
    // the pipeline's notes (and the score histogram's bins, and step 5's bar names), in the site's tooltip (#tip, base.css): under the
    // mark the pointer is on (over it when there is no room below), kept inside the window. A mouse shows it
    // on hover; a tap shows it and a tap anywhere else takes it away. It listens on the drawings' boxes, which
    // outlive each redraw
    (function pipeTips() {
        const tip = $("tip"), figs = ["fig-2", "fig-scores", "fig-4a"].map($).filter(Boolean);
        if (!tip || !figs.length) return;
        let on = null;
        const light = g => {   // the pipeline's links that start or end at this card or bar
            const id = g && g.dataset.id, own = g && g.ownerSVGElement;
            for (const fig of figs) for (const one of fig.querySelectorAll("svg")) {
                one.classList.toggle("has-pick", !!id && one === own);
                one.querySelectorAll(".flow, .pour").forEach(f => f.classList.toggle("is-on", !!id && one === own && (f.dataset.a === id || f.dataset.b === id)));
            }
        };
        hideTip = () => { on = null; tip.style.display = "none"; light(null); };
        const show = g => {
            if (g === on) return;
            on = g;
            light(g);
            // "name: a short phrase" stays on one line; a name with full sentences gets the name on a line of its own
            tip.innerHTML = g.dataset.tip.split("|").map((line, i) => {
                const k = line.indexOf(": "), name = line.slice(0, k), text = line.slice(k + 2);
                return `<span${i ? ` class="tip-more"` : ""}><b>${esc(name)}</b>${/^[A-Z]/.test(text) ? "<br>" : ": "}${esc(text)}</span>`;
            }).join("");
            tip.style.display = "block";
            const r = g.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
            const vw = document.documentElement.clientWidth, vh = window.innerHeight;
            // a box's note hangs under it, flush left; a histogram bar's sits over the bar, centered (under
            // it would cover the axis)
            const over = !!g.closest("#fig-scores"), below = r.bottom + 8, above = r.top - h - 8;
            tip.style.left = `${Math.max(8, Math.min(vw - w - 8, over ? r.left + r.width / 2 - w / 2 : r.left))}px`;
            tip.style.top = `${over ? (above < 8 ? below : above) : (below + h > vh ? Math.max(8, above) : below)}px`;
        };
        const noted = ev => ev.target.closest ? ev.target.closest("[data-tip]") : null;
        for (const fig of figs) {
            fig.addEventListener("pointerover", ev => { const g = noted(ev); if (g) show(g); else if (ev.pointerType === "mouse") hideTip(); });
            fig.addEventListener("pointerleave", ev => { if (ev.pointerType === "mouse") hideTip(); });
        }
        document.addEventListener("pointerdown", ev => {
            if (ev.pointerType === "mouse") return;
            const g = noted(ev);
            if (g && figs.some(fig => fig.contains(g))) show(g); else hideTip();
        });
        window.addEventListener("scroll", () => hideTip(), { passive: true });
    })();
    drawFilms();
    // a touch screen has no hover: a tap on a year's column shows its count, a tap on another moves it, a tap away
    // from every bar takes it away. On a phone a column is a few px wide, so a tap that lands beside one (within
    // a fingertip, 14 px) goes to the nearest. The drawing is remade on resize; this listens on its box, which stays
    if ($("fig-0")) $("fig-0").addEventListener("pointerdown", ev => {
        if (ev.pointerType === "mouse") return;
        const cols = [...$("fig-0").querySelectorAll(".yrcol")];
        let col = ev.target.closest && ev.target.closest(".yrcol");
        if (!col) {
            let near = 14;
            for (const c of cols) {
                const r = c.getBoundingClientRect(), d = Math.abs((r.left + r.right) / 2 - ev.clientX);
                if (d < near && ev.clientY >= r.top && ev.clientY <= r.bottom) { near = d; col = c; }
            }
        }
        cols.forEach(c => c.classList.toggle("is-on", c === col));
    });
    drawModel();
    drawPipe();
    drawScores();
    tiles();
    films.then(list => {
        if (!Array.isArray(list) || !yearBars(list, 700, 330, true)) return noFig(0);
        filmList = list;
        drawFilms();
    }).catch(() => noFig(0));

    cap1 = $("cap-1") ? $("cap-1").innerHTML : "";
    showPairs();
    // the last step's three figures keep their room while their data loads
    const col = `<div class="fig-col"><p class="fig-note">&nbsp;</p>${hold(300, 175)}</div>`;
    if ($("fig-4a") && !$("fig-4a").firstElementChild) put("fig-4a", col + col);
    put("fig-4", stylesHtml(hold(SW, SH)));

    let raf = 0;
    const redraw = () => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
            if (filmsWidth() !== w0) drawFilms();
            if (figWidth("fig-3") !== w3) drawModel();
            if (pipeWidth() !== wP) drawPipe();
            if (scoresWidth() !== wS) drawScores();
        });
    };
    if ("ResizeObserver" in window) new ResizeObserver(redraw).observe(flow);
    else window.addEventListener("resize", redraw);
    if (phoneMq.addEventListener) phoneMq.addEventListener("change", flowFigures);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(placeKeys);

    // the big files (the film's thumbnail sheet, the trailer table) start loading when the stages come on
    // screen or are reached for, so the steps that need them open ready; not on a data-saving or slow connection
    const warm = () => { wantFrames(); loadStyles(); };
    const net = navigator.connection;
    const thrifty = !!net && (net.saveData || /(^|-)2g$|^3g$/.test(net.effectiveType || ""));
    if (!thrifty && "IntersectionObserver" in window) {
        const io = new IntersectionObserver(entries => {
            if (!entries.some(e => e.isIntersecting)) return;
            io.disconnect();
            warm();
        }, { rootMargin: "200px" });
        io.observe(flow);
    }
    for (const type of ["pointerenter", "focusin", "touchstart"])
        flow.querySelector(".flow-row").addEventListener(type, warm, { once: true, passive: true });

    // inside the home page (an iframe), a link to another page goes to that page's section of the home page
    const HOME = { "findings.html": "sec-findings", "trailerScope.html": "sec-scope" };
    if (window.parent !== window) document.addEventListener("click", ev => {
        const a = ev.target.closest && ev.target.closest("a[href]");
        const id = a && HOME[a.getAttribute("href")];
        if (!id || ev.defaultPrevented || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
        try {
            const sec = window.parent.document.getElementById(id);
            if (!sec) return;
            ev.preventDefault();
            sec.scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth", block: "start" });
        } catch (e) { /* not the home page: the link goes where it says */ }
    });
})();
