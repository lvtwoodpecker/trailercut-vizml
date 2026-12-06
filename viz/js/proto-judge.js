// Drafts of a slimmer "Judged by a video model" panel (Trailer View, Sound & Dialogue tab). Hidden page, not in
// the nav. The panel as it is now comes first, copied from trailerView.js, then the drafts. Every chart uses the
// Sound tab's time scale (same left label column and right edge), so they line up with each other and with the
// lanes above them on the real page. One shared clock: click or drag any chart to move the playhead, or press play.
const SITE = window.SITE || null, DATA = (SITE && SITE.data) || "data/";
const tip = d3.select("#tip");
const PRESETS = [["tt0468569", "The Dark Knight"], ["tt5593416", "Peach Girl"], ["tt1282140", "Easy A"], ["tt5052448", "Get Out"]];
let D = null, T = 0, playing = false, charts = [];

const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmtT = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

function showTip(ev, html) {
    tip.html(html).style("display", "block");
    const n = tip.node(), x = Math.min(ev.clientX + 14, innerWidth - n.offsetWidth - 8);
    const y = ev.clientY + 14 + n.offsetHeight > innerHeight - 8 ? ev.clientY - 14 - n.offsetHeight : ev.clientY + 14;
    tip.style("left", Math.max(8, x) + "px").style("top", Math.max(8, y) + "px");
}
const hideTip = () => tip.style("display", "none");

// ---------- what the model's words mean (shared with the Trailer View) ----------
const MOOD_COLOR = { tense: "--c3", dark: "--c11", epic: "--c1", sad: "--c8", happy: "--c4", romantic: "--c6", playful: "--c9" };
const ROLE_SHADE = { setup: 0.12, montage: 0.22, conflict: 0.32, climax: 0.6 };
const ROLE_NAME = { button: "post-title" };
const ROLE_TIP = {
    logo: "a studio or distributor logo", setup: "introduces the characters, place or premise",
    conflict: "the problem or threat shows up", montage: "a quick string of shots from different scenes",
    climax: "the biggest, most intense moments", title: "the film's title on screen",
    credits: "cast names, dates, quotes or other text cards", button: "a short joke or shock after the title",
    other: "none of the above"
};
const CARDS = new Set(["logo", "title", "credits", "button"]);   // text on screen, not story
const LEVEL = ["the setup", "how the story develops", "a major turn", "the ending"];
// drafts B and C: 7 moods are too many hues to tell apart (the current 7 fail the palette check), so they fold
// into 3 families: the usual heavy stuff stays gray, epic is blue, the light moods are orange (that pair passes)
const FAM = { tense: "heavy", dark: "heavy", sad: "heavy", epic: "epic", happy: "light", romantic: "light", playful: "light" };
const FAM_WORDS = { heavy: "tense, dark, sad", epic: "epic", light: "happy, romantic, playful" };
// draft B's mood scale, light at the top, heavy at the bottom
const MOOD_ROWS = ["playful", "happy", "romantic", "epic", "neutral", "tense", "dark", "sad", "none"];
const MOOD_ROW_NAME = { none: "no music" };
// draft D: how often each feeling gets each score (0 to 3) over every 30 s piece of every trailer, so a piece can
// show the feeling it has more of than most trailers (fear and tension are near the top almost everywhere)
const FEEL_COUNTS = {
    fear: [1264, 106, 592, 3252], tension: [426, 113, 544, 4131], excitement: [730, 496, 1660, 2328],
    sadness: [3115, 1207, 561, 331], joy: [4162, 318, 349, 385], humor: [4971, 72, 87, 84],
    romance: [4366, 215, 361, 272], awe: [1420, 756, 2524, 514]
};
const tail = (name, v) => { const c = FEEL_COUNTS[name]; return c ? d3.sum(c.slice(v)) / d3.sum(c) : 1; };

// ---------- one chart frame: the Sound tab's time scale, a heading, an axis, the playhead ----------
function frame(svgNode, heading) {
    const host = svgNode.parentNode;
    const w = Math.max(280, Math.floor(host.getBoundingClientRect().width) || 800);
    const padL = w < 560 ? 84 : 92, padR = 12;
    const sx = d3.scaleLinear([0, D.duration], [padL, w - padR]);
    const svg = d3.select(svgNode).attr("aria-label", heading);
    svg.selectAll("*").remove();
    svg.append("text").attr("class", "snd-group").attr("x", 0).attr("y", 11).text(heading);
    const end = (t0, win) => Math.min(D.duration, t0 + win);
    const mid = r => (r[0] + r[1]) / 2;
    const f = {
        svg, w, padL, padR, sx, end, mid, top: 18,
        label: (yy, txt) => svg.append("text").attr("class", "lbl").attr("x", padL - 8).attr("y", yy + 4).attr("text-anchor", "end").text(txt),
        note: (r, txt) => svg.append("text").attr("class", "lbl-2").attr("x", padL + 4).attr("y", mid(r) + 4).text(txt),
        fits: (txt, px) => txt.length * 6.2 + 8 <= px,
        hits: (data, r, x0, x1, html) => svg.append("g").selectAll("rect").data(data).join("rect").attr("class", "hit")
            .attr("x", d => sx(x0(d))).attr("width", d => Math.max(1, sx(x1(d)) - sx(x0(d)))).attr("y", r[0]).attr("height", r[1] - r[0])
            .attr("fill", "transparent")
            .on("pointermove pointerdown", (ev, d) => showTip(ev, html(d))).on("pointerleave", hideTip),
        // adjacent pieces with the same value read as one run
        runs: (pieces, val, win) => {
            const out = [];
            pieces.forEach(p => {
                const v = val(p), last = out[out.length - 1], t0 = p[0], t1 = end(p[0], win);
                if (last && last.v === v && Math.abs(last.t1 - t0) < 0.5) last.t1 = t1; else out.push({ v, t0, t1 });
            });
            return out;
        },
        // the axis under the lanes, then the shared playhead and the scrub
        finish: (yBottom, yTop = 18) => {
            const axisY = yBottom + 2, H = axisY + 24;
            svg.attr("width", w).attr("height", H).attr("viewBox", `0 0 ${w} ${H}`);
            svg.append("g").attr("class", "axis").attr("transform", `translate(0,${axisY})`)
                .call(d3.axisBottom(sx).ticks(Math.max(2, Math.round((w - padL) / 110))).tickFormat(fmtT).tickSizeOuter(0));
            const ph = svg.append("line").attr("class", "pj-playhead").attr("y1", yTop - 2).attr("y2", axisY)
                .attr("x1", sx(T)).attr("x2", sx(T));
            const scrubTo = ev => { const [mx] = d3.pointer(ev, svg.node()); setT(Math.max(0, Math.min(D.duration, sx.invert(mx)))); };
            svg.on("click", ev => { if (!ev.defaultPrevented) scrubTo(ev); })
                .call(d3.drag().on("start drag", ev => scrubTo(ev.sourceEvent || ev)));
            charts.push({ sx, ph });
        }
    };
    return f;
}

// one tooltip for a 10 s piece, used by every draft
const span = (t0, t1) => `${fmtT(t0)} to ${fmtT(t1)}`;
const ok = p => p.length > 1;
const moodWord = (v, none) => v ? (v === none ? (none === "none" ? "no music" : "neutral") : v) : "?";
const clashLine = c => c === 2 ? "<br><b>The music fights the picture</b>" : c === 1 ? "<br>The music is a bit off from the picture" : "";
function pieceTip(p, f, win) {
    if (!ok(p)) return `${span(p[0], f.end(p[0], win))}<br>No readable answer for this piece`;
    return `${span(p[0], f.end(p[0], win))}<br>Job: <b>${ROLE_NAME[p[1]] || p[1] || "?"}</b>${ROLE_TIP[p[1]] ? `, ${ROLE_TIP[p[1]]}` : ""}` +
        `<br>Music: <b>${moodWord(p[2], "none")}</b>, picture: <b>${moodWord(p[3], "neutral")}</b>` + clashLine(p[4]) +
        (p[6] ? `<br>Thinks it's <i>${esc(p[6])}</i>` : "");
}

// the job band shared by drafts A and D: story jobs in ink, darker as they build; text cards only outlined
function jobBand(f, r, P, win) {
    const runs = f.runs(P, p => ok(p) ? p[1] : null, win).filter(d => d.v);
    const g = f.svg.append("g");
    g.selectAll("rect").data(runs).join("rect").attr("class", d => CARDS.has(d.v) ? "pj-card-run" : "pj-job")
        .attr("x", d => f.sx(d.t0) + (CARDS.has(d.v) ? 0.5 : 0)).attr("width", d => Math.max(0, f.sx(d.t1) - f.sx(d.t0) - (CARDS.has(d.v) ? 2 : 1)))
        .attr("y", d => r[0] + (CARDS.has(d.v) ? 0.5 : 0)).attr("height", d => r[1] - r[0] - (CARDS.has(d.v) ? 1 : 0)).attr("rx", 2)
        .style("fill-opacity", d => CARDS.has(d.v) ? null : ROLE_SHADE[d.v] ?? 0.08);
    const name = d => ROLE_NAME[d.v] || d.v;
    g.selectAll("text").data(runs.filter(d => f.fits(name(d), f.sx(d.t1) - f.sx(d.t0)))).join("text")
        .attr("class", d => `snd-cell${(ROLE_SHADE[d.v] ?? 0) > 0.4 ? " on-dark" : ""}`)
        .attr("x", d => (f.sx(d.t0) + f.sx(d.t1)) / 2).attr("y", f.mid(r) + 4).attr("text-anchor", "middle").text(name);
}

// ---------- the drafts ----------
const PROTOS = [
    {
        key: "now", tag: "Now", name: "The panel today",
        heading: "Judged by a video model",
        shows: "Everything the model said: job, music mood, picture mood, clash, 8 feelings, spoilers, plus two legend lines and fine print.",
        drops: "Nothing, and that's the problem. Fear, tension and excitement sit near the top in most trailers, so 3 of the 8 feeling rows are nearly always dark and most of the rest are empty.",
        draw: drawNow
    },
    {
        key: "a", tag: "A", name: "Job strip",
        heading: "What each part is doing",
        shows: "One labeled band: setup, conflict, title and so on (text cards like the title or a logo are just outlined). A red triangle where the model says the music fights the picture.",
        drops: "Both moods and all the feelings (moods are in the hover). Catch: about 8 in 10 pieces are setup, so for many trailers the band is mostly one word.",
        draw: drawA
    },
    {
        key: "b", tag: "B", name: "Mood lines",
        heading: "Mood of the music and the picture",
        shows: "Music and picture as two step lines on a mood scale, light moods up, heavy down. Lines apart means they disagree; a red column means the model says the music fights the picture.",
        drops: "The job and the feelings. Catch: two lines and a dash to learn, a bit more reading than a strip. Position carries the mood, so no 7 color legend.",
        draw: drawB
    },
    {
        key: "c", tag: "C", name: "One lane",
        heading: "Music and picture mood, and each part's job",
        shows: "Each 10 s piece is one block, music on top and picture under it, in 3 mood colors. Job words sit above, only where it isn't setup. Red box: the music fights the picture.",
        drops: "The feelings, and the exact mood word (tense, dark and sad are one gray; the word is still in the block when it fits, and in the hover).",
        draw: drawC
    },
    {
        key: "d", tag: "D", name: "Job and stand-out feeling",
        heading: "What each part does, and the feeling that stands out",
        shows: "The job band, then per 30 s the one feeling this piece has more of than most trailers do. So it says romance or awe instead of fear and tension every time.",
        drops: "Moods and the music against picture call. Catch: the word is ranked against all trailers, not the raw score, which takes a sentence to explain.",
        draw: drawD
    }
];

// ---- Now: the current panel, copied from trailerView.js drawSound (judged part only) ----
function drawNow(svgNode, key) {
    const J = D.judge || {}, craft = J.craft, feel = J.feel, spoil = J.spoil;
    const f = frame(svgNode, craft || feel || spoil ? "Judged by a video model" : "Judged by a video model: no answers for this trailer");
    const { svg, sx, end, mid } = f, rh = 13;
    let y = f.top; const L = {};
    const lane = (k, h, gap = 6) => { L[k] = [y, y + h]; y += h + gap; };
    if (craft) { lane("role", 18, 3); lane("mmood", 16, 2); lane("pmood", 16); }
    if (feel) lane("feel", feel.names.length * rh);
    if (spoil) lane("spoil", 16);

    const band = (r, data, fill, opacity, text, textCls) => {
        const g = svg.append("g");
        g.selectAll("rect").data(data).join("rect").attr("x", d => sx(d.t0)).attr("width", d => Math.max(0, sx(d.t1) - sx(d.t0) - 1))
            .attr("y", r[0]).attr("height", r[1] - r[0]).attr("rx", 2).style("fill", fill).style("fill-opacity", opacity);
        g.selectAll("text").data(data.filter(d => text(d) && f.fits(text(d), sx(d.t1) - sx(d.t0)))).join("text")
            .attr("class", d => `snd-cell ${textCls(d)}`).attr("x", d => (sx(d.t0) + sx(d.t1)) / 2).attr("y", mid(r) + 4)
            .attr("text-anchor", "middle").text(text);
    };
    if (craft) {
        const W = craft.win, P = craft.pieces;
        f.label(mid(L.role), "job");
        band(L.role, f.runs(P, p => ok(p) ? p[1] : null, W), d => d.v ? "var(--ink)" : "none", d => ROLE_SHADE[d.v] ?? 0.05,
            d => d.v ? ROLE_NAME[d.v] || d.v : "", d => (ROLE_SHADE[d.v] ?? 0) > 0.4 ? "on-dark" : "");
        const moodFill = d => MOOD_COLOR[d.v] ? `var(${MOOD_COLOR[d.v]})` : "none";
        f.label(mid(L.mmood), "music mood");
        band(L.mmood, f.runs(P, p => ok(p) ? p[2] : null, W), moodFill, 0.45, d => d.v === "none" ? "no music" : d.v || "", d => MOOD_COLOR[d.v] ? "" : "faint");
        f.label(mid(L.pmood), "picture mood");
        band(L.pmood, f.runs(P, p => ok(p) ? p[3] : null, W), moodFill, 0.45, d => d.v || "", d => MOOD_COLOR[d.v] ? "" : "faint");
        svg.append("g").selectAll("rect").data(P.filter(p => ok(p) && p[4] > 0)).join("rect").attr("class", p => `clash${p[4] === 1 ? " some" : ""}`)
            .attr("x", p => sx(p[0]) + 0.5).attr("width", p => Math.max(1, sx(end(p[0], W)) - sx(p[0]) - 2))
            .attr("y", L.mmood[0] - 1).attr("height", L.pmood[1] - L.mmood[0] + 2).attr("rx", 2);
        f.hits(P, [L.role[0], L.pmood[1]], p => p[0], p => end(p[0], W), p => pieceTip(p, f, W));
    }
    if (feel) {
        const W = feel.win, P = feel.pieces, names = feel.names;
        names.forEach((n, k) => f.label(L.feel[0] + k * rh + rh / 2 - 1, n));
        svg.append("rect").attr("x", f.padL).attr("width", f.w - f.padL - f.padR).attr("y", L.feel[0]).attr("height", L.feel[1] - L.feel[0])
            .attr("class", "feel-bg");
        const cells = P.filter(ok).flatMap(p => p[1].map((v, k) => ({ t0: p[0], k, v }))).filter(d => d.v > 0);
        svg.append("g").selectAll("rect").data(cells).join("rect").attr("x", d => sx(d.t0)).attr("width", d => Math.max(0, sx(end(d.t0, W)) - sx(d.t0) - 1))
            .attr("y", d => L.feel[0] + d.k * rh).attr("height", rh - 1).attr("fill", "var(--ink-2)").attr("opacity", d => [0, 0.22, 0.5, 0.85][d.v]);
        f.hits(P, L.feel, p => p[0], p => end(p[0], W), p => span(p[0], end(p[0], W)) + (ok(p)
            ? "<br>" + (names.map((n, k) => [n, p[1][k]]).filter(d => d[1] > 0).sort((a, b) => b[1] - a[1])
                .map(([n, v]) => `${n} <b>${v}</b>`).join(", ") || "no strong feeling") + `<br><span class="tip-src">0 to 3</span>`
            : "<br>No readable answer for this piece"));
    }
    if (spoil) {
        const W = spoil.win, P = spoil.pieces, pts = spoil.points;
        f.label(mid(L.spoil), "gives away");
        const top = p => ok(p) && p[1].length ? d3.max(p[1], k => pts[k - 1][1]) : null;
        const shown = P.filter(p => top(p) != null);
        svg.append("g").selectAll("rect").data(shown).join("rect").attr("x", p => sx(p[0])).attr("width", p => Math.max(0, sx(end(p[0], W)) - sx(p[0]) - 1))
            .attr("y", L.spoil[0]).attr("height", L.spoil[1] - L.spoil[0]).attr("rx", 2).attr("fill", "var(--neg)").attr("opacity", p => [0.18, 0.4, 0.65, 0.95][top(p)]);
        if (!shown.length) f.note(L.spoil, "no plot points shown");
        f.hits(P, L.spoil, p => p[0], p => end(p[0], W), p => span(p[0], end(p[0], W)) + (!ok(p) ? "<br>No readable answer for this piece" : p[1].length
            ? p[1].map(k => `<br>${k}. ${esc(pts[k - 1][0])} <span class="tip-src">(${LEVEL[pts[k - 1][1]]})</span>`).join("")
            : "<br>Shows none of the film's plot points"));
    }
    f.finish(y);

    // the key and fine print under the chart, as on the page
    let sum = "";
    if (craft) {
        const P = craft.pieces.filter(ok), n = P.length;
        const genres = d3.rollups(P.flatMap(p => p[5] || []), v => v.length, g => g).sort((a, b) => b[1] - a[1]).slice(0, 3).map(d => d[0]);
        const named = P.filter(p => p[6]);
        if (genres.length) sum += ` It guessed ${genres.join(", ")}${(D.genres || []).length ? ` (IMDb: ${D.genres.join(", ")})` : ""}.`;
        if (named.length) {
            const title = d3.greatest(d3.rollups(named, v => v.length, p => p[6]), d => d[1])[0];
            sum += ` It named the film "${esc(title)}" in ${named.length} of ${plural(n, "piece")}.`;
        } else if (n) sum += ` It didn't name the film.`;
    }
    key.innerHTML = `<p class="legend"><b>Judged by a video model</b>` +
        Object.keys(MOOD_COLOR).map(m => `<span><i class="k-mood-${m}"></i>${m}</span>`).join("") +
        `<span><i class="k-clash"></i>music against the picture</span><span><i class="k-feel"></i>feeling, solid = stronger</span>` +
        (spoil ? `<span><i class="k-spoil"></i>gives away, solid = closer to the ending</span>` : "") + `</p>` +
        `<p class="snd-note">The video model (Qwen2.5-Omni) watched and heard each 10 s piece for its job and moods, and each 30 s piece for feelings${spoil ? " and spoilers" : ""}.${sum}</p>`;
}

// ---- A: one job band, red marks where the music fights the picture ----
function drawA(svgNode, key) {
    const craft = (D.judge || {}).craft;
    const f = frame(svgNode, PROTOS[1].heading);
    if (!craft) { f.note([f.top, f.top + 22], "no answers for this trailer"); f.finish(f.top + 26); key.innerHTML = ""; return; }
    const W = craft.win, P = craft.pieces;
    const marks = [f.top, f.top + 9], band = [f.top + 11, f.top + 33];
    f.label(f.mid(band), "job");
    jobBand(f, band, P, W);
    // a small triangle pointing down at the piece: filled = fights the picture, hollow = a bit off
    const tri = p => { const x = (f.sx(p[0]) + f.sx(f.end(p[0], W))) / 2; return `M${x - 4.5},${marks[0]}L${x + 4.5},${marks[0]}L${x},${marks[1]}Z`; };
    f.svg.append("g").selectAll("path").data(P.filter(p => ok(p) && p[4] > 0)).join("path")
        .attr("class", p => `pj-clash-mark${p[4] === 1 ? " some" : ""}`).attr("d", tri);
    f.hits(P, [marks[0], band[1]], p => p[0], p => f.end(p[0], W), p => pieceTip(p, f, W));
    f.finish(band[1] + 4);
    const n = P.filter(p => ok(p) && p[4] > 0).length;
    key.innerHTML = `<p class="legend pj-key"><span><svg width="10" height="9" aria-hidden="true"><path class="pj-clash-mark" d="M0.5,0.5H9.5L5,8.5Z"/></svg>music fights the picture</span>` +
        `<span><svg width="10" height="9" aria-hidden="true"><path class="pj-clash-mark some" d="M0.5,0.5H9.5L5,8.5Z"/></svg>a bit off</span>` +
        `<span class="pj-count">${n ? `${plural(n, "piece")} of ${P.filter(ok).length}` : "no clash in this trailer"}</span></p>`;
}

// ---- B: music and picture as two step lines on a mood scale ----
function drawB(svgNode, key) {
    const craft = (D.judge || {}).craft;
    const f = frame(svgNode, PROTOS[2].heading);
    if (!craft) { f.note([f.top, f.top + 22], "no answers for this trailer"); f.finish(f.top + 26); key.innerHTML = ""; return; }
    const W = craft.win, P = craft.pieces;
    const used = new Set(P.filter(ok).flatMap(p => [p[2], p[3]]).filter(Boolean));
    const rows = MOOD_ROWS.filter(m => used.has(m)), rh = 15;
    const y = d3.scalePoint(rows, [f.top + rh / 2, f.top + rh * (rows.length - 0.5)]);
    const area = [f.top, f.top + rh * rows.length];
    rows.forEach(m => {
        f.label(y(m) - 1, MOOD_ROW_NAME[m] || m);
        f.svg.append("line").attr("class", "gridline").attr("x1", f.padL).attr("x2", f.w - f.padR).attr("y1", y(m)).attr("y2", y(m));
    });
    // where the model says the music fights the picture: a red column behind both lines
    f.svg.append("g").selectAll("rect").data(P.filter(p => ok(p) && p[4] > 0)).join("rect")
        .attr("class", p => `pj-clash-col${p[4] === 1 ? " some" : ""}`)
        .attr("x", p => f.sx(p[0]) + 0.5).attr("width", p => Math.max(1, f.sx(f.end(p[0], W)) - f.sx(p[0]) - 1))
        .attr("y", area[0] - 2).attr("height", area[1] - area[0] + 4).attr("rx", 2);
    // each line holds its mood across the piece; an unreadable piece breaks it. Music sits 2 px above the row,
    // the picture 2 px below, so both show when they agree
    const pts = (k, dy) => {
        const out = P.map(p => ({ t: p[0], v: ok(p) ? p[k] : null }));
        const last = P[P.length - 1];
        if (last) out.push({ t: f.end(last[0], W), v: ok(last) ? last[k] : null });
        return out.map(d => ({ ...d, dy }));
    };
    const line = d3.line().defined(d => d.v && rows.includes(d.v)).x(d => f.sx(d.t)).y(d => y(d.v) + d.dy).curve(d3.curveStepAfter);
    f.svg.append("path").attr("class", "pj-line music").attr("d", line(pts(2, -2)));
    f.svg.append("path").attr("class", "pj-line picture").attr("d", line(pts(3, 2)));
    f.hits(P, [area[0] - 2, area[1] + 2], p => p[0], p => f.end(p[0], W), p => pieceTip(p, f, W));
    f.finish(area[1] + 4);
    key.innerHTML = `<p class="legend pj-key"><span><svg width="18" height="8" aria-hidden="true"><line class="pj-line music" x1="0" x2="18" y1="4" y2="4"/></svg>music</span>` +
        `<span><svg width="18" height="8" aria-hidden="true"><line class="pj-line picture" x1="0" x2="18" y1="4" y2="4"/></svg>picture</span>` +
        `<span><i class="pj-k-clash"></i>music fights the picture</span></p>`;
}

// ---- C: one lane, music over picture, 3 mood colors, job words above ----
function drawC(svgNode, key) {
    const craft = (D.judge || {}).craft;
    const f = frame(svgNode, PROTOS[3].heading);
    if (!craft) { f.note([f.top, f.top + 22], "no answers for this trailer"); f.finish(f.top + 26); key.innerHTML = ""; return; }
    const W = craft.win, P = craft.pieces;
    const jobs = [f.top, f.top + 14], mus = [f.top + 17, f.top + 32], pic = [f.top + 33, f.top + 48];
    // job words above the lane, only where a piece is doing something other than setting up; skipped when they'd collide
    let right = -Infinity;
    const notes = f.runs(P, p => ok(p) ? p[1] : null, W).filter(d => d.v && d.v !== "setup").filter(d => {
        const x = f.sx(d.t0), txt = ROLE_NAME[d.v] || d.v;
        if (x < right + 6 || x + txt.length * 6 > f.w) return false;
        right = x + txt.length * 6; return true;
    });
    const g = f.svg.append("g");
    g.selectAll("line").data(notes).join("line").attr("class", "pj-job-tick")
        .attr("x1", d => f.sx(d.t0) + 0.5).attr("x2", d => f.sx(d.t0) + 0.5).attr("y1", jobs[0] + 2).attr("y2", mus[0]);
    g.selectAll("text").data(notes).join("text").attr("class", "pj-job-word").attr("x", d => f.sx(d.t0) + 4).attr("y", jobs[1] - 3)
        .text(d => ROLE_NAME[d.v] || d.v);
    const half = (r, k, none) => {
        const runs = f.runs(P, p => ok(p) ? p[k] : null, W);
        const h = f.svg.append("g");
        h.selectAll("rect").data(runs).join("rect").attr("class", d => `pj-fam ${FAM[d.v] || "none"}`)
            .attr("x", d => f.sx(d.t0)).attr("width", d => Math.max(0, f.sx(d.t1) - f.sx(d.t0) - 1)).attr("y", r[0]).attr("height", r[1] - r[0]);
        const word = d => d.v === "none" ? "no music" : d.v || "";
        h.selectAll("text").data(runs.filter(d => word(d) && f.fits(word(d), f.sx(d.t1) - f.sx(d.t0)))).join("text")
            .attr("class", d => `snd-cell${FAM[d.v] ? "" : " faint"}`).attr("x", d => (f.sx(d.t0) + f.sx(d.t1)) / 2).attr("y", f.mid(r) + 3.5)
            .attr("text-anchor", "middle").text(word);
    };
    f.label(f.mid(mus), "music");
    f.label(f.mid(pic), "picture");
    half(mus, 2); half(pic, 3);
    f.svg.append("g").selectAll("rect").data(P.filter(p => ok(p) && p[4] > 0)).join("rect").attr("class", p => `clash${p[4] === 1 ? " some" : ""}`)
        .attr("x", p => f.sx(p[0]) + 0.5).attr("width", p => Math.max(1, f.sx(f.end(p[0], W)) - f.sx(p[0]) - 2))
        .attr("y", mus[0] - 1).attr("height", pic[1] - mus[0] + 2).attr("rx", 2);
    f.hits(P, [jobs[0], pic[1]], p => p[0], p => f.end(p[0], W), p => pieceTip(p, f, W));
    f.finish(pic[1] + 4);
    const used = new Set(P.filter(ok).flatMap(p => [FAM[p[2]], FAM[p[3]]]).filter(Boolean));
    key.innerHTML = `<p class="legend pj-key">` + ["heavy", "epic", "light"].filter(k => used.has(k))
        .map(k => `<span><i class="pj-k-fam ${k}"></i>${FAM_WORDS[k]}</span>`).join("") +
        `<span><i class="k-clash"></i>music fights the picture</span></p>`;
}

// ---- D: the job band, then per 30 s the feeling that stands out against all trailers ----
function drawD(svgNode, key) {
    const { craft, feel } = D.judge || {};
    const f = frame(svgNode, PROTOS[4].heading);
    if (!craft && !feel) { f.note([f.top, f.top + 22], "no answers for this trailer"); f.finish(f.top + 26); key.innerHTML = ""; return; }
    const band = [f.top, f.top + 20], row = [f.top + 24, f.top + 42];
    f.label(f.mid(band), "job");
    f.label(f.mid(row), "stands out");
    if (craft) {
        jobBand(f, band, craft.pieces, craft.win);
        f.hits(craft.pieces, band, p => p[0], p => f.end(p[0], craft.win), p => pieceTip(p, f, craft.win));
    } else f.note(band, "no job answers");
    if (feel) {
        const W = feel.win, names = feel.names;
        // the feeling scored 2 or 3 that the fewest trailer pieces reach, if under a quarter of them do
        const pick = p => {
            if (!ok(p)) return null;
            const c = names.map((n, k) => ({ n, v: p[1][k], q: tail(n, p[1][k]) })).filter(d => d.v >= 2).sort((a, b) => a.q - b.q)[0];
            return c && c.q <= 0.25 ? c : null;
        };
        const cells = feel.pieces.map(p => ({ p, t0: p[0], t1: f.end(p[0], W), s: pick(p) }));
        const g = f.svg.append("g");
        g.selectAll("rect").data(cells).join("rect").attr("class", d => `pj-feel${d.s ? "" : " usual"}`)
            .attr("x", d => f.sx(d.t0)).attr("width", d => Math.max(0, f.sx(d.t1) - f.sx(d.t0) - 2)).attr("y", row[0]).attr("height", row[1] - row[0]).attr("rx", 2);
        const word = d => d.s ? d.s.n : ok(d.p) ? "the usual" : "";
        g.selectAll("text").data(cells.filter(d => word(d) && f.fits(word(d), f.sx(d.t1) - f.sx(d.t0)))).join("text")
            .attr("class", d => `pj-feel-word${d.s ? "" : " usual"}`).attr("x", d => (f.sx(d.t0) + f.sx(d.t1)) / 2).attr("y", f.mid(row) + 4)
            .attr("text-anchor", "middle").text(word);
        f.hits(cells, row, d => d.t0, d => d.t1, d => span(d.t0, d.t1) + (!ok(d.p) ? "<br>No readable answer for this piece"
            : (d.s ? `<br>Stands out: <b>${d.s.n}</b> ${d.s.v} of 3, only ${Math.round(100 * d.s.q)}% of trailer pieces get that much`
                : "<br>Nothing stands out: the usual mix for a trailer") +
            "<br>" + (names.map((n, k) => [n, d.p[1][k]]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1])
                .map(([n, v]) => `${n} <b>${v}</b>`).join(", ") || "no strong feeling") + `<br><span class="tip-src">0 to 3</span>`));
    } else f.note(row, "no feeling answers");
    f.finish(row[1] + 4);
    key.innerHTML = `<p class="legend pj-key"><span class="pj-count">stands out = rated higher than in most trailers</span></p>`;
}

// ---------- page: picker, cards, shared clock ----------
function setT(t) {
    T = t;
    charts.forEach(c => c.ph.attr("x1", c.sx(T)).attr("x2", c.sx(T)));
    document.getElementById("pj-time").textContent = fmtT(T);
}

let last = null;
function tick(now) {
    if (!playing) return;
    if (last != null) setT(Math.min(D.duration, T + (now - last) / 1000));
    last = now;
    if (T >= D.duration) return play(false);
    requestAnimationFrame(tick);
}
function play(on) {
    playing = on && !!D;
    const b = document.getElementById("pj-play");
    b.textContent = playing ? "❚❚ pause" : "▶ play";
    b.setAttribute("aria-label", playing ? "Pause" : "Play");
    if (playing) { if (T >= D.duration) setT(0); last = null; requestAnimationFrame(tick); }
}

function buildCards() {
    const box = d3.select("#protos");
    box.selectAll("section").data(PROTOS).join(enter => {
        const s = enter.append("section").attr("class", d => `card pj-card${d.key === "now" ? " is-now" : ""}`).attr("id", d => `pj-${d.key}`);
        const c = s.append("div").attr("class", "pj-chart");
        c.append("h2").html(d => `<span class="pj-tag">${d.tag}</span>${esc(d.name)}`);
        c.append("div").attr("class", "pj-svg-wrap").append("svg").attr("role", "img");
        c.append("div").attr("class", "pj-key-box");
        const a = s.append("div").attr("class", "pj-about");
        a.append("p").html(d => `<b>Shows</b> ${esc(d.shows)}`);
        a.append("p").html(d => `<b>Drops</b> ${esc(d.drops)}`);
        return s;
    });
}

function drawAll() {
    if (!D) return;
    charts = [];
    PROTOS.forEach(p => {
        const s = document.getElementById(`pj-${p.key}`);
        p.draw(s.querySelector("svg"), s.querySelector(".pj-key-box"));
    });
    setT(Math.min(T, D.duration));
}

async function load(id) {
    play(false);
    D = await d3.json(`${DATA}${id}.json`);
    T = 0;
    const url = new URL(location.href);
    url.searchParams.set("id", id);
    history.replaceState(null, "", url);
    document.getElementById("pj-film").innerHTML = `<b>${esc(D.title)}</b> ${fmtT(D.duration)} long` +
        `${(D.genres || []).length ? `<span class="meta-sep">◆</span>${esc(D.genres.join(", "))}` : ""}` +
        `${D.judge ? "" : `<span class="meta-sep">◆</span>no video model answers`}`;
    d3.selectAll(".pj-preset").classed("is-on", d => d[0] === id);
    drawAll();
}

async function init() {
    buildCards();
    d3.select("#presets").selectAll("button").data(PRESETS).join("button").attr("type", "button").attr("class", "pj-preset")
        .text(d => d[1]).on("click", (ev, d) => load(d[0]));
    const index = (await d3.json(`${DATA}index.json`)).sort((a, b) => d3.ascending(a.title, b.title));
    const byTitle = new Map(index.map(d => [d.title, d.id]));
    d3.select("#pj-films").selectAll("option").data(index).join("option").attr("value", d => d.title);
    const input = document.getElementById("pj-search");
    input.addEventListener("change", () => { const id = byTitle.get(input.value); if (id) { load(id); input.value = ""; input.blur(); } });
    document.getElementById("pj-play").addEventListener("click", () => play(!playing));
    let rz;
    addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(drawAll, 120); });
    await load(new URLSearchParams(location.search).get("id") || PRESETS[0][0]);
}

init();
