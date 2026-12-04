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

// a horizontal bar from x0 (the baseline, square) to x1 (the data end, rounded 4px)
function bar(x0, x1, y, h) {
    const w = x1 - x0, r = Math.min(4, Math.abs(w) / 2, h / 2);
    if (Math.abs(w) < 1) return `M${x0},${y}h1v${h}h-1Z`;
    return `M${x0},${y}H${x1 - r}Q${x1},${y} ${x1},${y + r}V${y + h - r}Q${x1},${y + h} ${x1 - r},${y + h}H${x0}Z`;
}

function dotPlot(id, rows, labelW = 150) {
    // one meaning for % per chart: if the labels already use % ("longest 20%"), effects read as 1.3x
    const X = rows.some(r => /%/.test(r.level)), val = X ? xm : times, ival = X ? xci : ci;
    const w = width(id), rh = 26, m = { t: 6, b: 26 }, H = rows.length * rh + m.t + m.b;
    const svg = d3.select("#" + id).attr("width", w).attr("height", H);
    svg.selectAll("*").remove();
    const x = d3.scaleLog(LIFT, [labelW, w - 50]).clamp(true);
    const ticks = w - labelW - 50 < 320 ? [0.5, 1, 2] : TICKS;   // narrow plot (3 across): fewer ticks so labels don't collide
    ticks.forEach(t => svg.append("line").attr("class", t === 1 ? "ref" : "gridline").attr("x1", x(t)).attr("x2", x(t)).attr("y1", m.t).attr("y2", H - m.b));
    const g = svg.selectAll("g.row").data(rows).join("g").attr("transform", (_, i) => `translate(0,${m.t + i * rh + rh / 2})`);
    g.append("text").attr("class", "lbl").attr("x", labelW - 10).attr("dy", "0.32em").attr("text-anchor", "end").text(r => r.level);
    g.append("line").attr("class", "ci").attr("x1", r => x(r.lo)).attr("x2", r => x(r.hi));
    g.append("circle").attr("cx", r => x(r.lift)).attr("r", 5.5).attr("fill", r => color(r.lift, r.lo, r.hi)).attr("stroke", "var(--surface)").attr("stroke-width", 2);
    g.append("text").attr("class", "lbl-2").attr("x", w - 4).attr("text-anchor", "end").attr("dy", "0.32em").text(r => val(r.lift));   // one column in the right gutter, clear of the average line
    g.append("rect").attr("class", "hit").attr("x", 0).attr("y", -rh / 2).attr("width", w).attr("height", rh)
        .classed("has-ex", r => r.ex && r.ex.length)
        .on("mousemove", (ev, r) => showTip(ev, `<b>${esc(r.level)}</b>: picked ${X ? asOften(r.lift) + " as" : often(r.lift) + " than"} the average shot<br>95% interval ${ival(r)}<br>${d3.format(",")(r.n)} shots`))
        .on("mouseleave", hideTip)
        .on("click", (ev, r) => showEx(id, r.level, r.ex));
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b + 4})`)
        .call(d3.axisBottom(x).tickValues(ticks).tickFormat(X ? xtick : tick).tickSizeOuter(0));
    table(id, [["", r => r.level], ["picked vs average", r => val(r.lift)], ["95% interval", ival], ["shots", nfmt], exCol], rows);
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
    const w = width("story"), H = 195, m = { l: 46, r: 16, t: 10, b: 38 };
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
        .on("mousemove", (ev, r) => showTip(ev, `<b>${Math.round(100 * (r.level - 0.025))} to ${Math.round(100 * (r.level + 0.025))}% into the film</b>: picked ${asOften(r.lift)} as the average shot<br>95% interval ${xci(r)}`))
        .on("mouseleave", hideTip)
        .on("click", (ev, r) => showEx("story", `${Math.round(100 * (r.level - 0.025))} to ${Math.round(100 * (r.level + 0.025))}% into the film`, r.ex));
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(10).tickFormat(d3.format(".0%")).tickSizeOuter(0));
    svg.append("text").attr("class", "lbl-2").attr("x", w - m.r).attr("y", H - 3).attr("text-anchor", "end").text("position in the film");
    svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).tickValues(storyTicks).tickFormat(xtick).tickSizeOuter(0));
    svg.append("text").attr("class", "lbl-2").attr("x", m.l + 6).attr("y", m.t).attr("text-anchor", "start").text("(log scale)");
    const first = rows[0], late = rows.reduce((a, b) => b.lift < a.lift ? b : a);
    table("story", [["position in film", r => `${Math.round(100 * (r.level - 0.025))} to ${Math.round(100 * (r.level + 0.025))}%`],
    ["picked vs average", r => xm(r.lift)], ["95% interval", xci], ["shots", nfmt], exCol], rows);
    d3.select("#story-sub").text(`Shots from the start of the film make the trailer ${asOften(first.lift)} as average; shots around ${Math.round(100 * late.level)}% in, ${asOften(late.lift)}.`);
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
    const rh = 30, lw = 130, rPad = 56, m = { t: 6, b: 42 }, H = all.length * rh + m.t + m.b;
    const svg = d3.select(el)
        .attr("viewBox", `0 0 ${w} ${H}`)
        .attr("width", null)
        .attr("height", null);
    svg.selectAll("*").remove();
    const x = d3.scaleLinear([0, d3.max(all, r => r.v) * 1.15], [lw, w - rPad]).nice();
    x.ticks(4).forEach(t => svg.append("line")
        .attr("class", "gridline")
        .attr("x1", x(t)).attr("x2", x(t))
        .attr("y1", m.t).attr("y2", H - m.b));

    const g = svg.selectAll("g.row").data(all).join("g")
        .attr("transform", (_, i) => `translate(0,${m.t + i * rh + rh / 2})`);
    g.append("text").attr("class", "lbl").attr("x", lw - 10).attr("dy", "0.32em").attr("text-anchor", "end").text(r => r.level);
    g.append("path").attr("d", r => bar(x(0), x(r.v), -7, 20)).attr("fill", "var(--pos)")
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
    d3.select("#ebm-sub").text("Odds of making the trailer vs the average shot. Band: model uncertainty. Grey: where the shots are.");

    // include lo/hi in Y domain as well so confidence bands never touch the top/bottom edge
    const all = curves.flatMap(c => [...c.y, ...(c.lo || []), ...(c.hi || [])]);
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

        if (c.n) {
            const xs = [...c.x, x.domain()[1]];
            const dens = c.n.map((n, i) => n / Math.max(1e-9, xs[i + 1] - xs[i]));
            const dMax = d3.quantile([...dens].sort(d3.ascending), 0.95) || 1;
            svg.append("g").selectAll("rect").data(dens).join("rect").attr("fill", "var(--axis)")
                .attr("x", (_, i) => x(xs[i]))
                .attr("width", (_, i) => Math.max(0.5, x(xs[i + 1]) - x(xs[i])))
                .attr("y", v => H - m.b - 12 * Math.min(1, v / dMax))
                .attr("height", v => 12 * Math.min(1, v / dMax));
        }

        if (c.lo) {
            svg.append("path").attr("fill", "var(--band)")
                .attr("d", d3.area().x(d => x(d[0])).y0(d => y(d[1])).y1(d => y(d[2])).curve(d3.curveStepAfter)(c.x.map((v, i) => [v, c.lo[i], c.hi[i]])));
        }

        const line = d3.line().x(d => x(d[0])).y(d => y(d[1])).curve(d3.curveStepAfter)(pts);
        const cid = "clip-" + c.name.replace(/\W/g, "");
        svg.append("clipPath").attr("id", cid + "-up").append("rect").attr("x", m.l).attr("y", m.t).attr("width", w - m.l - m.r).attr("height", Math.max(0, y(1) - m.t));
        svg.append("clipPath").attr("id", cid + "-dn").append("rect").attr("x", m.l).attr("y", y(1)).attr("width", w - m.l - m.r).attr("height", Math.max(0, H - m.b - y(1)));

        for (const [side, col] of [["up", "var(--pos)"], ["dn", "var(--neg)"]]) {
            svg.append("path").attr("fill", "none").attr("stroke", col).attr("stroke-width", 2).attr("clip-path", `url(#${cid}-${side})`).attr("d", line);
        }

        const xAxis = c.concept
            ? d3.axisBottom(x).tickValues(x.domain()).tickFormat((_, i) => i ? "more" : "less")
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
                showTip(ev, `<b>${times(c.y[k])}</b> odds, ${esc(c.name)}${c.concept ? "" : " " + d3.format(".3~g")(c.x[k])}` +
                    (c.lo ? `<br>band ${times(c.lo[k])} to ${times(c.hi[k])}` : "") + (c.n ? `<br>${d3.format(",")(c.n[k])} shots` : ""));
            })
            .on("mouseleave", () => { hideTip(); hair.style("display", "none"); dot.style("display", "none"); });
    });

    table("ebm", [["feature", r => r.name], ["value from", r => d3.format(".3~g")(r.x)], ["odds vs average", r => times(r.y)],
    ["band", r => r.lo != null ? `${times(r.lo)} to ${times(r.hi)}` : ""], ["shots", r => r.n != null ? d3.format(",")(r.n) : ""]],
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
    d3.select("#lede").text(`How often each kind of shot makes the trailer, vs the average shot, across ${d3.format(",")(D.n_films)} films.`);
    const draw = () => {
        if (D.heldout && D.heldout.models) models(D.heldout.models);
        else if (D.models) models(D.models, D.best_model);
        if (D.heldout) {
            d3.select("#models-sub").text(`For each film the model picks as many shots as the trailer used. How many of its picks really made the trailer, on ${D.heldout.test_films} films it never saw.`);
            d3.select("#heldout-sub").text(`Adding where in the film on top of everything else helps a little: small, but clear across all ${d3.format(",")(D.n_films)} films.`);
        }
        ebm(D.ebm, D.ebm_lift);
        story(D.story);
        if (D.depth) d3.select("#depth-sub").text(`Most trailers peek at the ending (${Math.round(100 * D.depth.reach_last_10)}% use a shot from the last 10%), ` +
            `but 90% of their shots come from the first ${Math.round(100 * D.depth.median_p90)}%.`);
        for (const k of ["scale", "length", "dialogue"]) { dotPlot(k, D[k]); sub(k + "-sub", D[k]); }
        if (D.dialogue_films) { const el = d3.select("#dialogue-sub"); el.text(`${el.text()} ${D.dialogue_films} films with subtitles.`); }
        dotPlot("content", D.content, 120);
        d3.select("#content-sub").text("Top 10% of each film's shots for the concept.");
        decades(D.decades);
    };
    draw();
    let t; addEventListener("resize", () => { clearTimeout(t); t = setTimeout(draw, 150); });
});