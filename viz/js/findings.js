const tip = d3.select("#tip");
const fmtL = d3.format(".2f");
const showTip = (ev, html) => {
    tip.html(html).style("display", "block")
        .style("left", Math.min(ev.clientX + 14, innerWidth - 240) + "px").style("top", (ev.clientY + 14) + "px");
};
const hideTip = () => tip.style("display", "none");
const width = id => document.getElementById(id).parentNode.clientWidth - 32;
// one lift scale for every dot plot, so effects compare across panels
const LIFT = [0.5, 2];
const TICKS = [0.5, 0.75, 1, 1.5, 2];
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

// o (optional) is for a chart that isn't "vs the average shot" (star power): its own value format, tick
// labels, dot color, hover and table columns, and no examples on click
function dotPlot(id, rows, labelW = 150, o = {}) {
    // one meaning for % per chart: if the labels already use % ("longest 20%"), effects read as 1.3x
    const X = rows.some(r => /%/.test(r.level)), val = o.val || (X ? xm : times), ival = X ? xci : ci;
    // components: no value column on the right and only the effect in the hover (the dot says it; extras distracted)
    const plain = id === "content";
    const w = width(id), rh = 26, m = { t: 6, b: 26 }, H = rows.length * rh + m.t + m.b, right = plain ? 12 : 50;
    if (w - labelW - right < 200) labelW = Math.min(labelW, labelsW(rows.map(r => r.level)) + 14);   // narrow card: label column only as wide as its labels
    const svg = d3.select("#" + id).attr("width", w).attr("height", H);
    svg.selectAll("*").remove();
    const x = d3.scaleLog(LIFT, [labelW, w - right]).clamp(true);
    const ticks = w - labelW - right < 90 ? [1] : w - labelW - right < 320 ? [0.5, 1, 2] : TICKS;   // narrow plot (3 across): fewer ticks so labels don't collide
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
    if (!o.cols) hit.on("click", (ev, r) => showEx(id, r.level, r.ex));
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b + 4})`)
        .call(d3.axisBottom(x).tickValues(ticks).tickFormat(o.tick || (X ? xtick : tick)).tickSizeOuter(0));
    table(id, o.cols || [["", r => r.level], ["picked vs average", r => val(r.lift)], ["95% interval", ival], ["shots", nfmt], exCol], rows);
}

// quote only clear effects: the strongest above 1x and the strongest below
function sub(id, rows) {
    const X = rows.some(r => /%/.test(r.level)), say = r => X ? asOften(r.lift) : often(r.lift);
    const up = rows.filter(r => r.lo > 1), down = rows.filter(r => r.hi < 1);
    const parts = [];
    if (up.length) { const r = up.reduce((a, b) => b.lift > a.lift ? b : a); parts.push(`${cap(r.level)}: ${say(r)}.`); }
    if (down.length) { const r = down.reduce((a, b) => b.lift < a.lift ? b : a); parts.push(`${cap(r.level)}: ${say(r)}.`); }
    d3.select("#" + id).text(parts.length ? parts.join(" ") : "None of these clearly differ from the average shot.");
}
const cap = s => s[0].toUpperCase() + s.slice(1);

function story(rows) {
    // side by side with the feature charts (two columns), the card is as tall as theirs: fill it instead of leaving a gap
    const grid = document.getElementById("story").closest(".grid-2");
    const twoCols = grid && getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length > 1;
    const w = width("story"), H = twoCols ? 330 : 195, m = { l: 46, r: 16, t: 10, b: 38 };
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
    svg.append("text").attr("class", "lbl-2").attr("x", w - m.r).attr("y", H - 3).attr("text-anchor", "end").text("position in the film");
    svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).tickValues(storyTicks).tickFormat(xtick).tickSizeOuter(0));
    if (w < 560) svg.select("g.axis").selectAll(".tick").filter((_, i) => i % 2).remove();   // phone width: every other x label (0%, 20%, ...) so they don't run together
    svg.append("text").attr("class", "lbl-2").attr("x", m.l + 6).attr("y", m.t).attr("text-anchor", "start").text("(log scale)");
    const first = rows[0], late = rows.reduce((a, b) => b.lift < a.lift ? b : a);
    table("story", [["position in film", r => `${Math.round(100 * (r.level - 0.025))} to ${Math.round(100 * (r.level + 0.025))}%`],
    ["picked vs average", r => xm(r.lift)], ["95% interval", xci], ["shots", nfmt], exCol], rows);
    d3.select("#story-sub").html(`Shots from the start of the film make the trailer ${asOften(first.lift)} as average! A lot of trailers use the final shot, but generally later shots are not used as often.`);
}

// share of the model's picks that really made the trailer (it picks as many shots as the trailer used), one row
// per set of model inputs; random is the first bar, so the gap reads directly. Older data without "prec" falls
// back to the lift. Hovering a row says what that model sees.
const MODEL_ROWS = {
    random: ["random picks", "No model: picks shots at random, as many as the trailer used. The floor."],
    position_only: ["where in the film", "Only where the shot sits in the film: its position (0 to 100%), its act, and where it lines up with the plot synopsis."],
    length_only: ["shot length", "Only how long the shot lasts, in seconds."],
    clip_only: ["look of the shot", "Only what the shot looks like: a CLIP image embedding (ViT-B/32) of its three keyframes, cut to 64 PCA components. No hand-made features."],
    readable: ["tagged features", "Features a person can read: where in the film, shot length, how much the picture changes, shot size (close-up to wide), what's on screen (CLIP zero-shot tags like gun, kiss, night), and dialogue (words, pace, tone)."],
    full: ["everything", "Tagged features plus the look of the shot."],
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
    svg.append("text").attr("class", "lbl-2 axis-title").attr("x", lw - 10).attr("y", m.t - 12).attr("text-anchor", "end").text("model inputs");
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
    svg.append("text").attr("class", "lbl-2").attr("x", w - rPad).attr("y", H - 2).attr("text-anchor", "end")
        .text(hasPrec ? "share of picks that made the trailer" : "times as many hits as random picks");
    // table view
    table("models", [["model inputs", r => r.level], ["what it sees", r => (MODEL_ROWS[r.key] || ["", ""])[1]],
    [hasPrec ? "picks that made the trailer" : "vs random", r => fmt(r.v)]], all);
}

// glass-box model (EBM): odds of making the trailer as one feature changes, others held fixed
function ebm(curves, lift) {
    const box = d3.select("#ebm").html("");
    if (!curves) { d3.select("#ebm-card").style("display", "none"); return; }
    d3.select("#ebm-sub").text("Odds of making the trailer vs the average shot.");
    // shot length: cut the axis at 15 s, where 95% of shots are; past it the curve rests on a sliver of very long shots
    const CAP = { "shot length (s)": 15 };
    curves = curves.map(c => {
        const cap = CAP[c.name];
        if (!cap) return c;
        const keep = c.x.map((v, i) => i).filter(i => c.x[i] <= cap);
        return { ...c, x: [...keep.map(i => c.x[i]), cap], y: [...keep.map(i => c.y[i]), c.y[keep[keep.length - 1]]] };
    });

    const all = curves.flatMap(c => c.y);
    const Y = [Math.min(0.8, d3.min(all) / 1.12), Math.max(1.25, d3.max(all) * 1.12)];
    const ticks = [0.5, 0.75, 1, 1.5, 2, 3].filter(t => t >= Y[0] && t <= Y[1]);

    // detect actual column count of #ebm (3 on desktop, 2/1 on smaller screens)
    const cols = getComputedStyle(box.node()).gridTemplateColumns.split(" ").filter(Boolean).length || 3;

    curves.forEach((c, idx) => {
        const showY = idx % cols === 0;
        const cell = box.append("div").style("min-width", "0");
        cell.append("h3").text(c.name);

        const w = Math.max(160, Math.floor(cell.node().getBoundingClientRect().width) || 240);
        const H = 150;
        const m = { l: showY ? 44 : 8, r: 8, t: 10, b: 22 };

        const svg = cell.append("svg")
            .attr("viewBox", `0 0 ${w} ${H}`)
            .style("display", "block")
            .style("width", "100%")
            .style("height", "auto");

        const x = d3.scaleLinear(d3.extent(c.x), [m.l, w - m.r]);
        const y = d3.scaleLog(Y, [H - m.b, m.t]).clamp(true);

        ticks.forEach(t => svg.append("line")
            .attr("class", t === 1 ? "ref" : "gridline")
            .attr("x1", m.l).attr("x2", w - m.r)
            .attr("y1", y(t)).attr("y2", y(t)));

        const pts = c.x.map((v, i) => [v, c.y[i]]);

        const line = d3.line().x(d => x(d[0])).y(d => y(d[1])).curve(d3.curveStepAfter)(pts);
        const cid = "clip-" + c.name.replace(/\W/g, "");
        svg.append("clipPath").attr("id", cid + "-up").append("rect").attr("x", m.l).attr("y", m.t).attr("width", w - m.l - m.r).attr("height", Math.max(0, y(1) - m.t));
        svg.append("clipPath").attr("id", cid + "-dn").append("rect").attr("x", m.l).attr("y", y(1)).attr("width", w - m.l - m.r).attr("height", Math.max(0, H - m.b - y(1)));

        for (const [side, col] of [["up", "var(--pos)"], ["dn", "var(--neg)"]]) {
            svg.append("path").attr("fill", "none").attr("stroke", col).attr("stroke-width", 2).attr("clip-path", `url(#${cid}-${side})`).attr("d", line);
        }

        const xAxis = c.concept
            ? d3.axisBottom(x).tickValues(x.domain()).tickFormat((_, i) => i ? "more" : "less")
            : c.name === "position in film" ? (w < 220 ? d3.axisBottom(x).tickValues([0.25, 0.5, 0.75]) : d3.axisBottom(x).ticks(4)).tickFormat(d3.format(".0%"))   // as % like the chart beside it
            : d3.axisBottom(x).ticks(4);
        svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`).call(xAxis.tickSizeOuter(0));

        const yAxis = d3.axisLeft(y)
            .tickValues(ticks)
            .tickFormat(showY ? tick : () => "")
            .tickSize(showY ? 4 : 0);
        svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`).call(yAxis.tickSizeOuter(0));

        const hair = svg.append("line").attr("class", "xhair").attr("y1", m.t).attr("y2", H - m.b).style("display", "none");
        const dot = svg.append("circle").attr("r", 4).attr("fill", "var(--pos)").attr("stroke", "var(--surface)").attr("stroke-width", 2).style("display", "none");

        svg.append("rect").attr("class", "hit").attr("x", m.l).attr("width", w - m.l - m.r).attr("y", m.t).attr("height", H - m.t - m.b)
            .on("mousemove", ev => {
                const px = d3.pointer(ev)[0], v = x.invert(px), k = Math.max(0, d3.bisectRight(c.x, v) - 1);
                hair.style("display", null).attr("x1", px).attr("x2", px);
                dot.style("display", null).attr("cx", px).attr("cy", y(c.y[k])).attr("fill", c.y[k] >= 1 ? "var(--pos)" : "var(--neg)");
                showTip(ev, `<b>${times(c.y[k])}</b> odds, ${esc(c.name)}${c.concept ? "" : " " + d3.format(".3~g")(c.x[k])}`);
            })
            .on("mouseleave", () => { hideTip(); hair.style("display", "none"); dot.style("display", "none"); });
    });

    table("ebm", [["feature", r => r.name], ["value from", r => d3.format(".3~g")(r.x)], ["odds vs average", r => times(r.y)]],
        curves.flatMap(c => c.x.map((v, i) => ({ name: c.name, x: v, y: c.y[i] }))));
}

// what each decade chart measures, in plain words
const DECADE_EXPLAIN = {
    cuts: "How many times a minute the trailer cuts to a new shot.",
    fast: "Share of trailers that feature quick cuts.",
    ending: "How much of a typical trailer comes from the last quarter of the movie.",
    found: "How much our model matched trailer shots to the film. Most of the misses came from title cards, logos, or alternate takes.",
    music: "How much of the trailer has music playing.",
    dark: "Share of trailers with scary or angry music (judged by our model)",
    boom: "Share of trailers with at least one big \"BWOMP\" or \"swoosh\" you hear in all trailers these days.",
    orchestra: "Share of trailers where we hear a classic orchestra at some point (strings, brass, etc.)",
};

// one small chart per series, decades on x; a share reads as %, a count as a plain number
function decades(series) {
    const box = d3.select("#decades").html("");
    if (!series || !series.length) { d3.select("#decades-sec").style("display", "none"); return; }
    series.forEach(sr => {
        const cell = box.append("div");
        cell.append("h3").text(sr.label);
        if (DECADE_EXPLAIN[sr.key]) cell.append("p").attr("class", "explain").text(DECADE_EXPLAIN[sr.key]);
        const w = cell.node().clientWidth || 240, H = 150, m = { l: 38, r: 10, t: 8, b: 22 };
        const svg = cell.append("svg").attr("width", w).attr("height", H);
        const pts = sr.pts, fmt = sr.unit === "%" ? d3.format(".0%") : d3.format(".0f");
        const x = d3.scalePoint(pts.map(p => p.dec), [m.l, w - m.r]).padding(0.3);
        const y = d3.scaleLinear([0, d3.max(pts, p => p.hi) * 1.1], [H - m.b, m.t]).nice();
        y.ticks(4).forEach(t => svg.append("line").attr("class", "gridline").attr("x1", m.l).attr("x2", w - m.r).attr("y1", y(t)).attr("y2", y(t)));
        svg.append("path").attr("fill", "var(--band)").attr("d", d3.area().x(p => x(p.dec)).y0(p => y(p.lo)).y1(p => y(p.hi))(pts));
        svg.append("path").attr("fill", "none").attr("stroke", "var(--ink-2)").attr("stroke-width", 2).attr("d", d3.line().x(p => x(p.dec)).y(p => y(p.v))(pts));
        svg.selectAll("circle").data(pts).join("circle").attr("cx", p => x(p.dec)).attr("cy", p => y(p.v)).attr("r", 4)
            .attr("fill", "var(--ink-2)").attr("stroke", "var(--surface)").attr("stroke-width", 2);
        svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickFormat(d => `${String(d).slice(2)}s`).tickSizeOuter(0));
        svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickFormat(fmt).tickSizeOuter(0));
        svg.selectAll("rect.hit").data(pts).join("rect").attr("class", "hit").attr("x", p => x(p.dec) - x.step() / 2).attr("width", x.step())
            .attr("y", m.t).attr("height", H - m.t - m.b)
            .on("mousemove", (ev, p) => showTip(ev, `<b>${fmt(p.v)}</b> ${p.dec}s<br>${p.n} trailers`))
            .on("mouseleave", hideTip);
    });
    table("decades", [["", r => r.label], ...series[0].pts.map(p => [`${p.dec}s`, r => {
        const q = r.pts.find(z => z.dec === p.dec); return q ? (r.unit === "%" ? d3.format(".0%") : d3.format(".0f"))(q.v) : "";
    }])], series);
}

// ---- across genres: every genre with enough trailers against all trailers (a heatmap), then the shape of a trailer
// (what each tenth is doing, from the video model's 10 s judgments) and how much of its middle is conflict, by genre.
// One table for the section: a row per genre, with the shape's numbers in a note under it.
const pc = d3.format(".0%");
const signed = v => { const n = Math.round(100 * v); return `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}`; };
const binName = p => `${Math.round(100 * (p.x - 0.05))} to ${Math.round(100 * (p.x + 0.05))}% in`;
// the heatmap's neutral midpoint (and "could be chance"), and the share of the stack that is plain setup
const NEUTRAL = "color-mix(in oklab, var(--muted) 16%, var(--surface))";
const ROLES = [   // top to bottom in the stack and in its legend; conflict sits on the baseline, title cards hang from the top
    { key: "cards", name: "title cards", fill: "var(--c5)" },
    { key: "setup", name: "setup", fill: "color-mix(in oklab, var(--muted) 40%, var(--surface))" },
    { key: "montage", name: "montage", fill: "var(--c4)" },
    { key: "conflict", name: "conflict", fill: "var(--c3)" },
];
const clear = v => v.lo > 0 || v.hi < 0;

function genres(G) {
    const box = d3.select("#genres").html("");
    if (!G || !G.groups || !G.groups.length) { d3.select("#genres-sec").style("display", "none"); return; }
    d3.select("#genres-sub").text(`Every genre with ${G.min_n || 50} or more trailers. A film counts in each of its genres.`);
    heatmap(box.append("div").attr("class", "hm-cell"), G);
    const S = G.shape && G.shape.pts ? G.shape : null;   // older data had a list of ridgeline rows here
    if (S) { shapeStack(box.append("div"), S); middleBars(box.append("div"), S); }
    const byGenre = Object.fromEntries(G.groups.map(g => [g.genre, g]));
    const mid = S ? Object.fromEntries(S.middle.map(r => [r.genre, r])) : {};
    const rows = [{ genre: "all trailers", n: G.trailers, base: true }, ...G.groups];
    table("genres", [["", r => r.genre], ["trailers", r => d3.format(",")(r.n)],
    ...G.measures.map(m => [m.label, r => {
        if (r.base) return pc(m.all);
        const v = byGenre[r.genre].vals.find(z => z.key === m.key); return v ? `${pc(v.v)} (${signed(v.d)})` : "";
    }]),
    ...(S ? [["conflict in the middle", r => r.base ? pc(S.middle_all.v) : mid[r.genre] ? pc(mid[r.genre].v) : ""]] : [])], rows);
    if (S) d3.select("#genres-sec details.tbl").append("p").attr("class", "note").text("Each tenth of a trailer, start to end. "
        + ROLES.map(r => `${cap(r.name)}: ${S.pts.map(p => Math.round(100 * (p.role[r.key] || 0))).join(", ")}%.`).join(" "));
}

// genres down, traits across; a cell is how many points more (blue) or fewer (red) of the genre's trailers have the
// trait than all trailers, darker for bigger; a cell whose 95% interval crosses zero is neutral gray with a faded value
function heatmap(cell, G) {
    const M = G.measures, rows = G.groups, byKey = Object.fromEntries(M.map(m => [m.key, m]));
    cell.append("h3").text("more or fewer than all trailers, in points");
    cell.append("p").attr("class", "explain").text("Blue: more of a genre's trailers have it. Red: fewer. Gray: could be chance.");
    const w = cell.node().clientWidth || 600, labelW = labelsW(rows.map(g => g.genre), "lbl-2") + 10;
    // column names on one or two lines; when a line still doesn't fit its column, they stand upright
    const cw = (w - labelW) / M.length;
    const wrap = t => { const ws = t.split(" "); if (ws.length < 2 || labelsW([t], "lbl-2") < cw - 14) return [t]; const k = Math.ceil(ws.length / 2); return [ws.slice(0, k).join(" "), ws.slice(k).join(" ")]; };
    const upright = labelsW(M.flatMap(m => wrap(m.label)), "lbl-2") > cw - 6;
    const head = upright ? labelsW(M.map(m => m.label), "lbl-2") + 8 : 34, rh = w > 500 ? 30 : 26, H = head + rows.length * rh;
    const svg = cell.append("svg").attr("width", w).attr("height", H).attr("class", "hm");
    const x = d3.scaleBand(M.map(m => m.key), [labelW, w]), y = d3.scaleBand(rows.map(g => g.genre), [head, H]);
    const D = Math.max(0.1, d3.max(rows, g => d3.max(g.vals.filter(clear), v => Math.abs(v.d))) || 0);
    const strength = v => Math.min(1, Math.abs(v.d) / D);
    const fill = v => clear(v) ? `color-mix(in oklab, ${v.d > 0 ? "var(--pos)" : "var(--neg)"} ${Math.round(18 + 72 * strength(v))}%, ${NEUTRAL})` : NEUTRAL;
    M.forEach(m => {
        const t = svg.append("text").attr("class", "lbl-2");
        if (upright) t.attr("transform", `translate(${x(m.key) + x.bandwidth() / 2},${head - 6}) rotate(-90)`).attr("dy", "0.32em").text(m.label);
        else t.attr("text-anchor", "middle").selectAll("tspan").data(wrap(m.label)).join("tspan")
            .attr("x", x(m.key) + x.bandwidth() / 2).attr("y", (_, i, a) => head - 8 - (a.length - 1 - i) * 13).text(d => d);
    });
    const row = svg.selectAll("g.hm-row").data(rows).join("g").attr("class", "hm-row").attr("transform", g => `translate(0,${y(g.genre)})`);
    row.append("text").attr("class", "lbl-2").attr("x", labelW - 8).attr("y", rh / 2).attr("dy", "0.32em").attr("text-anchor", "end").text(g => g.genre);
    const c = row.selectAll("g.hm-c").data(g => g.vals.map(v => ({ ...v, g }))).join("g").attr("class", "hm-c")
        .attr("transform", v => `translate(${x(v.key)},0)`);
    c.append("rect").attr("x", 1).attr("y", 1).attr("width", x.bandwidth() - 2).attr("height", rh - 2).attr("rx", 3).style("fill", fill);
    c.append("text").attr("x", x.bandwidth() / 2).attr("y", rh / 2).attr("dy", "0.32em").attr("text-anchor", "middle")
        .attr("class", v => !clear(v) ? "hm-v faint" : strength(v) > 0.55 ? "hm-v strong" : "hm-v").text(v => signed(v.d));
    c.on("mousemove", function (ev, v) {
        svg.selectAll("g.hm-c").classed("on", false); d3.select(this).classed("on", true);
        showTip(ev, `<b>${esc(v.g.genre)}: ${esc(byKey[v.key].label)}</b><br>${pc(v.v)} of its trailers vs ${pc(byKey[v.key].all)} of all trailers`
            + ` (${signed(v.d)} points)<br>95% interval ${signed(v.lo)} to ${signed(v.hi)} points${clear(v) ? "" : ", could be chance"}<br>${d3.format(",")(v.g.n)} trailers`);
    }).on("mouseleave", function () { d3.select(this).classed("on", false); hideTip(); });
}

// what each tenth of a trailer is doing: one bar per tenth, start to end, split into the video model's jobs (100%)
function shapeStack(cell, S) {
    cell.append("h3").text("what each part of a trailer is doing");
    const end = S.pts[S.pts.length - 1], peak = d3.max(S.pts, p => p.role.conflict || 0);
    cell.append("p").attr("class", "explain").text(`A video model watched every 10 seconds of ${d3.format(",")(S.trailers)} trailers and said what that piece is doing. `
        + `Title cards fill ${pc(end.role.cards || 0)} of the last tenth, conflict peaks at ${pc(peak)} in the middle. Genres share this shape, except for how much conflict fills the middle.`);
    const lg = cell.append("div").attr("class", "legend");
    ROLES.forEach(r => { const it = lg.append("span"); it.append("i").style("background", r.fill); it.append("span").text(r.name); });
    const w = cell.node().clientWidth || 300, H = 170, m = { l: 34, r: 4, t: 4, b: 22 };
    const svg = cell.append("svg").attr("width", w).attr("height", H);
    const x = d3.scaleBand(S.pts.map(p => p.x), [m.l, w - m.r]).paddingInner(0.12), y = d3.scaleLinear([0, 1], [H - m.b, m.t]);
    const order = ROLES.slice().reverse();   // bottom to top
    const col = svg.selectAll("g.col").data(S.pts).join("g").attr("class", "col").attr("transform", p => `translate(${x(p.x)},0)`);
    col.each(function (p) {
        let acc = 0;
        order.forEach(r => {
            const v = p.role[r.key] || 0, y0 = y(acc), y1 = y(acc + v); acc += v;
            if (y0 - y1 > 0.5) d3.select(this).append("rect").attr("class", "seg").attr("y", y1).attr("height", y0 - y1).attr("width", x.bandwidth()).style("fill", r.fill);
        });
    });
    svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).tickValues([0, 0.5, 1]).tickFormat(pc).tickSizeOuter(0));
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`)
        .call(d3.axisBottom(x).tickValues([S.pts[0].x, end.x]).tickFormat(t => t === end.x ? "end" : "start").tickSizeOuter(0));
    col.append("rect").attr("class", "hit").attr("y", m.t).attr("height", H - m.t - m.b).attr("width", x.bandwidth())
        .on("mousemove", (ev, p) => {
            col.attr("opacity", q => q === p ? 1 : 0.45);
            showTip(ev, `<b>${binName(p)}</b><br>` + ROLES.map(r => `${r.name} ${pc(p.role[r.key] || 0)}`).join("<br>") + `<br>${d3.format(",")(p.n)} pieces`);
        })
        .on("mouseleave", () => { col.attr("opacity", 1); hideTip(); });
}

// conflict in the middle of the trailer (20 to 80% in), by genre: bars from zero with their 95% interval, all trailers as a line
function middleBars(cell, S) {
    const rows = S.middle, all = S.middle_all, top = rows[0], low = rows[rows.length - 1];
    cell.append("h3").text("conflict in the middle, by genre");
    cell.append("p").attr("class", "explain").text(`Share of the middle of the trailer (${pc(S.mid[0])} to ${pc(S.mid[1])} in) judged conflict. `
        + `${top.genre}: ${pc(top.v)}, ${low.genre}: ${pc(low.v)}.`);
    const labelW = labelsW(rows.map(r => r.genre), "lbl-2") + 10, rh = 18, m = { l: labelW, r: 34, t: 14, b: 22 };
    const w = cell.node().clientWidth || 300, H = rows.length * rh + m.t + m.b;
    const svg = cell.append("svg").attr("width", w).attr("height", H);
    const x = d3.scaleLinear([0, Math.ceil(20 * d3.max(rows, r => r.hi)) / 20], [m.l, w - m.r]), y = d3.scaleBand(rows.map(r => r.genre), [m.t, H - m.b]).padding(0.3);
    const ticks = x.ticks(w - m.l - m.r < 160 ? 2 : 4);
    ticks.forEach(t => svg.append("line").attr("class", "gridline").attr("x1", x(t)).attr("x2", x(t)).attr("y1", m.t).attr("y2", H - m.b));
    const row = svg.selectAll("g.mrow").data(rows).join("g").attr("class", "mrow");
    row.append("text").attr("class", "lbl-2").attr("x", m.l - 6).attr("y", r => y(r.genre) + y.bandwidth() / 2).attr("dy", "0.32em").attr("text-anchor", "end").text(r => r.genre);
    row.append("path").style("fill", "var(--c3)").attr("d", r => bar(x(0), x(r.v), y(r.genre), y.bandwidth()));
    row.append("line").attr("class", "fci").attr("x1", r => x(r.lo)).attr("x2", r => x(r.hi))
        .attr("y1", r => y(r.genre) + y.bandwidth() / 2).attr("y2", r => y(r.genre) + y.bandwidth() / 2);
    row.append("text").attr("class", "lbl-2").attr("x", w - 2).attr("y", r => y(r.genre) + y.bandwidth() / 2).attr("dy", "0.32em").attr("text-anchor", "end").text(r => pc(r.v));
    svg.append("line").attr("class", "ref").attr("x1", x(all.v)).attr("x2", x(all.v)).attr("y1", m.t - 4).attr("y2", H - m.b);
    svg.append("text").attr("class", "lbl-2").attr("x", x(all.v)).attr("y", m.t - 6).attr("text-anchor", "middle").text("all");
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickValues(ticks).tickFormat(pc).tickSizeOuter(0));
    svg.selectAll("rect.hit").data(rows).join("rect").attr("class", "hit").attr("x", 0).attr("width", w)
        .attr("y", r => y(r.genre) - y.step() * y.paddingInner() / 2).attr("height", y.step())
        .on("mousemove", (ev, r) => {
            row.attr("opacity", q => q === r ? 1 : 0.45);
            showTip(ev, `<b>${esc(r.genre)}</b>: ${pc(r.v)} of the middle is conflict vs ${pc(all.v)} for all trailers<br>95% interval ${pc(r.lo)} to ${pc(r.hi)}<br>${d3.format(",")(r.n)} trailers`);
        })
        .on("mouseleave", () => { row.attr("opacity", 1); hideTip(); });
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
        const labelW = Math.min(130, labelsW(rows.map(r => r.name), "lbl-2") + 10), rh = 18, m = { l: labelW, r: 34, t: 4, b: 22 };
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
const STAR_LABEL = { "lead actor on screen": "lead actor", "a top-3 billed actor on screen": "top-3 billed actor", "anyone on screen": "any actor" };
function stars(S) {
    if (!S || !S.rows || !S.rows.length) { d3.select("#stars-sec").style("display", "none"); return; }
    const rows = S.rows.map(r => ({ ...r, level: STAR_LABEL[r.level] || r.level, lift: r.ratio }));
    const pct = d3.format(".2%"), films = `${d3.format(",")(S.films)} films with actor tags`;
    const side = r => r.lift > 1.02 ? "var(--pos)" : r.lift < 0.98 ? "var(--neg)" : "var(--muted)";
    dotPlot("stars", rows, 150, {
        val: xm, color: side, tick: t => t === 1 ? "same" : xm(t),
        tip: r => `<b>${esc(r.level)}</b> on screen: picked ${pct(r.rate_with)} of the time vs ${pct(r.rate_without)} without<br>${films}`,
        cols: [["", r => r.level], ["picked with", r => pct(r.rate_with)], ["picked without", r => pct(r.rate_without)], ["with vs without", r => xm(r.lift)]],
    });
    d3.select("#stars-sec details.tbl").append("p").attr("class", "note").text("Telling the model who is on screen didn't improve its picks.");
    const lead = rows[0];
    d3.select("#stars-sub").text(`Not really. ${cap(lead.level)}: ${asOften(lead.lift)}. ${films}.`);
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
        for (const k of ["scale", "length", "dialogue"]) { dotPlot(k, D[k]); sub(k + "-sub", D[k]); }
        if (D.dialogue_films) { const el = d3.select("#dialogue-sub"); el.text(`${el.text()} ${D.dialogue_films} films with subtitles.`); }
        dotPlot("content", D.content, 120);
        d3.select("#content-sub").text("");
        stars(D.stars);
        decades(D.decades);
        genres(D.genres);
        spoilers(D.spoilers);
    };
    draw();
    let t; addEventListener("resize", () => { clearTimeout(t); t = setTimeout(draw, 150); });
});