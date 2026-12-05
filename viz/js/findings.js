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

// share of the model's picks that really made the trailer (it picks as many shots as the trailer used);
// random is the first bar, so the gap reads directly. Older data without "prec" falls back to the lift.
function models(rows, best) {
    const hasPrec = rows.every(r => r.prec != null);
    const all = rows.map(r => ({ level: label(r.name), v: hasPrec ? r.prec : r.lift, lift: r.lift }));
    if (best && !hasPrec) all.push({ level: `tuned (${best.name})`, v: best.lift, lift: best.lift });
    const fmt = hasPrec ? d3.format(".0%") : timesN;
    const el = document.getElementById("models");
    const w = Math.max(320, Math.floor(el.getBoundingClientRect().width) || width("models"));
    const rh = 30, lw = 130, rPad = 56, m = { t: hasPrec ? 24 : 6, b: 42 }, H = all.length * rh + m.t + m.b;
    const svg = d3.select(el)
        .attr("viewBox", `0 0 ${w} ${H}`)
        .attr("width", null)
        .attr("height", null);
    svg.selectAll("*").remove();
    // precision: reach 25% so the published reference line fits
    const x = d3.scaleLinear([0, Math.max(d3.max(all, r => r.v) * 1.15, hasPrec ? 0.25 : 0)], [lw, w - rPad]).nice();
    // published exact-match results on other datasets (SSMP, BEAT, MMSC: 16 to 24%), shown as one line at their middle, 20%: a reference, not one of our bars
    if (hasPrec) {
        const PUB = 0.20;
        const pub = svg.append("g").attr("class", "pub")
            .on("mousemove", ev => showTip(ev, "Other published models get 16 to 24% exact match, about 20% in the middle (SSMP, BEAT, MMSC, 2025 to 2026).<br>They use more comprehensive data (full video, not three stills per shot) and bigger models, on different films, so it's a reference, not a head-to-head."))
            .on("mouseleave", hideTip);
        pub.append("line").attr("class", "pub-tick")
            .attr("x1", x(PUB)).attr("x2", x(PUB)).attr("y1", m.t - 4).attr("y2", H - m.b);
        pub.append("rect").attr("fill", "transparent")   // wider hover target than the 1.5 px line
            .attr("x", x(PUB) - 6).attr("width", 12).attr("y", m.t - 18).attr("height", H - m.b - m.t + 18);
        const lab = pub.append("text").attr("class", "lbl-2").attr("y", m.t - 9).attr("text-anchor", "middle")
            .attr("x", x(PUB)).text("other models (more data, bigger models): about 20%");
        const tw = lab.node().getComputedTextLength();
        lab.attr("x", Math.min(x(PUB), w - 2 - tw / 2));
    }
    x.ticks(4).forEach(t => svg.append("line")
        .attr("class", "gridline")
        .attr("x1", x(t)).attr("x2", x(t))
        .attr("y1", m.t).attr("y2", H - m.b));

    const g = svg.selectAll("g.row").data(all).join("g")
        .attr("transform", (_, i) => `translate(0,${m.t + i * rh + rh / 2})`);
    g.append("text").attr("class", "lbl").attr("x", lw - 10).attr("dy", "0.32em").attr("text-anchor", "end").text(r => r.level);
    g.append("path").attr("d", r => bar(x(0), x(r.v), -10, 20)).attr("fill", "var(--pos)")   // 20 px thick, centered on its label
        .attr("opacity", (_, i) => i === 0 ? 0.35 : 1);
    g.append("text").attr("class", "lbl-2").attr("x", r => x(r.v) + 6).attr("dy", "0.32em").text(r => fmt(r.v));
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b + 4})`)
        .call(d3.axisBottom(x).ticks(4).tickFormat(hasPrec ? d3.format(".0%") : d3.format("d")).tickSizeOuter(0));
    svg.append("text").attr("class", "lbl-2").attr("x", w - rPad).attr("y", H - 2).attr("text-anchor", "end")
        .text(hasPrec ? "share of picks that made the trailer" : "times as many hits as random picks");
}
const label = n => ({
    random: "random", position_only: "where in the film", length_only: "shot length",
    clip_only: "look of the shot", readable: "tagged features", full: "everything"
}[n] || n);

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
    shape: "Share of 10 s pieces a video model judged as conflict, from the trailer's start to its end. One row per decade.",
    music: "How much of the trailer has music playing.",
    dark: "Share of trailers with scary or angry music (judged by our model)",
    boom: "Share of trailers with at least one big \"BWOMP\" or \"swoosh\" you hear in all trailers these days.",
    orchestra: "Share of trailers where we hear a classic orchestra at some point (strings, brass, etc.)",
};

// one small chart per series, decades on x; a share reads as %, a count as a plain number. The shape of a trailer
// (kind "arc") is a ridgeline instead, one row per decade.
function decades(series) {
    const box = d3.select("#decades").html("");
    if (!series || !series.length) { d3.select("#decades-sec").style("display", "none"); return; }
    series.forEach(sr => {
        const cell = box.append("div");
        cell.append("h3").text(sr.label);
        if (DECADE_EXPLAIN[sr.key]) cell.append("p").attr("class", "explain").text(DECADE_EXPLAIN[sr.key]);
        if (sr.kind === "arc") { ridges(cell, sr.rows, { step: 18, labelW: 38 }); return; }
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
    const lines = series.filter(sr => sr.pts);
    table("decades", [["", r => r.label], ...lines[0].pts.map(p => [`${p.dec}s`, r => {
        const q = r.pts.find(z => z.dec === p.dec); return q ? (r.unit === "%" ? d3.format(".0%") : d3.format(".0f"))(q.v) : "";
    }])], lines);
    const arc = series.find(sr => sr.kind === "arc");
    if (arc) arcTable("decades", arc.rows, "shape of a trailer, by decade");
}

// ---- the shape of a trailer (video model's craft judgments, one per 10 s piece) ----
const pc = d3.format(".0%");
const binName = p => `${Math.round(100 * (p.x - 0.05))} to ${Math.round(100 * (p.x + 0.05))}% in`;
const conflict = p => p.role.conflict || 0;
const cards = p => p.role.cards || 0;
const tenseDark = p => (p.picture.tense || 0) + (p.picture.dark || 0);
// a ridgeline: one row per group, the area is the share of pieces judged conflict along the trailer (same height
// scale in every chart), the peak written on the right; hovering a row gives that point's full breakdown
const ARC_AMP = 26;   // px for 25%
function ridges(cell, rows, o) {
    const step = o.step, max = Math.max(0.25, d3.max(rows, r => d3.max(r.pts, conflict)));
    const m = { l: o.labelW, r: 34, t: Math.max(12, ARC_AMP * max / 0.25 - step + 12), b: 22 };
    const w = cell.node().clientWidth || 240, H = m.t + rows.length * step + m.b;
    const svg = cell.append("svg").attr("width", w).attr("height", H).attr("class", "ridges");
    const x = d3.scaleLinear([0, 1], [m.l, w - m.r]), h = d3.scaleLinear([0, 0.25], [0, ARC_AMP]);
    const base = i => m.t + (i + 1) * step;
    svg.append("text").attr("class", "lbl-2").attr("x", w - 2).attr("y", m.t - 6).attr("text-anchor", "end").text("peak");
    rows.forEach((r, i) => {
        const g = svg.append("g").attr("class", "ridge");
        g.append("line").attr("class", "gridline").attr("x1", m.l).attr("x2", w - m.r).attr("y1", base(i)).attr("y2", base(i));
        g.append("path").attr("class", "ridge-area")
            .attr("d", d3.area().x(p => x(p.x)).y0(base(i)).y1(p => base(i) - h(conflict(p))).curve(d3.curveMonotoneX)(r.pts));
        g.append("path").attr("class", "ridge-line")
            .attr("d", d3.line().x(p => x(p.x)).y(p => base(i) - h(conflict(p))).curve(d3.curveMonotoneX)(r.pts));
        g.append("text").attr("class", "lbl-2").attr("x", m.l - 6).attr("y", base(i)).attr("dy", "-0.2em").attr("text-anchor", "end").text(r.name);
        g.append("text").attr("class", "lbl-2").attr("x", w - 2).attr("y", base(i)).attr("dy", "-0.2em").attr("text-anchor", "end").text(pc(d3.max(r.pts, conflict)));
    });
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`)
        .call(d3.axisBottom(x).tickValues([0, 0.5, 1]).tickFormat(t => t === 0 ? "start" : t === 1 ? "end" : "middle").tickSizeOuter(0));
    const dot = svg.append("circle").attr("r", 3.5).attr("fill", "var(--pos)").attr("stroke", "var(--surface)").attr("stroke-width", 1.5).style("display", "none");
    svg.selectAll("rect.hit").data(rows).join("rect").attr("class", "hit").attr("x", m.l).attr("width", w - m.l - m.r)
        .attr("y", (_, i) => base(i) - step).attr("height", step)
        .on("mousemove", (ev, r) => {
            const i = rows.indexOf(r), k = Math.max(0, Math.min(r.pts.length - 1, Math.floor(x.invert(d3.pointer(ev)[0]) * r.pts.length))), p = r.pts[k];
            dot.style("display", null).attr("cx", x(p.x)).attr("cy", base(i) - h(conflict(p)));
            showTip(ev, `<b>${esc(r.name)}, ${binName(p)}</b><br>conflict ${pc(conflict(p))}, setup ${pc(p.role.setup || 0)}, title and cards ${pc(cards(p))}`
                + `<br>music: tense ${pc(p.music.tense || 0)}, epic ${pc(p.music.epic || 0)}<br>picture: tense or dark ${pc(tenseDark(p))}`
                + `<br>${d3.format(",")(p.n)} pieces from ${d3.format(",")(r.n)} trailers`);
        })
        .on("mouseleave", () => { dot.style("display", "none"); hideTip(); });
}
// its table: one row per point of the trailer, conflict for each group; the first group also gets its other judgments
function arcTable(id, rows, name) {
    const first = rows[0], more = rows.length > 1 && first.name === "all trailers";
    table(id, [["point in trailer", k => binName(first.pts[k])],
    ...rows.map(r => [`conflict: ${r.name}`, k => pc(conflict(r.pts[k]))]),
    ...(more ? [["all: title and cards", k => pc(cards(first.pts[k]))], ["all: epic music", k => pc(first.pts[k].music.epic || 0)],
    ["all: tense or dark picture", k => pc(tenseDark(first.pts[k]))]] : [])], first.pts.map((_, k) => k), name);
}

// ---- across genres: three genres against all trailers, one chart each, plus the shape of a trailer by genre ----
// Each bar is how many percentage points more (right) or fewer (left) of the genre's trailers have a trait than
// all trailers, with its 95% interval; grey when the interval crosses zero. Same measures, order and scale in
// every chart, so a row compares across them; hovering a row lights it up in all three.
const GENRE_EXPLAIN = {
    Horror: "Darker and quieter: more intense, more action, more dark music, less talk.",
    Action: "Faster and louder: more fast cuts, more booms and whooshes, more dark music.",
    Comedy: "The opposite: lighter, more talk, less action, fewer shots from late in the film.",
    shape: "Share of 10 s pieces a video model judged as conflict, from the trailer's start to its end. One row per genre.",
};
const signed = v => { const n = Math.round(100 * v); return `${n > 0 ? "+" : n < 0 ? "\u2212" : ""}${Math.abs(n)}`; };
function genres(G) {
    const box = d3.select("#genres").html("");
    if (!G || !G.groups || !G.groups.length) { d3.select("#genres-sec").style("display", "none"); return; }
    const M = G.measures, byKey = Object.fromEntries(M.map(mm => [mm.key, mm]));
    const D = Math.ceil(10 * d3.max(G.groups, g => d3.max(g.vals, v => Math.max(Math.abs(v.lo), Math.abs(v.hi))))) / 10;
    const side = v => v.lo > 0 ? "var(--pos)" : v.hi < 0 ? "var(--neg)" : "var(--muted)";
    const light = k => box.selectAll(".frow").attr("opacity", v => !k || v.key === k ? 1 : 0.3);
    const labelW = Math.min(150, labelsW(M.map(mm => mm.label), "lbl-2") + 10);
    G.groups.forEach(gr => {
        const cell = box.append("div");
        cell.append("h3").text(`${gr.genre} trailers`);
        if (GENRE_EXPLAIN[gr.genre]) cell.append("p").attr("class", "explain").text(GENRE_EXPLAIN[gr.genre]);
        const rh = 16, m = { l: labelW, r: 30, t: 4, b: 22 };
        const w = cell.node().clientWidth || 240, H = M.length * rh + m.t + m.b;
        const svg = cell.append("svg").attr("width", w).attr("height", H);
        const x = d3.scaleLinear([-D, D], [m.l, w - m.r]);
        const tstep = w - m.l - m.r < 150 ? 0.4 : 0.2, ticks = [-0.4, -0.2, 0, 0.2, 0.4].filter(t => Math.abs(t) <= D && Math.abs(t / tstep - Math.round(t / tstep)) < 1e-9);
        ticks.forEach(t => svg.append("line").attr("class", t === 0 ? "ref" : "gridline").attr("x1", x(t)).attr("x2", x(t)).attr("y1", m.t).attr("y2", H - m.b));
        const y = d3.scaleBand(M.map(mm => mm.key), [m.t, H - m.b]).padding(0.3);
        const row = svg.selectAll("g.frow").data(gr.vals).join("g").attr("class", "frow");
        row.append("text").attr("class", "lbl-2").attr("x", m.l - 6).attr("y", v => y(v.key) + y.bandwidth() / 2).attr("dy", "0.32em")
            .attr("text-anchor", "end").text(v => byKey[v.key].label);
        row.append("path").attr("fill", side).attr("d", v => bar(x(0), x(v.d), y(v.key), y.bandwidth()));
        row.append("line").attr("class", "fci").attr("x1", v => x(v.lo)).attr("x2", v => x(v.hi))
            .attr("y1", v => y(v.key) + y.bandwidth() / 2).attr("y2", v => y(v.key) + y.bandwidth() / 2);
        row.append("text").attr("class", "lbl-2").attr("x", w - 2).attr("y", v => y(v.key) + y.bandwidth() / 2).attr("dy", "0.32em")
            .attr("text-anchor", "end").text(v => signed(v.d));
        svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`)
            .call(d3.axisBottom(x).tickValues(ticks).tickFormat(t => t === 0 ? "all" : signed(t)).tickSizeOuter(0));
        svg.selectAll("rect.hit").data(gr.vals).join("rect").attr("class", "hit").attr("x", 0).attr("width", w)
            .attr("y", v => y(v.key) - y.step() * y.paddingInner() / 2).attr("height", y.step())
            .on("mousemove", (ev, v) => {
                light(v.key);
                showTip(ev, `<b>${esc(gr.genre)}: ${esc(byKey[v.key].label)}</b><br>${pc(v.v)} of its trailers vs ${pc(byKey[v.key].all)} of all trailers`
                    + ` (${signed(v.d)} points)<br>95% interval ${signed(v.lo)} to ${signed(v.hi)} points<br>${d3.format(",")(gr.n)} trailers`);
            })
            .on("mouseleave", () => { light(null); hideTip(); });
    });
    if (G.shape) {
        const cell = box.append("div");
        cell.append("h3").text("the shape of a trailer");
        cell.append("p").attr("class", "explain").text(GENRE_EXPLAIN.shape);
        ridges(cell, G.shape, { step: 26, labelW: Math.min(90, labelsW(G.shape.map(r => r.name), "lbl-2") + 10) });
    }
    table("genres", [["", r => r.label], ["all trailers", r => pc(r.all)],
    ...G.groups.map(gr => [gr.genre, r => { const v = gr.vals.find(z => z.key === r.key); return v ? `${pc(v.v)} (${signed(v.d)})` : ""; }])], M);
    if (G.shape) arcTable("genres", G.shape, "shape of a trailer, by genre");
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
        if (D.heldout && D.heldout.models) models(D.heldout.models);
        else if (D.models) models(D.models, D.best_model);
        if (D.heldout) {
            d3.select("#models-sub").text(`For each film, the model picks the same number of shots as the real trailer. We then test it on ${D.heldout.test_films} films to see how many it got right.`);
            d3.select("#heldout-sub").text(``);
        }
        ebm(D.ebm, D.ebm_lift);
        story(D.story);
        if (D.depth) d3.select("#depth-sub").text(``);
        for (const k of ["scale", "length", "dialogue"]) { dotPlot(k, D[k]); sub(k + "-sub", D[k]); }
        if (D.dialogue_films) { const el = d3.select("#dialogue-sub"); el.text(`${el.text()} ${D.dialogue_films} films with subtitles.`); }
        dotPlot("content", D.content, 120);
        d3.select("#content-sub").text("");
        stars(D.stars);
        // the shape-of-a-trailer ridgeline sits apart in the data (decades_arc) and goes back in at its slot
        const arc = D.decades_arc, dec = (D.decades || []).slice();
        if (arc) dec.splice(Math.min(arc.at, dec.length), 0, arc);
        decades(dec);
        genres(D.genres);
        spoilers(D.spoilers);
    };
    draw();
    let t; addEventListener("resize", () => { clearTimeout(t); t = setTimeout(draw, 150); });
});