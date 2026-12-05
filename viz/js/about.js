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
    // 100 blocks, `share` of them filled
    function hundred(cols, s, gap, share, cls) {
        let out = "";
        for (let i = 0; i < 100; i++) {
            const x = (i % cols) * (s + gap), y = Math.floor(i / cols) * (s + gap);
            out += `<rect class="${i < share ? cls : "cell"}" x="${x}" y="${y}" width="${s}" height="${s}" rx="1.5"/>`;
        }
        return out;
    }
    // films per year as bars; `big` adds the axis, the title and the decade labels
    function yearBars(list, W, H, big) {
        const count = new Map();
        for (const f of list) if (Number.isFinite(f.year)) count.set(f.year, (count.get(f.year) || 0) + 1);
        const years = [...count.keys()];
        if (years.length < 2) return "";
        const y0 = Math.min(...years), y1 = Math.max(...years), top = Math.max(...count.values());
        const x0 = big ? 40 : 0, x1 = W - (big ? 4 : 0), t = big ? 34 : 2, base = H - (big ? 44 : 14), step = top > 40 ? 20 : 10;
        const pitch = (x1 - x0) / (y1 - y0 + 1), x = yr => x0 + (yr - y0) * pitch;
        const y = v => base - (base - t) * v / (big ? Math.ceil(top / step) * step : top);
        let out = "";
        if (big) {
            out += `<text class="name" x="${x0}" y="16">Films per year</text>` +
                `<text x="${x1}" y="16" text-anchor="end">${list.length.toLocaleString("en-US")} films, ${y0} to ${y1}</text>`;
            for (let v = 0; v <= top; v += step)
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
            if (v) out += `<rect class="yr" x="${(x(yr) + pad).toFixed(1)}" y="${y(v).toFixed(1)}" width="${(pitch - 2 * pad).toFixed(1)}" height="${(base - y(v)).toFixed(1)}"/>`;
        }
        return svg(W, H, out, `Films per year, ${y0} to ${y1}: most are from after 1990`);
    }

    /* ---------- the summary: five stages, each with a small picture of its number ---------- */

    const FW = 200, FH = 76;
    const phoneMq = window.matchMedia("(max-width: 640px)");   // two stages a row: mini text is set larger (about.css)
    function flowFigures() {
        const phone = phoneMq.matches;
        put("fv-1", svg(FW, FH, `<g transform="translate(0,2)">${hundred(20, 8.2, 1.8, 91, "m")}</g>`, "91 of 100 trailer shots found in the film"));
        // about 1 in 20: two rows of 10, one filled
        let c = "";
        for (let i = 0; i < 20; i++)
            c += `<rect class="${i ? "cell" : "u"}" x="${(i % 10) * 20.2}" y="${2 + Math.floor(i / 10) * 20.2}" width="17.2" height="17.2" rx="2.5"/>`;
        put("fv-2", svg(FW, FH, c, "20 film shots, one of them in the trailer"));
        // two plain bars on one scale
        const LX = phone ? 66 : 46, x = v => LX + (FW - LX - (phone ? 34 : 30)) * v / 15;
        const row = (name, v, cls, y) => `<text x="0" y="${y + 13}">${name}</text>` +
            `<rect class="${cls}" x="${LX}" y="${y}" width="${x(v) - LX}" height="18" rx="2"/>` +
            `<text class="v" x="${x(v) + 5}" y="${y + 13}">${v}%</text>`;
        put("fv-3", svg(FW, FH, row("model", 15, "bar-m", 4) + row("random", 5, "bar-r", 30), "Model 15%, random picks 5%"));
    }
    async function flowData() {
        // without its drawing a stage keeps its text; the note that only labels the drawing goes
        const noMini = () => { const t = $("tab-0"); if (t) t.classList.add("no-viz"); };
        films.then(list => { const fig = Array.isArray(list) ? yearBars(list, FW, FH, false) : ""; if (fig) put("fv-0", fig); else noMini(); }).catch(noMini);
        let D;
        try { D = await rq1; } catch (e) { return put("fig-4a", ""); }   // the stage keeps its text
        const rows = D && D.story;
        if (!Array.isArray(rows) || rows.length < 3 || !rows.every(r => r.lift > 0)) return put("fig-4a", "");
        // one real finding: how often shots are picked, by where they sit in the film
        const lo = Math.min(0.5, ...rows.map(r => r.lift)), hi = Math.max(2, ...rows.map(r => r.lift));
        const x = v => 2 + (FW - 4) * v, y = v => 56 - 52 * (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo));
        put("fv-4", svg(FW, FH,
            `<line class="ref" x1="0" x2="${FW}" y1="${y(1)}" y2="${y(1)}"/>` +
            `<text x="0" y="${y(1) + 12}">average</text>` +
            `<path class="spark" d="${pathOf(rows.map(r => [r.level, r.lift]), x, y)}"/>` +
            `<text x="0" y="72">start of film</text><text x="${FW}" y="72" text-anchor="end">end</text>`,
            "How often shots are picked, by position in the film"));
        const first = rows[0];
        for (const id of ["fnum-4", "learn-x"]) { const el = $(id); if (el) el.textContent = xm(first.lift); }
        put("fn-4", rows.every(r => r.lift <= first.lift) ? "opening shots get picked most" : "by where a shot sits in the film");
        figLearned(D, rows, lo, hi);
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
            pick("scale", "long", "long shots"),
            pick("length", "longest 20%", "longest shots"),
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

    /* ---------- The Dark Knight: the intro strip, and real frames for steps 2 and 3 ---------- */

    const FILM_ID = "tt0468569";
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
        const name = String(D.title || "The Dark Knight").replace(/\s*\(\d{4}\)\s*$/, "").replace(/[&<>"]/g, "");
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
    const WANT = [17, 43, 69];   // trailer shots picked by eye: bright, clearly the same shot
    const SHOT = 1027;           // one film shot that made the trailer, to show what a shot is broken down to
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
    // one frame of a thumbnail sheet (same layout as the Trailer View's frame()); its box is there at full size
    // from the start, in a calm waiting state, and the picture fades in when the sheet has loaded
    function sprite(sheet, i, kind) {
        const c = i % sheet.cols, r = Math.floor(i / sheet.cols);
        const pos = `${sheet.cols > 1 ? 100 * c / (sheet.cols - 1) : 0}% ${sheet.rows > 1 ? 100 * r / (sheet.rows - 1) : 0}%`;
        return `<div class="box is-waiting" data-sheet="${kind}" style="aspect-ratio:${sheet.w}/${sheet.h}"><div class="sprite" style="` +
            `background-size:${sheet.cols * 100}% ${sheet.rows * 100}%;background-position:${pos}"></div></div>`;
    }
    // the two thumbnail sheets ("t" trailer, "f" film), each loaded once and only when frames are wanted:
    // the film's sheet is big, so it waits until the stages are on screen or a step that shows frames is opened
    let wantFrames;
    const framesWanted = new Promise(ok => { wantFrames = ok; });
    const sheets = {};
    function sheet(kind) {
        if (!sheets[kind]) sheets[kind] = quiet((async () => {
            if (!SITE || !SITE.frames) throw new Error("no frames here");
            const D = await dkData, S = D && D.sheets && D.sheets[kind];
            if (!S || !S.file) throw new Error("no sheet");
            await framesWanted;
            const im = await loadImage(SITE.frames + S.file);
            if (im.decode) await im.decode().catch(() => { });   // decoded before it is shown, where the browser can
            return SITE.frames + S.file;
        })());
        return sheets[kind];
    }
    // puts a loaded sheet into every box of a figure that waits for it
    const develop = (el, kind) => sheet(kind).then(url => {
        el.querySelectorAll(`.box[data-sheet="${kind}"]`).forEach(b => {
            b.firstElementChild.style.backgroundImage = `url('${url}')`;
            b.classList.remove("is-waiting");
        });
    });
    const filmAt = (D, j) => {
        const starts = D.film.start, run = D.film.runtime;
        if (!starts || starts[j] == null) return "";
        return clock(starts[starts.length - 1] <= 1 && run ? starts[j] * run : starts[j]);
    };
    const title = D => String(D.title || "The Dark Knight").replace(/[&<>"]/g, "");

    // step 2: three matched pairs. The layout is drawn as soon as the film's data is in, with waiting boxes; the
    // frames fade into them. Where there are no frames, or they fail, the drawn version stands in.
    let cap1 = "";   // the caption written in the page: it goes with the drawn version
    async function showPairs() {
        const drawn = () => { put("fig-1", figMatchDrawn()); put("cap-1", cap1); };
        if (!SITE || !SITE.frames) return drawn();
        let D;
        try { D = await dkData; } catch (e) { return drawn(); }
        const S = D && D.sheets;
        if (!S || !S.t || !S.f || !Array.isArray(D.shots) || !D.film) return drawn();
        const ok = i => {
            const s = D.shots[i];
            return s && s[2] === 1 && s[3] >= 0 && i < S.t.cols * S.t.rows && s[3] < S.f.cols * S.f.rows;
        };
        const picks = WANT.filter(ok);   // if the data changed under these, the drawn version stays
        if (!picks.length) return drawn();
        let html = `<span class="col-h">Trailer shot</span><span></span><span class="col-h">Film shot</span>`;
        for (const i of picks) {
            const s = D.shots[i];
            html += `<div class="shot">${sprite(S.t, i, "t")}<span class="t">${clock(s[0])}</span></div>` +
                `<div class="wire" aria-hidden="true"></div>` +
                `<div class="shot">${sprite(S.f, s[3], "f")}<span class="t">${filmAt(D, s[3])}</span></div>`;
        }
        put("fig-1", `<div class="pairs is-waiting" role="img" aria-label="Three trailer shots, each next to the film shot it was matched to">${html}</div>`);
        put("cap-1", `${title(D)}: three trailer shots and the film shots they were matched to. ` +
            `<a href="trailerView.html?id=${FILM_ID}">See them all</a>`);
        const el = $("fig-1").firstElementChild;
        Promise.all([develop(el, "t"), develop(el, "f")]).then(() => el.classList.remove("is-waiting"), drawn);
    }

    // step 3: one real shot and what it is broken down to (values from the film's page data)
    const SCALES = [["scale_ecu", "extreme close-up"], ["scale_cu", "close-up"], ["scale_ms", "medium shot"], ["scale_fs", "full shot"], ["scale_ls", "long shot"]];
    async function showShot() {
        const none = () => noFig(2);   // the step stays text only
        let D;
        try { D = await dkData; } catch (e) { return none(); }
        const f = D && D.film, S = (D && D.sheets) || {}, det = f && f.detail && f.detail[SHOT], names = f && f.detail_features;
        if (!det || !Array.isArray(names)) return none();
        const val = n => { const k = names.indexOf(n); return k < 0 || !det[k] ? null : det[k][0]; };
        const rows = [];
        const pos = val("story_pos"), len = val("shot_len"), words = val("dlg_words"), talk = val("dlg_has");
        if (pos != null) rows.push(["where it sits in the film", `${Math.round(100 * pos)}% in`]);
        if (len != null) rows.push(["how long it lasts", `${(+len).toFixed(1)} seconds`]);
        const scale = SCALES.map(s => [s[1], val(s[0])]).filter(s => s[1] != null).sort((a, b) => b[1] - a[1])[0];
        if (scale) rows.push(["how close the camera is", scale[0]]);
        if (talk != null) rows.push(["whether someone is talking", talk ? (words ? `yes, ${Math.round(words)} words` : "yes") : "no"]);
        const tag = names.filter(n => n.startsWith("c_")).map(n => [n.slice(2).replace(/_/g, " "), val(n)]).filter(t => t[1] != null).sort((a, b) => b[1] - a[1])[0];
        if (tag) rows.push(["what's in it", `${tag[0]} (its top tag)`]);
        if (rows.length < 3) return none();
        const used = f.in_trailer && f.in_trailer[SHOT];
        rows.push(["did the trailer use it?", used ? "yes" : "no"]);
        // the list is real either way; the frame joins it where there are frames
        const framed = !!(SITE && SITE.frames && S.f && SHOT < S.f.cols * S.f.rows);
        put("fig-2", `<div class="oneshot${framed ? "" : " no-frame"}">${framed ? sprite(S.f, SHOT, "f") : ""}<dl>` +
            rows.map((r, i) => `<div${i === rows.length - 1 ? ' class="answer"' : ""}><dt>${r[0]}</dt><dd>${r[1]}</dd></div>`).join("") + `</dl></div>`);
        put("cap-2", `One shot from ${title(D)}, ${filmAt(D, SHOT)} into the film.`);
        const el = $("fig-2").firstElementChild;
        if (framed) develop(el, "f").catch(() => { el.firstElementChild.remove(); el.classList.add("no-frame"); });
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

    // step 4: the Findings page's model chart, cut down to two bars, with the published range as context
    function figModel(W = 700) {
        const narrow = W < 700, H = 250, x0 = narrow ? 96 : 124, x1 = narrow ? W - 26 : W - 40, top = 40, base = 196, bh = 36;
        const x = v => x0 + (x1 - x0) * v / 25;
        const rows = [["random", 5.1, "bar-r", 62], ["our model", 14.5, "bar-m", 128]];
        let out = `<rect class="pub-band" x="${x(16)}" y="${top - 4}" width="${x(24) - x(16)}" height="${base - top + 4}"/>` +
            (narrow ? `<text x="${W - 2}" y="${top - 12}" text-anchor="end">` : `<text x="${x(20)}" y="${top - 12}" text-anchor="middle">`) +
            `published models, their own films</text>`;
        for (const t of [0, 5, 10, 15, 20, 25])
            out += `<line class="tick" x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${base}"/>` +
                `<text x="${x(t)}" y="${base + 20}" text-anchor="middle">${t}%</text>`;
        out += `<line class="base" x1="${x0}" x2="${x1}" y1="${base}" y2="${base}"/>`;
        for (const [name, v, cls, y] of rows)
            out += `<text class="name" x="${x0 - 12}" y="${y + bh / 2 + 5}" text-anchor="end">${name}</text>` +
                `<path class="${cls}" d="M${x0},${y} H${x(v) - 3} a3,3 0 0 1 3,3 V${y + bh - 3} a3,3 0 0 1 -3,3 H${x0} Z"/>` +
                `<text class="lab" x="${x(v) + 8}" y="${y + bh / 2 + 5}">${Math.round(v)}%</text>`;
        out += `<text x="${x1}" y="${H - 4}" text-anchor="end">share of picks that made the trailer</text>`;
        return svg(W, H, out, "Random picks 5%, our model 15%; published models score higher on their own films");
    }

    // step 5, drawn version: the two numbers in the text (stands in if the real table can't be loaded)
    function figStylesDrawn() {
        const W = 700, H = 290, x0 = 56, x1 = 684, top = 34, base = 240;
        const y = v => base - (base - top) * v / 100;
        const a = [170, 5, "1960s"], b = [570, 78, "2010s"];
        let out = "";
        for (const t of [0, 25, 50, 75, 100])
            out += `<line class="${t ? "tick" : "base"}" x1="${x0}" x2="${x1}" y1="${y(t)}" y2="${y(t)}"/>` +
                `<text x="${x0 - 10}" y="${y(t) + 4.5}" text-anchor="end">${t}%</text>`;
        out += `<line class="slope fast" x1="${a[0]}" y1="${y(a[1])}" x2="${b[0]}" y2="${y(b[1])}"/>`;
        for (const [px, v, name] of [a, b])
            out += `<circle class="dot fast" cx="${px}" cy="${y(v)}" r="7"/>` +
                `<text class="big" x="${px}" y="${y(v) - 18}" text-anchor="middle">${v}%</text>` +
                `<text class="name" x="${px}" y="${base + 28}" text-anchor="middle">${name}</text>`;
        return svg(W, H, out, "Fast-cut trailers: 5% of 1960s trailers, 78% of 2010s trailers");
    }

    // step 5 with real data: every trailer on the TrailerScope pacing map, and the fast-cut share by decade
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
    const FAST = 1, MIN_N = 20;   // TrailerScope's pacing map: style 0 is Slow-cut (--c1), style 1 is Fast-cut (--c2)
    const SW = 340, SH = 300;     // both style figures share one frame
    // the two style figures side by side; called first with empty frames, so the real ones land in the same room
    const stylesHtml = (map, line) => `<div class="stylefig">` +
        `<div><p class="fig-note">Every trailer is a dot, grouped by how they are cut</p>` +
        `<a href="trailerScope.html" aria-label="Open TrailerScope">${map}</a></div>` +
        `<div><p class="fig-note">Fast-cut trailers, share of each decade</p>${line}</div></div>`;
    // second key right after the first one's real width (run again once the page font is in)
    function placeKeys() {
        const keys = document.querySelectorAll("#fig-4 text.mapkey");
        const w1 = keys.length === 2 ? keys[0].getComputedTextLength() : 0;
        if (!w1) return;
        const at = +keys[0].getAttribute("x") + w1 + 18 + 5;
        keys[1].previousElementSibling.setAttribute("cx", at);
        keys[1].setAttribute("x", at + 10);
    }
    function figStylesReal(T) {
        // both figures share one frame (W x H, plot band from t down to base), so the map sits level with the decade line
        const W = SW, H = SH, x0 = 40, x1 = 318, t = 44, base = 262;
        // the map, fitted to the shape of the cloud and centered in the plot band
        const pad = 6;
        const xs = T.map(d => d.x), ys = T.map(d => d.y);
        const xa = Math.min(...xs), xb = Math.max(...xs), ya = Math.min(...ys), yb = Math.max(...ys);
        const k = Math.min((W - 2 * pad) / (xb - xa), (base - t) / (yb - ya));
        const ox = (W - k * (xb - xa)) / 2, oy = t + (base - t - k * (yb - ya)) / 2;
        let dots = "";
        for (const d of T)
            dots += `<circle class="${d.c === FAST ? "fastc" : "slowc"}" cx="${(ox + k * (d.x - xa)).toFixed(1)}" cy="${(oy + k * (yb - d.y)).toFixed(1)}" r="2.3"/>`;
        const nFast = T.filter(d => d.c === FAST).length;
        // its key sits on the same line as the decade labels of the chart beside it
        let kx = pad + 5;
        for (const [c, label] of [["fastc", `Fast-cut, ${nFast}`], ["slowc", `Slow-cut, ${T.length - nFast}`]]) {
            dots += `<circle class="${c}" cx="${kx}" cy="${base + 17.5}" r="5"/><text class="mapkey" x="${kx + 10}" y="${base + 22}">${label}</text>`;
            kx += 10 + label.length * 7.2 + 18;   // rough text width; fixed below once the text can be measured
        }
        // fast-cut share by decade, from the first decade with enough trailers to trust
        const by = new Map();
        for (const d of T) { const g = by.get(d.dec) || [0, 0]; g[0]++; if (d.c === FAST) g[1]++; by.set(d.dec, g); }
        const pts = [...by].filter(g => g[1][0] >= MIN_N).sort((p, q) => p[0] - q[0]).map(g => [g[0], g[1][1] / g[1][0]]);
        if (pts.length < 2) return false;
        const x = v => x0 + 16 + (x1 - x0 - 32) * (v - pts[0][0]) / (pts[pts.length - 1][0] - pts[0][0]), y = v => base - (base - t) * v;
        let line = "";
        for (const v of [0, 0.25, 0.5, 0.75, 1])
            line += `<line class="${v ? "tick" : "base"}" x1="${x0}" x2="${x1}" y1="${y(v)}" y2="${y(v)}"/>` +
                `<text x="${x0 - 8}" y="${y(v) + 4.5}" text-anchor="end">${Math.round(100 * v)}%</text>`;
        line += `<path class="slope fast" d="${pathOf(pts, x, y)}"/>`;
        pts.forEach((p, i) => {
            const end = i === 0 || i === pts.length - 1;
            line += `<circle class="dot fast" cx="${x(p[0])}" cy="${y(p[1])}" r="${end ? 6 : 4}"/>`;
            if (end) line += `<text class="big" x="${x(p[0])}" y="${y(p[1]) - 14}" text-anchor="middle">${Math.round(100 * p[1])}%</text>`;
            if (end || (i % 2 === 0 && i >= 2 && i <= pts.length - 3)) line += `<text x="${x(p[0])}" y="${base + 22}" text-anchor="middle">${p[0]}s</text>`;
        });
        const a = pts[0], b = pts[pts.length - 1];
        put("fig-4", stylesHtml(
            svg(W, H, dots, `Map of every trailer, colored by style: ${nFast} fast-cut, ${T.length - nFast} slow-cut`),
            svg(W, H, line, `Fast-cut trailers went from ${Math.round(100 * a[1])}% in the ${a[0]}s to ${Math.round(100 * b[1])}% in the ${b[0]}s`)));
        placeKeys();
        return true;
    }
    // the trailer table is big, so it is asked for when the stages come on screen or the last step is opened;
    // until it lands the step shows the figures' empty frames, and the two-point version if it can't be had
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
                const ix = col("umap_base_pacing_x"), iy = col("umap_base_pacing_y"), ic = col("cluster_pacing"), id = col("decade");
                if (![ix, iy, ic, id].some(i => i < 0)) {
                    const T = rows.filter(r => r.length === head.length && r[ix] !== "" && r[iy] !== "" && r[ic] !== "")
                        .map(r => ({ x: +r[ix], y: +r[iy], c: +r[ic], dec: +r[id] }))
                        .filter(d => Number.isFinite(d.x) && Number.isFinite(d.y) && Number.isFinite(d.dec));
                    if (T.length >= 50) done = figStylesReal(T);
                }
            }
        } catch (e) { /* the two-point version below */ }
        if (!done) put("fig-4", figStylesDrawn());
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

    // how: "click", "key" (focus stays in the control: on the stage, or on the step when it came from there), or none
    function go(i, how, fromStep) {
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
            if (i === 1 || i === 2) wantFrames();
            if (i === 4) loadStyles();
            if (!first) {
                const to = easeHeight(from);
                if (how) reveal(to, how === "key");
                // the address follows the open step (not inside the home page, whose address it isn't)
                if (how && window.top === window) try { history.replaceState(null, "", `#${steps[i].id}`); } catch (e) { }
            }
        }
        else if (how === "click") reveal(root.getBoundingClientRect().height);   // picked again: its detail may be off screen
        if (how === "key") (fromStep ? steps[i] : tabs[i]).focus({ preventScroll: true });
    }

    tabs.forEach((t, k) => t.addEventListener("click", ev => { ev.preventDefault(); go(k, "click"); }));
    // arrow keys only while focus is inside the control (a stage or its panel)
    flow.addEventListener("keydown", ev => {
        if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
        const onTab = tabs.includes(ev.target), inStep = !onTab && !!ev.target.closest(".step");
        if (!onTab && !inStep) return;
        if (ev.key === "ArrowRight") go(cur + 1, "key", inStep);
        else if (ev.key === "ArrowLeft") go(cur - 1, "key", inStep);
        else if (onTab && ev.key === "Home") go(0, "key");
        else if (onTab && ev.key === "End") go(n - 1, "key");
        else if (onTab && ev.key === " ") go(tabs.indexOf(ev.target), "click");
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
    function drawFilms() {
        const W = figWidth("fig-0"), H = Math.round(Math.max(250, Math.min(330, 0.46 * W)));
        w0 = W;
        put("fig-0", (filmList && yearBars(filmList, W, H, true)) || hold(W, H));
    }
    function drawModel() { w3 = figWidth("fig-3"); put("fig-3", figModel(w3)); }
    drawFilms();
    drawModel();
    films.then(list => {
        if (!Array.isArray(list) || !yearBars(list, 700, 330, true)) return noFig(0);
        filmList = list;
        drawFilms();
    }).catch(() => noFig(0));

    cap1 = $("cap-1") ? $("cap-1").innerHTML : "";
    showPairs();
    showShot();
    // the last step's four figures keep their room while their data loads
    const col = `<div class="fig-col"><p class="fig-note">&nbsp;</p>${hold(300, 175)}</div>`;
    if ($("fig-4a") && !$("fig-4a").firstElementChild) put("fig-4a", col + col);
    put("fig-4", stylesHtml(hold(SW, SH), hold(SW, SH)));

    let raf = 0;
    const redraw = () => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
            if (figWidth("fig-0") !== w0) drawFilms();
            if (figWidth("fig-3") !== w3) drawModel();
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
