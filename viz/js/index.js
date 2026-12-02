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
const times = l => `${fmtL(l)}×`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// every chart gets a table twin under it (collapsed): the same numbers without hovering
function table(id, cols, rows) {
    const card = d3.select(document.getElementById(id).closest(".card"));
    card.select("details.tbl").remove();
    const d = card.append("details").attr("class", "tbl");
    d.append("summary").text("Table");
    const t = d.append("div").attr("class", "tbl-wrap").append("table");
    t.append("thead").append("tr").selectAll("th").data(cols).join("th").text(c => c[0]);
    t.append("tbody").selectAll("tr").data(rows).join("tr").selectAll("td").data(r => cols.map(c => [c[1](r), c[2]])).join("td")
        .each(function ([v, html]) { if (html) this.innerHTML = v; else this.textContent = v; });
}
const ci = r => r.lo != null ? `${fmtL(r.lo)} to ${fmtL(r.hi)}` : "";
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

// a horizontal bar from x0 (the baseline, square) to x1 (the data end, rounded 4px)
function bar(x0, x1, y, h) {
    const w = x1 - x0, r = Math.min(4, Math.abs(w) / 2, h / 2);
    if (Math.abs(w) < 1) return `M${x0},${y}h1v${h}h-1Z`;
    return `M${x0},${y}H${x1 - r}Q${x1},${y} ${x1},${y + r}V${y + h - r}Q${x1},${y + h} ${x1 - r},${y + h}H${x0}Z`;
}

function dotPlot(id, rows, labelW = 150) {
    const w = width(id), rh = 26, m = { t: 6, b: 26 }, H = rows.length * rh + m.t + m.b;
    const svg = d3.select("#" + id).attr("width", w).attr("height", H);
    svg.selectAll("*").remove();
    const x = d3.scaleLog(LIFT, [labelW, w - 50]).clamp(true);
    TICKS.forEach(t => svg.append("line").attr("class", t === 1 ? "ref" : "gridline").attr("x1", x(t)).attr("x2", x(t)).attr("y1", m.t).attr("y2", H - m.b));
    const g = svg.selectAll("g.row").data(rows).join("g").attr("transform", (_, i) => `translate(0,${m.t + i * rh + rh / 2})`);
    g.append("text").attr("class", "lbl").attr("x", labelW - 10).attr("dy", "0.32em").attr("text-anchor", "end").text(r => r.level);
    g.append("line").attr("class", "ci").attr("x1", r => x(r.lo)).attr("x2", r => x(r.hi));
    g.append("circle").attr("cx", r => x(r.lift)).attr("r", 5.5).attr("fill", r => color(r.lift, r.lo, r.hi)).attr("stroke", "var(--surface)").attr("stroke-width", 2);
    g.append("text").attr("class", "lbl-2").attr("x", r => Math.max(x(r.hi), x(r.lift) + 6) + 8).attr("dy", "0.32em").text(r => times(r.lift));
    g.append("rect").attr("class", "hit").attr("x", 0).attr("y", -rh / 2).attr("width", w).attr("height", rh)
        .classed("has-ex", r => r.ex && r.ex.length)
        .on("mousemove", (ev, r) => showTip(ev, `<b>${times(r.lift)}</b> ${esc(r.level)}<br>95% interval ${fmtL(r.lo)} to ${fmtL(r.hi)}<br>${d3.format(",")(r.n)} shots`))
        .on("mouseleave", hideTip)
        .on("click", (ev, r) => showEx(id, r.level, r.ex));
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b + 4})`)
        .call(d3.axisBottom(x).tickValues(TICKS).tickFormat(t => `${t}×`).tickSizeOuter(0));
    table(id, [["", r => r.level], ["picked vs average", r => times(r.lift)], ["95% interval", ci], ["shots", nfmt], exCol], rows);
}

// quote only clear effects: the strongest above 1x and the strongest below
function sub(id, rows) {
    const up = rows.filter(r => r.lo > 1), down = rows.filter(r => r.hi < 1);
    const parts = [];
    if (up.length) { const r = up.reduce((a, b) => b.lift > a.lift ? b : a); parts.push(`${cap(r.level)}: ${times(r.lift)}.`); }
    if (down.length) { const r = down.reduce((a, b) => b.lift < a.lift ? b : a); parts.push(`${cap(r.level)}: ${times(r.lift)}.`); }
    d3.select("#" + id).text(parts.length ? parts.join(" ") : "No clear difference: every interval crosses 1×.");
}
const cap = s => s[0].toUpperCase() + s.slice(1);

function story(rows) {
    const w = width("story"), H = 195, m = { l: 46, r: 16, t: 10, b: 38 };
    const svg = d3.select("#story").attr("width", w).attr("height", H);
    svg.selectAll("*").remove();
    const x = d3.scaleLinear([0, 1], [m.l, w - m.r]);
    const loMin = Math.min(0.45, d3.min(rows, r => r.lo) * 0.92);
    const hiMax = Math.max(2.2, d3.max(rows, r => r.hi) * 1.08);
    const y = d3.scaleLog([0.4, 2.5], [H - m.b, m.t]).clamp(true);
    const storyTicks = [0.5, 1, 1.5, 2, 2.5];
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
        .on("mousemove", (ev, r) => showTip(ev, `<b>${times(r.lift)}</b> ${Math.round(100 * (r.level - 0.025))} to ${Math.round(100 * (r.level + 0.025))}% into the film<br>95% interval ${fmtL(r.lo)} to ${fmtL(r.hi)}`))
        .on("mouseleave", hideTip)
        .on("click", (ev, r) => showEx("story", `${Math.round(100 * (r.level - 0.025))} to ${Math.round(100 * (r.level + 0.025))}% into the film`, r.ex));
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(10).tickFormat(d3.format(".0%")).tickSizeOuter(0));
    svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).tickValues(TICKS).tickFormat(t => `${t}×`).tickSizeOuter(0));
    svg.append("text").attr("class", "lbl-2").attr("x", w - m.r).attr("y", H - 3).attr("text-anchor", "end").text("position in the film");
    svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).tickValues(storyTicks).tickFormat(t => `${t}×`).tickSizeOuter(0));
    svg.append("text").attr("class", "lbl-2").attr("x", m.l + 6).attr("y", m.t).attr("text-anchor", "start").text("(log scale)");
    const first = rows[0], late = rows.reduce((a, b) => b.lift < a.lift ? b : a);
    table("story", [["position in film", r => `${Math.round(100 * (r.level - 0.025))} to ${Math.round(100 * (r.level + 0.025))}%`],
    ["picked vs average", r => times(r.lift)], ["95% interval", ci], ["shots", nfmt], exCol], rows);
    d3.select("#story-sub").text(`Start of the film: ${times(first.lift)}. Around ${Math.round(100 * late.level)}%: ${times(late.lift)}.`);
}

function models(rows, best) {
    const all = rows.map(r => ({ level: label(r.name), lift: r.lift }));
    if (best) all.push({ level: `tuned (${best.name})`, lift: best.lift });
    const w = width("models"), rh = 26, lw = 260, m = { t: 6, b: 26 }, H = all.length * rh + m.t + m.b;
    const svg = d3.select("#models").attr("width", w).attr("height", H);
    svg.selectAll("*").remove();
    const x = d3.scaleLinear([0, Math.max(4, d3.max(all, r => r.lift) * 1.1)], [lw, w - 60]);
    x.ticks(5).forEach(t => svg.append("line").attr("class", t === 1 ? "ref" : "gridline").attr("x1", x(t)).attr("x2", x(t)).attr("y1", m.t).attr("y2", H - m.b));
    const g = svg.selectAll("g.row").data(all).join("g").attr("transform", (_, i) => `translate(0,${m.t + i * rh + rh / 2})`);
    g.append("text").attr("class", "lbl").attr("x", lw - 10).attr("dy", "0.32em").attr("text-anchor", "end").text(r => r.level);
    g.append("path").attr("d", r => bar(x(0), x(r.lift), -7, 14)).attr("fill", "var(--pos)")
        .attr("opacity", (_, i) => i === 0 ? 0.35 : 1);
    g.append("text").attr("class", "lbl-2").attr("x", r => x(r.lift) + 6).attr("dy", "0.32em").text(r => times(r.lift));
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b + 4})`).call(d3.axisBottom(x).ticks(5).tickFormat(t => `${t}×`).tickSizeOuter(0));
    table("models", [["model", r => r.level], ["precision vs random", r => times(r.lift)]], all);
}
const label = n => ({
    random: "random", position_only: "where in the film", length_only: "shot length",
    clip_only: "look of the shot", readable: "tagged features", full: "everything"
}[n] || n);

// glass-box model (EBM): odds of making the trailer as one feature changes, others held fixed
function ebm(curves, lift) {
    const box = d3.select("#ebm").html("");
    if (!curves) { d3.select("#ebm-card").style("display", "none"); return; }
    d3.select("#ebm-sub").text("Odds of making the trailer vs the average shot. Band: model uncertainty. Grey: where the shots are.");
    // one y range for every panel, from the data, so nothing is clipped and panels compare
    const all = curves.flatMap(c => c.y), Y = [Math.min(0.8, d3.min(all) / 1.08), Math.max(1.25, d3.max(all) * 1.08)];
    const ticks = [0.25, 0.4, 0.5, 0.6, 0.8, 1, 1.25, 1.6, 2, 2.5, 3, 4].filter(t => t >= Y[0] && t <= Y[1]);
    curves.forEach(c => {
        const cell = box.append("div");
        cell.append("h3").text(c.name);
        const w = cell.node().clientWidth || 260, H = 150, m = { l: 34, r: 8, t: 6, b: 22 };
        const svg = cell.append("svg").attr("width", w).attr("height", H);
        const x = d3.scaleLinear(d3.extent(c.x), [m.l, w - m.r]), y = d3.scaleLog(Y, [H - m.b, m.t]).clamp(true);
        ticks.forEach(t => svg.append("line").attr("class", t === 1 ? "ref" : "gridline").attr("x1", m.l).attr("x2", w - m.r).attr("y1", y(t)).attr("y2", y(t)));
        const pts = c.x.map((v, i) => [v, c.y[i]]);
        // a curve is only as good as its support: shots per bin as a strip along the bottom, and the
        // spread over the model's bags as a band
        if (c.n) {  // data density (shots per unit of the feature): the EBM's bins hold equal counts, so narrow bins = dense data
            const xs = [...c.x, x.domain()[1]], dens = c.n.map((n, i) => n / Math.max(1e-9, xs[i + 1] - xs[i]));
            const dMax = d3.quantile([...dens].sort(d3.ascending), 0.95) || 1;
            svg.append("g").selectAll("rect").data(dens).join("rect").attr("fill", "var(--axis)")
                .attr("x", (_, i) => x(xs[i])).attr("width", (_, i) => Math.max(0.5, x(xs[i + 1]) - x(xs[i])))
                .attr("y", v => H - m.b - 12 * Math.min(1, v / dMax)).attr("height", v => 12 * Math.min(1, v / dMax));
        }
        if (c.lo) svg.append("path").attr("fill", "var(--band)")
            .attr("d", d3.area().x(d => x(d[0])).y0(d => y(d[1])).y1(d => y(d[2])).curve(d3.curveStepAfter)(c.x.map((v, i) => [v, c.lo[i], c.hi[i]])));
        // the curve takes the page legend's colors: blue where it's above 1x, red below
        const line = d3.line().x(d => x(d[0])).y(d => y(d[1])).curve(d3.curveStepAfter)(pts), cid = "clip-" + c.name.replace(/\W/g, "");
        svg.append("clipPath").attr("id", cid + "-up").append("rect").attr("x", 0).attr("y", 0).attr("width", w).attr("height", y(1));
        svg.append("clipPath").attr("id", cid + "-dn").append("rect").attr("x", 0).attr("y", y(1)).attr("width", w).attr("height", H);
        for (const [side, col] of [["up", "var(--pos)"], ["dn", "var(--neg)"]])
            svg.append("path").attr("fill", "none").attr("stroke", col).attr("stroke-width", 2).attr("clip-path", `url(#${cid}-${side})`).attr("d", line);
        // concept scores are raw CLIP similarities with no unit: show the ends as less and more
        const xAxis = c.concept ? d3.axisBottom(x).tickValues(x.domain()).tickFormat((_, i) => i ? "more" : "less") : d3.axisBottom(x).ticks(4);
        svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`).call(xAxis.tickSizeOuter(0));
        svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).tickValues(ticks).tickFormat(t => `${t}×`).tickSizeOuter(0));
        const hair = svg.append("line").attr("class", "xhair").attr("y1", m.t).attr("y2", H - m.b).style("display", "none");
        const dot = svg.append("circle").attr("r", 4).attr("fill", "var(--pos)").attr("stroke", "var(--surface)").attr("stroke-width", 2).style("display", "none");
        svg.append("rect").attr("class", "hit").attr("x", m.l).attr("width", w - m.l - m.r).attr("y", m.t).attr("height", H - m.t - m.b)
            .on("mousemove", ev => {
                const px = d3.pointer(ev)[0], v = x.invert(px), k = Math.max(0, d3.bisectRight(c.x, v) - 1);
                hair.style("display", null).attr("x1", px).attr("x2", px);
                dot.style("display", null).attr("cx", px).attr("cy", y(c.y[k])).attr("fill", c.y[k] >= 1 ? "var(--pos)" : "var(--neg)");
                showTip(ev, `<b>${times(c.y[k])}</b> ${esc(c.name)}${c.concept ? "" : " " + d3.format(".3~g")(c.x[k])}` +
                    (c.lo ? `<br>band ${fmtL(c.lo[k])} to ${fmtL(c.hi[k])}` : "") + (c.n ? `<br>${d3.format(",")(c.n[k])} shots` : ""));
            })
            .on("mouseleave", () => { hideTip(); hair.style("display", "none"); dot.style("display", "none"); });
    });
    table("ebm", [["feature", r => r.name], ["value from", r => d3.format(".3~g")(r.x)], ["odds vs average", r => times(r.y)],
    ["band", r => r.lo != null ? `${fmtL(r.lo)} to ${fmtL(r.hi)}` : ""], ["shots", r => r.n != null ? d3.format(",")(r.n) : ""]],
        curves.flatMap(c => c.x.map((v, i) => ({ name: c.name, x: v, y: c.y[i], lo: c.lo && c.lo[i], hi: c.hi && c.hi[i], n: c.n && c.n[i] }))));
}

// what each decade chart measures, in plain words
const DECADE_EXPLAIN = {
    cuts: "How many times a minute the trailer jumps to a new shot. The dot is the typical trailer that decade.",
    fast: "Share of trailers in the quick-cutting group on TrailerScope's pacing map: lots of short shots, back to back.",
    ending: "How much of a typical trailer comes from the last quarter of the movie. Lower means they hold more of the ending back.",
    found: "How much of the trailer we could match to a real shot in the film. The rest is mostly made just for the trailer: title cards, logos, alternate takes.",
    music: "How much of the trailer has music playing. An AI that recognizes sounds listens in 10-second chunks.",
    dark: "Share of trailers whose music leans scary or angry more than sad, tender, happy or funny.",
    boom: "Share of trailers with at least one of those big BWOMP hits or swooshes modern trailers love.",
    orchestra: "Share of trailers where the AI clearly hears a classic orchestra at some point: strings, brass, the old-Hollywood sound.",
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
            .on("mousemove", (ev, p) => showTip(ev, `<b>${fmt(p.v)}</b> ${p.dec}s<br>95% interval ${fmt(p.lo)} to ${fmt(p.hi)}<br>${p.n} trailers`))
            .on("mouseleave", hideTip);
    });
    table("decades", [["", r => r.label], ...series[0].pts.map(p => [`${p.dec}s`, r => {
        const q = r.pts.find(z => z.dec === p.dec); return q ? (r.unit === "%" ? d3.format(".0%") : d3.format(".0f"))(q.v) : "";
    }])], series);
}

d3.json("data/rq1.json").then(D => {
    d3.select("#lede").text(`How often each kind of shot makes the trailer, vs the average shot, across ${D.n_films} films.`);
    const draw = () => {
        if (D.heldout && D.heldout.models) models(D.heldout.models);
        else if (D.models) models(D.models, D.best_model);
        if (D.heldout) d3.select("#heldout-sub").text(`${D.heldout.test_films} films held out. Where in the film adds ${D.heldout.position_gain.toFixed(2)}x on top of the rest: real, but small.`);
        ebm(D.ebm, D.ebm_lift);
        story(D.story);
        if (D.depth) d3.select("#depth-sub").text(`Most trailers peek at the ending (${Math.round(100 * D.depth.reach_last_10)}% use a shot from the last 10%), ` +
            `but 90% of their shots come from the first ${Math.round(100 * D.depth.median_p90)}%.`);
        for (const k of ["scale", "length", "distinct", "dialogue"]) { dotPlot(k, D[k]); sub(k + "-sub", D[k]); }
        if (D.dialogue_films) { const el = d3.select("#dialogue-sub"); el.text(`${el.text()} ${D.dialogue_films} films with subtitles.`); }
        dotPlot("content", D.content, 120);
        d3.select("#content-sub").text("Top 10% of each film's shots for the concept.");
        decades(D.decades);
    };
    draw();
    let t; addEventListener("resize", () => { clearTimeout(t); t = setTimeout(draw, 150); });
});