const tip = d3.select("#tip");
const fmtL = d3.format(".2f");
const showTip = (ev, html) => {
    tip.html(html).style("display", "block")
        .style("left", Math.min(ev.clientX + 14, innerWidth - 240) + "px").style("top", (ev.clientY + 14) + "px");
};
const hideTip = () => tip.style("display", "none");
// the width a chart can use: its container's content box (a card's padding, or none for .card-top)
const width = id => { const p = document.getElementById(id).parentNode, cs = getComputedStyle(p); return p.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); };
// one lift scale for every dot plot, so effects compare across panels
// (0.6 to 1.7 holds every effect and its interval: 0.71x to 1.57x)
const LIFT = [0.6, 1.7];
const TICKS = [0.75, 1, 1.5];
// grey when the interval crosses 1x: no clear difference
const color = (l, lo = l, hi = l) => lo > 1 ? "var(--pos)" : hi < 1 ? "var(--neg)" : "var(--muted)";
// effects read as percent vs the average shot (1.47 -> "+47%"), or in words ("47% more often")
const pctD = l => Math.round((l - 1) * 100);
const times = l => { const d = pctD(l); return d === 0 ? "average" : d > 0 ? `+${d}%` : `\u2212${-d}%`; };
const often = l => { const d = pctD(l); return d === 0 ? "about average" : `${Math.abs(d)}% ${d > 0 ? "more" : "less"} often`; };
const tick = t => t === 1 ? "average" : times(t);
const timesN = l => `${d3.format(".1f")(l)} times`;   // model chart: hits vs random picks
// where % already means a position or a share ("93% in", "longest 20%"), effects read as a plain-x
// multiple instead, so two different percents don't sit side by side
const xm = l => `${d3.format(".2~r")(l)}x`;
const asOften = l => `${xm(l)} as often`;
const xtick = t => t === 1 ? "average" : xm(t);
const xci = r => r.lo != null ? `${xm(r.lo)} to ${xm(r.hi)}` : "";
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// axis titles, one style on every chart: the x title under the tick labels, the y title above the plot (level, so
// it stays readable in small multiples). anchor: "start", "middle" or "end" at x
const axisTitle = (svg, x, y, text, anchor = "middle") =>
    svg.append("text").attr("class", "axis-title").attr("x", x).attr("y", y).attr("text-anchor", anchor).text(text);
// a y title along the axis (rotated), centered on the plot's height
const yAxisTitle = (svg, x, y0, y1, text) =>
    svg.append("text").attr("class", "axis-title").attr("transform", `translate(${x},${(y0 + y1) / 2}) rotate(-90)`).attr("text-anchor", "middle").text(text);

// every chart gets a table twin under it (collapsed): the same numbers without hovering. A card with two
// tables names them ("Table: shape of a trailer"); each name replaces only its own table on a redraw.
function table(id, cols, rows, name = "") {
    const card = d3.select(document.getElementById(id).closest(".card"));
    card.selectAll("details.tbl").filter(function () { return (this.dataset.name || "") === name; }).remove();
    const d = card.append("details").attr("class", "tbl").attr("data-name", name || null);
    d.append("summary").text(name ? `Table: ${name}` : "Table");
    const t = d.append("div").attr("class", "tbl-wrap").append("table");
    t.append("thead").append("tr").selectAll("th").data(cols).join("th").text(c => c[0]);
    t.append("tbody").selectAll("tr").data(rows).join("tr").selectAll("td").data(r => cols.map(c => [c[1](r), c[2]])).join("td")
        .each(function ([v, html]) { if (html) this.innerHTML = v; else this.textContent = v; });
}
const ci = r => r.lo != null ? `${times(r.lo)} to ${times(r.hi)}` : "";
const nfmt = r => r.n != null ? d3.format(",")(r.n) : "";
const fmtT = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
// examples: shots of this kind that made a trailer, linked to that moment in the Trailer View
const exLinks = ex => (ex || []).map(e => `<a href="trailerView.html?id=${encodeURIComponent(e.id)}&t=${e.t}">${esc(e.film)} at ${fmtT(e.t)}</a>`).join(", ");
const exCol = ["examples", r => exLinks(r.ex) || "", true];
function showEx(id, label, ex) {
    const card = document.getElementById(id).closest(".card");
    let p = card.querySelector("p.ex");
    if (!p) { p = document.createElement("p"); p.className = "ex"; document.getElementById(id).after(p); }
    p.innerHTML = ex && ex.length ? `<b>${esc(label)}</b> in trailers: ${exLinks(ex)}` : "";
}

// widest of these labels as drawn in a chart (class lbl), so narrow cards can size the label column to fit
function labelsW(texts, cls = "lbl") {
    const probe = d3.select("body").append("svg").attr("width", 0).attr("height", 0).style("position", "absolute");
    const wMax = d3.max(texts, t => probe.append("text").attr("class", cls).text(t).node().getComputedTextLength()) || 0;
    probe.remove();
    return Math.ceil(wMax);
}

// a horizontal bar from x0 (the baseline, square) to x1 (the data end, rounded 4px); x1 left of x0 draws leftward
function bar(x0, x1, y, h) {
    const w = x1 - x0, r = Math.min(4, Math.abs(w) / 2, h / 2), sr = w < 0 ? -r : r;
    if (Math.abs(w) < 1) return `M${x0},${y}h1v${h}h-1Z`;
    return `M${x0},${y}H${x1 - sr}Q${x1},${y} ${x1},${y + r}V${y + h - r}Q${x1},${y + h} ${x1 - sr},${y + h}H${x0}Z`;
}

// o (optional) is for a chart with its own number (star power: with vs without): its own value format, tick
// labels, axis titles, dot color, hover and table columns; examples on click only with o.ex
function dotPlot(id, rows, labelW = 150, o = {}) {
    // one meaning for % per chart: if the labels already use % ("longest 20%"), effects read as 1.3x
    const X = rows.some(r => /%/.test(r.level)), val = o.val || (X ? xm : times), ival = X ? xci : ci;
    // components: no value column on the right and only the effect in the hover (the dot says it; extras distracted)
    const plain = id === "content";
    const w = width(id), rh = 26, m = { t: 22, b: 42 }, H = rows.length * rh + m.t + m.b, right = plain ? 12 : 42;
    if (w - labelW - right < 200) labelW = Math.min(labelW, labelsW(rows.map(r => r.level)) + 14);   // narrow card: label column only as wide as its labels
    const svg = d3.select("#" + id).attr("width", w).attr("height", H);
    svg.selectAll("*").remove();
    const x = d3.scaleLog(LIFT, [labelW, w - right]).clamp(true);
    const ticks = w - labelW - right < 90 ? [1] : TICKS;   // very narrow plot: only the average line
    ticks.forEach(t => svg.append("line").attr("class", t === 1 ? "ref" : "gridline").attr("x1", x(t)).attr("x2", x(t)).attr("y1", m.t).attr("y2", H - m.b));
    const g = svg.selectAll("g.row").data(rows).join("g").attr("transform", (_, i) => `translate(0,${m.t + i * rh + rh / 2})`);
    g.append("text").attr("class", "lbl").attr("x", labelW - 10).attr("dy", "0.32em").attr("text-anchor", "end").text(r => r.level);
    g.filter(r => r.lo != null).append("line").attr("class", "ci").attr("x1", r => x(r.lo)).attr("x2", r => x(r.hi));
    g.append("circle").attr("cx", r => x(r.lift)).attr("r", 5.5).attr("fill", r => o.color ? o.color(r) : color(r.lift, r.lo, r.hi)).attr("stroke", "var(--surface)").attr("stroke-width", 2);
    if (!plain) g.append("text").attr("class", "lbl-2").attr("x", w - 4).attr("text-anchor", "end").attr("dy", "0.32em").text(r => val(r.lift));   // one column in the right gutter, clear of the average line
    const hit = g.append("rect").attr("class", "hit").attr("x", 0).attr("y", -rh / 2).attr("width", w).attr("height", rh)
        .classed("has-ex", r => r.ex && r.ex.length)
        .on("mousemove", (ev, r) => showTip(ev, o.tip ? o.tip(r) : `<b>${esc(r.level)}</b>: picked ${X ? asOften(r.lift) + " as" : often(r.lift) + " than"} the average shot${plain ? "" : `<br>${d3.format(",")(r.n)} shots`}`))
        .on("mouseleave", hideTip);
    if (!o.cols || o.ex) hit.on("click", (ev, r) => showEx(id, r.level, r.ex));
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b + 4})`)
        .call(d3.axisBottom(x).tickValues(ticks).tickFormat(o.tick || (X ? xtick : tick)).tickSizeOuter(0));
    if (w - labelW - right < 200) svg.select("g.axis").selectAll(".tick text").filter(t => t === 1 && !o.tick).text("avg");   // narrow: room for three labels
    axisTitle(svg, (labelW + w - right) / 2, H - 4, o.xTitle || "vs average");
    const yt = axisTitle(svg, labelW - 10, 12, o.yTitle || DOT_Y[id] || "", "end");
    if (yt.node().getComputedTextLength() > labelW - 10) yt.attr("x", 0).attr("text-anchor", "start");   // wider than the label column: start at the edge
    table(id, o.cols || [["", r => r.level], ["picked vs average", r => val(r.lift)], ["95% interval", ival], ["shots", nfmt], exCol], rows);
}

// y titles of the dot plots: what the rows are
const DOT_Y = { scale: "shot scale", length: "shot length", dialogue: "dialogue", content: "CLIP tag" };

// quote only clear effects: the strongest above 1x and the strongest below
const cap = s => s[0].toUpperCase() + s.slice(1);

// the subtitles of the three feature cards: one sentence template each (not glued from pieces), so the local copy
// editor can change their wording; the numbers come from the rows named here
function cardSubs(D) {
    const row = (k, level) => (D[k] || []).find(r => r.level === level) || { lift: 1 };
    const sc = l => row("scale", l), ln = l => row("length", l), dl = l => row("dialogue", l);
    d3.select("#scale-sub").text(`Long shots: ${often(sc("long").lift)}. Close-ups: ${often(sc("close-up").lift)}.`);
    d3.select("#length-sub").text(`Longest 20%: ${asOften(ln("longest 20%").lift)}. Short: ${asOften(ln("short").lift)}.`);
    d3.select("#dialogue-sub").text(`No dialogue: ${often(dl("no dialogue").lift)}. Has dialogue: ${often(dl("has dialogue").lift)}. ${D.dialogue_films} films with subtitles.`);
}

function story(rows) {
    // side by side with the feature charts (two columns), the card is as tall as theirs: fill it instead of leaving a gap
    const grid = document.getElementById("story").closest(".grid-2");
    const twoCols = grid && getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length > 1;
    const first = rows[0];
    d3.select("#story-sub").html(`Shots from the start of the film make the trailer ${asOften(first.lift)} as average. Later shots are used less and less; the jump at the very end is mostly end credits.`);
    // side by side with the feature curves: as tall as that card's top half, so neither card has a gap under its chart
    const ebmTop = document.querySelector("#ebm-card > .card-top"), head = document.getElementById("story").previousElementSibling;
    const fill = twoCols && ebmTop && head ? Math.floor(ebmTop.getBoundingClientRect().height - head.getBoundingClientRect().height + 8) : 0;
    const w = width("story"), H = twoCols ? Math.max(330, fill) : 195, m = { l: 72, r: 16, t: 10, b: 38 };
    const svg = d3.select("#story").attr("width", w).attr("height", H);
    svg.selectAll("*").remove();
    const x = d3.scaleLinear([0, 1], [m.l, w - m.r]);
    const loMin = Math.min(0.45, d3.min(rows, r => r.lo) * 0.92);
    const hiMax = Math.max(2.2, d3.max(rows, r => r.hi) * 1.08);
    const y = d3.scaleLog([0.4, 2.5], [H - m.b, m.t]).clamp(true);
    const storyTicks = [0.5, 1, 1.5, 2];
    storyTicks.forEach(t => svg.append("line").attr("class", t === 1 ? "ref" : "gridline").attr("x1", m.l).attr("x2", w - m.r).attr("y1", y(t)).attr("y2", y(t)));
    svg.append("path")
        .attr("fill", "var(--band)")
        .attr("d", d3.area().x(r => x(r.level)).y0(r => y(r.lo)).y1(r => y(r.hi)).curve(d3.curveMonotoneX)(rows));
    svg.append("path").attr("fill", "none").attr("stroke", "var(--pos)").attr("stroke-width", 2)
        .attr("d", d3.line().x(r => x(r.level)).y(r => y(r.lift)).curve(d3.curveMonotoneX)(rows));
    svg.selectAll("circle").data(rows).join("circle").attr("cx", r => x(r.level)).attr("cy", r => y(r.lift)).attr("r", 4)
        .attr("fill", r => color(r.lift, r.lo, r.hi)).attr("stroke", "var(--surface)").attr("stroke-width", 2);
    svg.selectAll("rect.hit").data(rows).join("rect").attr("class", "hit").attr("x", r => x(r.level - 0.025)).attr("width", x(0.05) - x(0))
        .attr("y", m.t).attr("height", H - m.t - m.b)
        .classed("has-ex", r => r.ex && r.ex.length)
        .on("mousemove", (ev, r) => showTip(ev, `<b>${Math.round(100 * (r.level - 0.025))} to ${Math.round(100 * (r.level + 0.025))}% into the film</b>: picked ${asOften(r.lift)} as the average shot`))
        .on("mouseleave", hideTip)
        .on("click", (ev, r) => showEx("story", `${Math.round(100 * (r.level - 0.025))} to ${Math.round(100 * (r.level + 0.025))}% into the film`, r.ex));
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(10).tickFormat(d3.format(".0%")).tickSizeOuter(0));
    axisTitle(svg, (m.l + w - m.r) / 2, H - 3, "position in the film");
    svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).tickValues(storyTicks).tickFormat(xtick).tickSizeOuter(0));
    if (w < 560) svg.select("g.axis").selectAll(".tick").filter((_, i) => i % 2).remove();   // phone width: every other x label (0%, 20%, ...) so they don't run together
    yAxisTitle(svg, 11, m.t, H - m.b, "vs average (log scale)");
    const late = rows.reduce((a, b) => b.lift < a.lift ? b : a);
    table("story", [["position in film", r => `${Math.round(100 * (r.level - 0.025))} to ${Math.round(100 * (r.level + 0.025))}%`],
    ["picked vs average", r => xm(r.lift)], ["95% interval", xci], ["shots", nfmt], exCol], rows);
}

// share of the model's picks that really made the trailer (it picks as many shots as the trailer used), one row
// per set of model inputs; random is the first bar, so the gap reads directly. Older data without "prec" falls
// back to the lift. Hovering a row says what that model sees.
const MODEL_ROWS = {
    random: ["random picks", "No model: picks shots at random, as many as the trailer used. The floor."],
    position_only: ["where in the film", "Only where the shot sits in the film: its position (0 to 100%), its act, and where it lines up with the plot synopsis."],
    length_only: ["shot length", "Only how long the shot lasts, in seconds."],
    clip_only: ["look of the shot", "Only what the shot looks like: a CLIP image embedding (ViT-B/32) of its three keyframes, cut to 64 PCA components. No hand-made features."],
    readable: ["readable features", "Features a person can read: where in the film, shot length, how much the picture changes, shot size (close-up to wide), what's on screen (CLIP zero-shot tags like gun, kiss, night), and dialogue (words, pace, tone)."],
    full: ["everything", "Readable features plus the look of the shot."],
};
// published exact-match results (full video, other films, mostly CMTD): TGT reimplemented by SSMP 11.5 and 16.0,
// by MMSC 7.9 and 7.1 (length capped); MMSC 13.9 and 19.9; SSMP 16.2 and 23.7; BEAT 19.3 and 23.3.
// The line is the median of the four models' midpoints (TGT 14, MMSC 17, SSMP 20, BEAT 21), about 18%:
// a reference, not a head-to-head (docs/related_work.md).
const PUB = 0.18;
const PUB_TIP = "Other published models, same exact-match score, about 18% in the middle:<br>TGT 7 to 16%, MMSC 14 to 20%, SSMP 16 to 24%, BEAT 19 to 23% (2024 to 2026)."
    + "<br>They see full video and audio with bigger models, on different films (mostly CMTD), so it's a reference, not a head-to-head.";
function models(rows, cv, nFilms) {
    const hasPrec = rows.every(r => r.prec != null);
    const all = rows.map(r => ({ key: r.name, level: (MODEL_ROWS[r.name] || [r.name])[0], v: hasPrec ? r.prec : r.lift, lift: r.lift }));
    const fmt = hasPrec ? d3.format(".1%") : timesN;
    const el = document.getElementById("models");
    const w = Math.max(320, Math.floor(el.getBoundingClientRect().width) || width("models"));
    const narrow = w < 560, rh = 30, lw = narrow ? 118 : 140, rPad = narrow ? 44 : 56, m = { t: 30, b: 42 }, H = all.length * rh + m.t + m.b;
    const svg = d3.select(el).attr("viewBox", `0 0 ${w} ${H}`).attr("width", null).attr("height", null);
    svg.selectAll("*").remove();
    // precision ends at 20%: room for the 18% reference line, every bar still starts at zero
    const x = d3.scaleLinear([0, hasPrec ? Math.max(0.2, d3.max(all, r => r.v) * 1.1) : d3.max(all, r => r.v) * 1.15], [lw, w - rPad]).nice();
    x.ticks(4).forEach(t => svg.append("line").attr("class", "gridline")
        .attr("x1", x(t)).attr("x2", x(t)).attr("y1", m.t).attr("y2", H - m.b));
    // y axis: the rows are sets of model inputs
    axisTitle(svg, lw - 10, m.t - 12, "model inputs", "end");
    svg.append("line").attr("class", "domain-y").attr("x1", lw).attr("x2", lw).attr("y1", m.t).attr("y2", H - m.b + 4);
    if (hasPrec) {
        const pub = svg.append("g").attr("class", "pub").on("mousemove", ev => showTip(ev, PUB_TIP)).on("mouseleave", hideTip);
        pub.append("line").attr("class", "pub-tick").attr("x1", x(PUB)).attr("x2", x(PUB)).attr("y1", m.t - 4).attr("y2", H - m.b);
        pub.append("rect").attr("fill", "transparent")   // wider hover target than the 1.5 px line
            .attr("x", x(PUB) - 6).attr("width", 12).attr("y", m.t - 22).attr("height", H - m.b - m.t + 22);
        const lab = pub.append("text").attr("class", "lbl-2").attr("y", m.t - 12).attr("text-anchor", "middle")
            .attr("x", x(PUB)).text(narrow ? "published: 18%" : "other published models: about 18%");
        const tw = lab.node().getComputedTextLength();
        lab.attr("x", Math.min(x(PUB), w - 2 - tw / 2));
    }
    const rnd = all.find(r => r.key === "random");
    const g = svg.selectAll("g.row").data(all).join("g").attr("class", "row")
        .attr("transform", (_, i) => `translate(0,${m.t + i * rh + rh / 2})`);
    g.append("text").attr("class", "lbl").attr("x", lw - 10).attr("dy", "0.32em").attr("text-anchor", "end").text(r => r.level);
    g.append("path").attr("d", r => bar(x(0), x(r.v), -10, 20)).attr("fill", "var(--pos)")   // 20 px thick, centered on its label
        .attr("opacity", r => r.key === "random" ? 0.35 : 1);
    g.append("text").attr("class", "lbl-2").attr("x", r => x(r.v) + 6).attr("dy", "0.32em").text(r => fmt(r.v));
    g.append("rect").attr("class", "hit").attr("x", 0).attr("width", w).attr("y", -rh / 2).attr("height", rh)
        .on("mousemove", (ev, r) => {
            g.attr("opacity", z => z === r ? 1 : 0.45);
            const score = hasPrec ? `${fmt(r.v)} of its picks made the trailer` : `${timesN(r.lift)} random`;
            const vsRnd = hasPrec && rnd && r !== rnd ? `, ${d3.format(".1f")(r.v / rnd.v)}x random` : "";
            showTip(ev, `<b>${esc(r.level)}</b><br>${(MODEL_ROWS[r.key] || ["", ""])[1]}<br>${score}${vsRnd}`);
        })
        .on("mouseleave", () => { g.attr("opacity", 1); hideTip(); });
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b + 4})`)
        .call(d3.axisBottom(x).ticks(4).tickFormat(hasPrec ? d3.format(".0%") : d3.format("d")).tickSizeOuter(0));
    axisTitle(svg, (lw + w - rPad) / 2, H - 2, hasPrec ? "share of picks that made the trailer" : "times as many hits as random picks");
    // table view
    table("models", [["model inputs", r => r.level], ["what it sees", r => (MODEL_ROWS[r.key] || ["", ""])[1]],
    [hasPrec ? "picks that made the trailer" : "vs random", r => fmt(r.v)]], all);
}

// x titles of the EBM panels, and what the hover adds. The CLIP tags are cosine similarity between the shot's
// three keyframes and a text prompt (concepts.py), so their raw values mean little; the axis says less or more
const EBM_X = {
    "screaming": ['CLIP similarity: "screaming"', 'CLIP similarity to "a movie still of a person screaming in fear"'],
    "laughing": ['CLIP similarity: "laughing"', 'CLIP similarity to "a movie still of a person laughing"'],
    "city": ['CLIP similarity: "city skyline"', 'CLIP similarity to "a movie still of a city skyline"'],
    "crying": ['CLIP similarity: "crying"', 'CLIP similarity to "a movie still of a person crying"'],
    "shot length": ["seconds"],
    "dialogue tone": ["VADER dialogue sentiment (\u22121: negative, 1: positive)", "VADER measures the sentiment of dialogue during the shot"],
    "position in film": ["position in the film"],
    "visual change": ["CLIP distance: early vs late frame", "1 \u2212 cosine between the stills at 25% and 75% of the shot: 0 is a still picture, 0.3 and up is the top 10% (a pan, or someone crossing the frame)"],
};

// glass-box model (EBM): odds of making the trailer as one feature changes, others held fixed
function ebm(curves, lift) {
    const box = d3.select("#ebm").html("");
    if (!curves) { d3.select("#ebm-card").style("display", "none"); return; }
    d3.select("#ebm-sub").text("Odds of making the trailer vs the average shot, holding the other features fixed. The curves come from an EBM, a glass-box model on the readable features.");
    // one y range for every panel, -25% to +75%; past it a curve stops at the edge and a label there gives its extreme
    const Y = [0.75, 1.75];
    const ticks = [0.75, 1, 1.25, 1.5, 1.75];
    // x cut-offs: shot length at 15 s (95% of shots; past it the curve rests on a sliver of very long shots), visual
    // change at 0.5, and screaming to its stretch from -25% to +60% (below)
    const CAP = { "shot length": 15, "visual change": 0.5 };
    curves = curves.map(c => {
        let cap = CAP[c.name];
        if (c.name === "screaming") {   // only the stretch from -25% to +60%: drop the least scream-like shots below the floor and the top past +60%
            const i0 = Math.max(0, c.y.findIndex(v => v >= Y[0])), i1 = c.y.findIndex((v, i) => i > i0 && v > 1.6);
            if (i1 > 0) cap = c.x[i1];
            if (i0 > 0) c = { ...c, x: c.x.slice(i0), y: c.y.slice(i0), n: c.n && c.n.slice(i0) };
        }
        if (cap == null) return c;
        const keep = c.x.map((v, i) => i).filter(i => c.x[i] < cap || (c.x[i] <= cap && CAP[c.name]));
        return { ...c, x: [...keep.map(i => c.x[i]), cap], y: [...keep.map(i => c.y[i]), c.y[keep[keep.length - 1]]], n: c.n && [...keep.map(i => c.n[i]), 0] };
    });

    // detect actual column count of #ebm (3 on desktop, 2/1 on smaller screens)
    const cols = getComputedStyle(box.node()).gridTemplateColumns.split(" ").filter(Boolean).length || 3;

    curves.forEach((c, idx) => {
        const showY = idx % cols === 0;
        const cell = box.append("div").style("min-width", "0");
        cell.append("h3").text(c.name);

        const w = Math.max(160, Math.floor(cell.node().getBoundingClientRect().width) || 240);
        const H = 184;
        const m = { l: showY ? 44 : 8, r: 8, t: 22, b: 52 };   // room for a two-line x title

        const svg = cell.append("svg")
            .attr("viewBox", `0 0 ${w} ${H}`)
            .style("display", "block")
            .style("width", "100%")
            .style("height", "auto");

        // measured features (seconds, change) start at 0 so the axis shows its zero; the CLIP scores and position keep their range
        const [x0, x1] = d3.extent(c.x), ZERO = { "shot length": 1, "visual change": 1 };
        const tone = c.name === "dialogue tone";   // VADER runs -1 to 1: show the whole scale
        const x = d3.scaleLinear(tone ? [-1, 1] : [ZERO[c.name] ? Math.min(0, x0) : x0, x1], [m.l, w - m.r]);
        const y = d3.scaleLinear(Y, [H - m.b, m.t]).clamp(true);   // linear: the axis reads in %, so -60% and +60% sit equally far from average

        ticks.forEach(t => svg.append("line")
            .attr("class", t === 1 ? "ref" : "gridline")
            .attr("x1", m.l).attr("x2", w - m.r)
            .attr("y1", y(t)).attr("y2", y(t)));

        const pts = c.x.map((v, i) => [v, c.y[i]]);
        if (tone && c.x[c.x.length - 1] < 1) pts.push([1, c.y[c.y.length - 1]]);   // the last step runs to +1

        const line = d3.line().x(d => x(d[0])).y(d => y(d[1])).curve(d3.curveStepAfter)(pts);
        const cid = "clip-" + c.name.replace(/\W/g, "");
        svg.append("clipPath").attr("id", cid + "-up").append("rect").attr("x", m.l).attr("y", m.t).attr("width", w - m.l - m.r).attr("height", Math.max(0, y(1) - m.t));
        svg.append("clipPath").attr("id", cid + "-dn").append("rect").attr("x", m.l).attr("y", y(1)).attr("width", w - m.l - m.r).attr("height", Math.max(0, H - m.b - y(1)));

        for (const [side, col] of [["up", "var(--pos)"], ["dn", "var(--neg)"]]) {
            svg.append("path").attr("fill", "none").attr("stroke", col).attr("stroke-width", 2).attr("clip-path", `url(#${cid}-${side})`).attr("d", line);
        }
        // off the scale: the extreme, written at the edge where the curve leaves (the hover still reads the true value)
        const hiI = d3.maxIndex(c.y), loI = d3.minIndex(c.y);
        if (c.y[hiI] > Y[1]) svg.append("text").attr("class", "lbl-2 off-scale").attr("x", Math.min(x(c.x[hiI]), w - m.r)).attr("y", m.t - 3)
            .attr("text-anchor", x(c.x[hiI]) > (m.l + w - m.r) / 2 ? "end" : "start").text(`\u2191 ${times(c.y[hiI])}`);
        if (c.y[loI] < Y[0]) svg.append("text").attr("class", "lbl-2 off-scale").attr("x", Math.max(x(c.x[loI]), m.l + 2)).attr("y", H - m.b - 4)
            .attr("text-anchor", x(c.x[loI]) > (m.l + w - m.r) / 2 ? "end" : "start").text(`\u2193 ${times(c.y[loI])}`);

        const xAxis = c.concept
            ? d3.axisBottom(x).tickValues(x.domain()).tickFormat((_, i) => i ? "more" : "less")
            : c.name === "position in film" ? (w < 220 ? d3.axisBottom(x).tickValues([0.25, 0.5, 0.75]) : d3.axisBottom(x).ticks(4)).tickFormat(d3.format(".0%"))   // as % like the chart beside it
            : tone ? d3.axisBottom(x).tickValues([-1, -0.5, 0, 0.5, 1]).tickFormat(d3.format("~g"))
            : d3.axisBottom(x).ticks(4);
        svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`).call(xAxis.tickSizeOuter(0));

        const yAxis = d3.axisLeft(y)
            .tickValues(ticks)
            .tickFormat(showY ? tick : () => "")
            .tickSize(showY ? 4 : 0);
        svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`).call(yAxis.tickSizeOuter(0));
        const xt = EBM_X[c.name] || (c.concept ? [`CLIP similarity: "${c.name}"`] : [c.name]);
        // an x title with a "(...)" key goes on two lines (the key under it), so it fits a narrow panel
        const cut = xt[0].indexOf(" (");
        if (cut > 0) { axisTitle(svg, (m.l + w - m.r) / 2, H - 16, xt[0].slice(0, cut)); axisTitle(svg, (m.l + w - m.r) / 2, H - 3, xt[0].slice(cut + 1)); }
        else axisTitle(svg, (m.l + w - m.r) / 2, H - 10, xt[0]);
        if (showY) axisTitle(svg, 0, 12, "odds vs average", "start");

        const hair = svg.append("line").attr("class", "xhair").attr("y1", m.t).attr("y2", H - m.b).style("display", "none");
        const dot = svg.append("circle").attr("r", 4).attr("fill", "var(--pos)").attr("stroke", "var(--surface)").attr("stroke-width", 2).style("display", "none");

        svg.append("rect").attr("class", "hit").attr("x", m.l).attr("width", w - m.l - m.r).attr("y", m.t).attr("height", H - m.t - m.b)
            .on("mousemove", ev => {
                const px = d3.pointer(ev)[0], v = x.invert(px), k = Math.max(0, d3.bisectRight(c.x, v) - 1);
                hair.style("display", null).attr("x1", px).attr("x2", px);
                dot.style("display", null).attr("cx", px).attr("cy", y(c.y[k])).attr("fill", c.y[k] >= 1 ? "var(--pos)" : "var(--neg)");
                const nk = c.n && c.n[Math.min(k, c.n.length - 1)];
                showTip(ev, `<b>${times(c.y[k])}</b> odds, ${esc(c.name)}${c.concept ? "" : " " + d3.format(".3~g")(c.x[k])}${nk ? `<br>${d3.format(",")(nk)} shots` : ""}${xt[1] ? "<br>" + xt[1] : ""}`);
            })
            .on("mouseleave", () => { hideTip(); hair.style("display", "none"); dot.style("display", "none"); });
    });

    table("ebm", [["feature", r => r.name], ["value from", r => d3.format(".3~g")(r.x)], ["odds vs average", r => times(r.y)]],
        curves.flatMap(c => c.x.map((v, i) => ({ name: c.name, x: v, y: c.y[i] }))));
}

// y titles of the decade charts: the unit of each line
const DECADE_Y = { cuts: "cuts per minute", fast: "share of trailers", ending: "share of a trailer's shots", opening: "share of a trailer's shots",
    music: "share of trailer time", dark: "share of trailers", boom: "share of trailers", orchestra: "share of trailers" };

// what each decade chart measures, in plain words
const DECADE_EXPLAIN = {
    cuts: "How many times a minute the trailer cuts to a new shot.",
    fast: "Share of trailers that feature quick cuts.",
    ending: "How much of a typical trailer comes from the last quarter of the movie.",
    opening: "How much of a typical trailer comes from the first quarter of the movie.",
    music: "How much of the trailer has music playing.",
    dark: "Share of trailers with scary or angry music (judged by our model)",
    boom: "Share of trailers with at least one big \"BWOMP\" or \"swoosh\" you hear in all trailers these days.",
    orchestra: "Share of trailers where we hear a classic orchestra at some point (strings, brass, etc.)",
};

// one small chart per series, decades on x; a share reads as %, a count as a plain number
function decades(series) {
    const box = d3.select("#decades").html("");
    if (!series || !series.length) { d3.select("#decades-sec").style("display", "none"); return; }
    // every chart on the same decades, so a series that starts later (too few trailers early on) still lines up
    const decs = [...new Set(series.flatMap(sr => sr.pts.map(p => p.dec)))].sort((a, b) => a - b);
    series.forEach(sr => {

        const cell = box.append("div");
        cell.append("h3").text(sr.label);
        if (DECADE_EXPLAIN[sr.key]) cell.append("p").attr("class", "explain").text(DECADE_EXPLAIN[sr.key]);
        const w = cell.node().clientWidth || 240, m = { l: 38, r: 10, t: 22, b: 40 }, H = 172;   // same height for all, so the plots line up across a row
        const svg = cell.append("svg").attr("width", w).attr("height", H);
        const pts = sr.pts, fmt = sr.unit === "%" ? d3.format(".0%") : d3.format(".0f");
        const x = d3.scalePoint(decs, [m.l, w - m.r]).padding(0.3);
        const y = d3.scaleLinear([0, d3.max(pts, p => p.hi) * 1.1], [H - m.b, m.t]).nice();
        y.ticks(4).forEach(t => svg.append("line").attr("class", "gridline").attr("x1", m.l).attr("x2", w - m.r).attr("y1", y(t)).attr("y2", y(t)));
        svg.append("path").attr("fill", "var(--band)").attr("d", d3.area().x(p => x(p.dec)).y0(p => y(p.lo)).y1(p => y(p.hi))(pts));
        svg.append("path").attr("fill", "none").attr("stroke", "var(--ink-2)").attr("stroke-width", 2).attr("d", d3.line().x(p => x(p.dec)).y(p => y(p.v))(pts));
        svg.selectAll("circle").data(pts).join("circle").attr("cx", p => x(p.dec)).attr("cy", p => y(p.v)).attr("r", 4)
            .attr("fill", "var(--ink-2)").attr("stroke", "var(--surface)").attr("stroke-width", 2);
        svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickFormat(d => `${String(d).slice(2)}s`).tickSizeOuter(0));
        svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickFormat(fmt).tickSizeOuter(0));
        axisTitle(svg, (m.l + w - m.r) / 2, H - 4, "decade");
        axisTitle(svg, 0, 12, DECADE_Y[sr.key] || sr.label, "start");
        svg.selectAll("rect.hit").data(pts).join("rect").attr("class", "hit").attr("x", p => x(p.dec) - x.step() / 2).attr("width", x.step())
            .attr("y", m.t).attr("height", H - m.t - m.b)
            .on("mousemove", (ev, p) => showTip(ev, `<b>${fmt(p.v)}</b> ${p.dec}s<br>${p.n} trailers`))
            .on("mouseleave", hideTip);
    });
    table("decades", [["", r => r.label], ...decs.map(dec => [`${dec}s`, r => {
        const q = r.pts.find(z => z.dec === dec); return q ? (r.unit === "%" ? d3.format(".0%") : d3.format(".0f"))(q.v) : "";
    }])], series);
}

// ---- across genres: eight genres (genres.card), two charts side by side on the same rows: cuts per minute (every
// trailer a dot, the box over them) and music mood (100% stacked bars). All trailers on top, then the genres, most
// scary or angry music first. One table for the card.
const pc = d3.format(".0%");
// each mood keeps its color from one diverging scale (theme tokens in base.css): grim moods in indigo, bright
// ones in amber. Drawn left to right in MOOD_ORDER; this order alternates the two hues, and its neighbors pass
// the colorblind check in both themes
const MOOD_FILL = Object.fromEntries(["scary", "angry", "sad", "tender", "happy", "funny"].map(k => [k, `var(--mood-${k})`]));
const MOOD_ORDER = ["angry", "happy", "sad", "scary", "tender", "funny"];
// a share written in a segment: whichever text token (ink or surface) contrasts more with that fill in this theme
const cssColor = v => getComputedStyle(document.documentElement).getPropertyValue(v.slice(4, -1)).trim();
const relLum = c => { const k = d3.rgb(c), f = u => (u /= 255) <= 0.03928 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4; return 0.2126 * f(k.r) + 0.7152 * f(k.g) + 0.0722 * f(k.b); };
const ratio = (a, b) => { const [h, l] = [relLum(a), relLum(b)].sort((x, y) => y - x); return (h + 0.05) / (l + 0.05); };
const inkOn = fill => { const f = cssColor(fill); return ratio(f, cssColor("var(--ink)")) >= ratio(f, cssColor("var(--surface)")) ? "var(--ink)" : "var(--surface)"; };
const cpm = d3.format(".0f");

function genres(G) {
    const box = d3.select("#genres").html(""), C = G && G.card;
    if (!C || !C.rows || !C.rows.length) { d3.select("#genres-sec").style("display", "none"); return; }
    d3.select("#genres-sub").text(``);
    const rows = C.rows, all = C.all, moods = MOOD_ORDER.filter(k => C.moods.includes(k));
    const pace = box.append("div"), mood = box.append("div");
    pace.append("h3").text("Cuts per minute");
    pace.append("p").attr("class", "explain").text("Action movies cut most quickly, while Family and Romance movies shots are more sustained.");
    pace.append("div").attr("class", "legend");   // empty: keeps the two plots level
    mood.append("h3").text("Music mood");
    mood.append("p").attr("class", "explain").text("Music mood, labeled by a sound tagger. Action movies, angrier music; Romance, happier!");
    const lg = mood.append("div").attr("class", "legend");
    moods.forEach(k => { const it = lg.append("span"); it.append("i").style("background", MOOD_FILL[k]); it.append("span").text(k); });
    // each chart sorts its own rows: fastest median cutting on top, and most angry music (the first segment) on top
    const rh = 22, m = { t: 20, b: 40 }, H = m.t + rows.length * rh + m.b;
    const lay = { all, rh, m, H, labelW: labelsW(rows.map(r => r.genre)) + 10, y: i => m.t + i * rh };
    paceBox(pace, { ...lay, rows: [...rows].sort((a, b) => b.q[2] - a.q[2]) });
    moodStack(mood, moods, { ...lay, rows: [...rows].sort((a, b) => (b.mood.angry || 0) - (a.mood.angry || 0)) });
    table("genres", [["", r => r.genre], ["trailers", r => d3.format(",")(r.n)], ["median cuts a minute", r => cpm(r.q[2])],
    ["middle half", r => `${cpm(r.q[1])} to ${cpm(r.q[3])}`], ...moods.map(k => [k, r => pc(r.mood[k])])],
        [{ genre: "all trailers", ...all }, ...rows]);
}

// one row of a genre chart: its label, and every row fades but the hovered one
function genreRows(svg, lay) {
    const g = svg.selectAll("g.row").data(lay.rows).join("g").attr("class", "row").attr("transform", (_, i) => `translate(0,${lay.y(i)})`);
    g.append("text").attr("class", "lbl").attr("x", lay.labelW - 8).attr("y", lay.rh / 2).attr("dy", "0.32em").attr("text-anchor", "end").text(r => r.genre);
    return g;
}

// cuts per minute: every trailer a dot (fixed jitter), over it the box (middle half), the median line and whiskers
// (10th to 90th percentile); a dashed line at all trailers' median
function paceBox(cell, lay) {
    const { rows, all, rh, m, H, labelW } = lay, w = cell.node().clientWidth || 300, right = 8;
    const svg = cell.append("svg").attr("width", w).attr("height", H);
    const x = d3.scaleLinear([0, 80], [labelW, w - right]);
    const ticks = x.ticks(Math.max(2, Math.floor((w - labelW - right) / 50)));
    ticks.forEach(t => svg.append("line").attr("class", "gridline").attr("x1", x(t)).attr("x2", x(t)).attr("y1", m.t).attr("y2", H - m.b));
    svg.append("line").attr("class", "ref").attr("x1", x(all.q[2])).attr("x2", x(all.q[2])).attr("y1", m.t).attr("y2", H - m.b);
    const g = genreRows(svg, lay), b = rh * 0.8, top = (rh - b) / 2, jit = i => ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
    g.each(function (r) {
        const s = d3.select(this), [p10, q1, md, q3, p90] = r.q, cy = rh / 2;
        if (r.cuts) s.selectAll("circle").data(r.cuts.filter(v => v <= 80)).join("circle").attr("class", "pace-dot").attr("cx", v => x(v)).attr("cy", (_, i) => top + 2 + jit(i) * (b - 4)).attr("r", 1.6);
        s.append("line").attr("class", "pace-whisk").attr("x1", x(p10)).attr("x2", x(q1)).attr("y1", cy).attr("y2", cy);
        s.append("line").attr("class", "pace-whisk").attr("x1", x(q3)).attr("x2", x(p90)).attr("y1", cy).attr("y2", cy);
        s.append("rect").attr("class", "pace-box").attr("x", x(q1)).attr("width", Math.max(1, x(q3) - x(q1))).attr("y", top + b * 0.2).attr("height", b * 0.6).attr("rx", 2);
        s.append("line").attr("class", "pace-med").attr("x1", x(md)).attr("x2", x(md)).attr("y1", top + b * 0.1).attr("y2", top + b * 0.9);
    });
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickValues(ticks).tickFormat(cpm).tickSizeOuter(0));
    axisTitle(svg, (labelW + w - right) / 2, H - 4, "cuts per minute");
    axisTitle(svg, labelW - 8, 12, "genre", "end");
    g.append("rect").attr("class", "hit").attr("width", w).attr("height", rh)
        .on("mousemove", (ev, r) => {
            g.attr("opacity", z => z === r ? 1 : 0.35);
            showTip(ev, `<b>${esc(r.genre)}</b>: median ${cpm(r.q[2])} cuts a minute<br>${d3.format(",")(r.n)} trailers`);
        })
        .on("mouseleave", () => { g.attr("opacity", 1); hideTip(); });
}

// music mood: one 100% bar per row, the moods left to right; a share of 15% or more is written in its segment
function moodStack(cell, moods, lay) {
    const { rows, all, rh, m, H, labelW } = lay, w = cell.node().clientWidth || 300, right = 8;
    const svg = cell.append("svg").attr("width", w).attr("height", H);
    const x = d3.scaleLinear([0, 1], [labelW, w - right]), ink = Object.fromEntries(moods.map(k => [k, inkOn(MOOD_FILL[k])]));
    const g = genreRows(svg, lay), bh = rh - 6;
    g.each(function (r) {
        let acc = 0;
        const segs = moods.map(k => { const s = { k, a: acc, v: r.mood[k] || 0, r }; acc += s.v; return s; });
        const sg = d3.select(this).selectAll("g.sg").data(segs).join("g").attr("class", "sg");
        sg.append("rect").attr("class", "seg").attr("x", s => x(s.a)).attr("width", s => Math.max(0, x(s.a + s.v) - x(s.a))).attr("y", (rh - bh) / 2).attr("height", bh)
            .style("fill", s => MOOD_FILL[s.k]);
        sg.filter(s => s.v >= 0.15 && x(s.a + s.v) - x(s.a) >= 30).append("text").attr("class", "mood-v").attr("x", s => x(s.a + s.v / 2)).attr("y", rh / 2).attr("dy", "0.32em")
            .attr("text-anchor", "middle").style("fill", s => ink[s.k]).text(s => pc(s.v));
        sg.append("rect").attr("class", "hit").attr("x", s => x(s.a)).attr("width", s => Math.max(0, x(s.a + s.v) - x(s.a))).attr("height", rh)
            .on("mousemove", (ev, s) => {
                g.attr("opacity", z => z === s.r ? 1 : 0.35);
                showTip(ev, `<b>${esc(s.r.genre)}: ${s.k}</b><br>${d3.format(".1%")(s.v)} of its trailers vs ${d3.format(".1%")(all.mood[s.k])} of all trailers<br>${d3.format(",")(s.r.n)} trailers`);
            })
            .on("mouseleave", () => { g.attr("opacity", 1); hideTip(); });
    });
    const narrow = w - labelW - right < 220;
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`)
        .call(d3.axisBottom(x).tickValues(narrow ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]).tickFormat(pc).tickSizeOuter(0));
    axisTitle(svg, (labelW + w - right) / 2, H - 4, "share of the genre's trailers");
    axisTitle(svg, labelW - 8, 12, "genre", "end");
}

// how much of the story trailers give away (video model, 30 s pieces against the film's plot points); hidden until
// the cluster run's judgments are exported. Three bar charts from zero, each bar with its 95% interval.
function spoilers(S) {
    const sec = document.getElementById("spoil-sec");
    if (!sec) return;
    if (!S || !S.levels) { sec.hidden = true; return; }
    sec.hidden = false;
    const box = d3.select("#spoil").html("");
    d3.select("#spoil-sub").text(`A video model watched each 30 s piece of ${d3.format(",")(S.trailers)} trailers next to the film's plot points. `
        + `A trailer shows ${pc(S.shown.v)} of its film's plot points, and ${pc(S.ending.v)} of trailers show at least one ending point.`);
    const charts = [
        ["plot points shown, by story stage", S.levels.map(r => ({ ...r, name: r.label })), "of these plot points shown", "trailers"],
        ["show an ending point, by decade", S.decades.map(r => ({ ...r, name: r.label })), "of trailers show an ending point", "trailers"],
        ["show an ending point, by genre", S.genres.map(r => ({ ...r, name: r.label })), "of trailers show an ending point", "trailers"],
    ].filter(c => c[1].length);
    const max = Math.min(1, Math.ceil(10 * d3.max(charts, c => d3.max(c[1], r => r.hi))) / 10);
    charts.forEach(([title, rows, says, unit]) => {
        const cell = box.append("div");
        cell.append("h3").text(title);
        const labelW = Math.min(130, labelsW(rows.map(r => r.name), "lbl-2") + 10), rh = 18, m = { l: labelW, r: 34, t: 4, b: 38 };
        const w = cell.node().clientWidth || 240, H = rows.length * rh + m.t + m.b;
        const svg = cell.append("svg").attr("width", w).attr("height", H);
        const x = d3.scaleLinear([0, max], [m.l, w - m.r]), y = d3.scaleBand(rows.map(r => r.name), [m.t, H - m.b]).padding(0.3);
        x.ticks(w - m.l - m.r < 150 ? 2 : 4).forEach(t => svg.append("line").attr("class", "gridline").attr("x1", x(t)).attr("x2", x(t)).attr("y1", m.t).attr("y2", H - m.b));
        const row = svg.selectAll("g").data(rows).join("g");
        row.append("text").attr("class", "lbl-2").attr("x", m.l - 6).attr("y", r => y(r.name) + y.bandwidth() / 2).attr("dy", "0.32em").attr("text-anchor", "end").text(r => r.name);
        row.append("path").attr("fill", "var(--pos)").attr("d", r => bar(x(0), x(r.v), y(r.name), y.bandwidth()));
        row.append("line").attr("class", "fci").attr("x1", r => x(r.lo)).attr("x2", r => x(r.hi))
            .attr("y1", r => y(r.name) + y.bandwidth() / 2).attr("y2", r => y(r.name) + y.bandwidth() / 2);
        row.append("text").attr("class", "lbl-2").attr("x", w - 2).attr("y", r => y(r.name) + y.bandwidth() / 2).attr("dy", "0.32em").attr("text-anchor", "end").text(r => pc(r.v));
        svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`)
            .call(d3.axisBottom(x).ticks(w - m.l - m.r < 150 ? 2 : 4).tickFormat(pc).tickSizeOuter(0));
        axisTitle(svg, (m.l + w - m.r) / 2, H - 4, /plot points/.test(says) ? "share of plot points shown" : "share of trailers");
        svg.selectAll("rect.hit").data(rows).join("rect").attr("class", "hit").attr("x", 0).attr("width", w)
            .attr("y", r => y(r.name) - y.step() * y.paddingInner() / 2).attr("height", y.step())
            .on("mousemove", (ev, r) => showTip(ev, `<b>${esc(r.name)}</b>: ${pc(r.v)} ${says}<br>95% interval ${pc(r.lo)} to ${pc(r.hi)}<br>${d3.format(",")(r.n)} ${unit}`))
            .on("mouseleave", hideTip);
    });
    table("spoil", [["", r => r.name], ["share", r => pc(r.v)], ["95% interval", r => `${pc(r.lo)} to ${pc(r.hi)}`], ["trailers", r => d3.format(",")(r.n)]],
        charts.flatMap(([title, rows]) => rows.map(r => ({ ...r, name: `${title.replace(/^.*, by /, "by ")}: ${r.name}` }))));
}

// star power (a negative result): how much more or less often shots with an actor on screen are picked than
// shots without. Drawn like its neighbours (dotPlot, the dot at with vs without); grey when about the same.
const STAR_LABEL = { "lead actor on screen": "lead actor", "a top-3 billed actor on screen": "top-3 cast", "anyone on screen": "any actor" };
const STAR_WHO = { "lead actor": "the lead actor", "top-3 cast": "a top-3 cast member", "any actor": "anyone" };   // "Shots with ... on screen"
function stars(S) {
    if (!S || !S.rows || !S.rows.length) { d3.select("#stars-sec").style("display", "none"); return; }
    // the dot is the pick rate with that person on screen over the rate without
    const rows = S.rows.map(r => ({ ...r, level: STAR_LABEL[r.level] || r.level, lift: r.ratio }));
    const pct = d3.format(".2%");
    dotPlot("stars", rows, 150, {
        val: xm, ex: true, yTitle: "who's on screen", tick: t => t === 1 ? "avg" : xm(t),
        tip: r => `<b>${esc(r.level)}</b>: picked ${asOften(r.lift)} as the average shot<br>${d3.format(",")(Math.round(r.share * S.shots))} shots`,
        cols: [["", r => r.level], ["picked with", r => pct(r.rate_with)], ["picked without", r => pct(r.rate_without)], ["with vs without", r => xm(r.lift)], exCol],
    });
    d3.select("#stars-sec details.tbl").append("p").attr("class", "note").text("Telling the model who is on screen didn't improve its picks.");
    const [lead, , any] = rows;
    d3.select("#stars-sub").text(`Shots with ${STAR_WHO[lead.level] || lead.level} on screen make the trailer ${asOften(lead.lift)} as other shots. Anyone on screen: ${xm(any.lift)}.`);
}

// the public site loads page data from its assets project (window.SITE.data, set by site_code); locally, data/
d3.json(`${(window.SITE && window.SITE.data) || "data/"}rq1.json`).then(D => {
    d3.select("#lede").text(`How often each kind of shot makes the trailer across ${d3.format(",")(D.n_films)} films.`);
    const draw = () => {
        // the headline is cross-validation over every film; the locked test (films never used while building it) is in the note
        const cv = D.models && D.models.every(r => r.prec != null) ? D.models : (D.heldout && D.heldout.models) || D.models;
        if (cv) models(cv, D.models_cv, D.n_films);
        if (cv === D.models && D.models_cv) {
            d3.select("#models-sub").text(`For each film, a LightGBM model picks as many shots as the real trailer used, and we count how many really made it. `
                + `Each film is scored by a model that never saw it (${D.models_cv.folds}-fold cross-validation over ${d3.format(",")(D.n_films)} films, grouped by film).`);
            const full = D.heldout && D.heldout.models && D.heldout.models.find(r => r.name === "full");
            d3.select("#heldout-sub").text(full ? `On ${D.heldout.test_films} films we locked away before building anything: ${d3.format(".1%")(full.prec)}.` : "");
        }
        ebm(D.ebm, D.ebm_lift);
        story(D.story);
        if (D.depth) d3.select("#depth-sub").text(``);
        for (const k of ["scale", "length", "dialogue"]) dotPlot(k, D[k]);
        cardSubs(D);
        dotPlot("content", D.content, 120);
        d3.select("#content-sub").text("In each film, we rank the shots by CLIP similarity to each tag, take the top 10%, and check how often those are featured in the trailer compared to the average shot. Text card and logo run high partly because trailer title cards match the film's own titles and credits.");
        stars(D.stars);
        decades(D.decades);
        genres(D.genres);
        document.addEventListener("themechange", () => genres(D.genres));   // the shares in the mood bars pick their ink per theme
        spoilers(D.spoilers);
    };
    draw();
    let t; addEventListener("resize", () => { clearTimeout(t); t = setTimeout(draw, 150); });
});