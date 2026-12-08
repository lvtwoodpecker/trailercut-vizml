// Feature appendix, section 4: how Star Power knows who is on screen. A few shots of one film, each on its middle
// still (the film thumbnail sheet the Trailer View uses), with MovieNet's person boxes and the flags set from them.
// Data: rq1.json stars.sample (rq1_export.star_sample); the sheet's layout comes from the film's page data.
(function () {
    const SITE = window.SITE || null, DATA = (SITE && SITE.data) || "data/";
    const box = document.getElementById("star-shots");
    if (!box) return;
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
    const yes = v => v ? "yes" : "no";
    d3.json(`${DATA}rq1.json`).then(D => {
        const st = D.stars, S = st && st.sample;
        if (!S) { document.getElementById("star-tags").hidden = true; return; }
        document.querySelectorAll('[data-fill="star-films"]').forEach(el => { el.textContent = d3.format(",")(st.films); });
        document.querySelectorAll('[data-fill="star-shots"]').forEach(el => { el.textContent = d3.format(",")(st.shots); });
        // pretty-printed, with short lists (boxes, resolution, ids) kept on one line
        if (S.raw) document.getElementById("star-raw").textContent = JSON.stringify(S.raw, null, 2)
            .replace(/\[\s*([^\[\]{}]*?)\s*\]/g, (_, inner) => `[${inner.split(/,\s*/).join(", ")}]`);
        document.getElementById("star-billed").textContent =
            `${S.title}, billed: ${S.billed.map((c, i) => `${i + 1}. ${c.name}`).join(", ")}. Blue: named. Orange: just "a person". Boxes drawn on the middle still.`;
        return d3.json(`${DATA}${S.id}.json`).catch(() => null).then(F => {
            const sh = F && F.sheets && F.sheets.f;
            box.innerHTML = S.shots.map(s => {
                let pic = `<div class="st-pic" style="aspect-ratio:${sh ? `${sh.w}/${sh.h}` : "2.4/1"}">`;
                if (sh && SITE) {
                    const c = s.shot % sh.cols, r = Math.floor(s.shot / sh.cols);
                    pic = `<div class="st-pic" style="aspect-ratio:${sh.w}/${sh.h};background-image:url('${SITE.frames}${sh.file}');` +
                        `background-size:${sh.cols * 100}% ${sh.rows * 100}%;background-position:${100 * c / (sh.cols - 1)}% ${100 * r / (sh.rows - 1)}%">`;
                }
                pic += s.boxes.map(b => `<div class="st-box${b.name ? " named" : ""}" style="left:${100 * b.x0}%;top:${100 * b.y0}%;` +
                    `width:${100 * (b.x1 - b.x0)}%;height:${100 * (b.y1 - b.y0)}%"><span>${esc(b.name || "person")}</span></div>`).join("") + "</div>";
                return `<figure>${pic}<figcaption><b>shot ${s.shot}</b>, ${mmss(s.t)}${s.in_trailer ? ", in the trailer" : ""}` +
                    `<br>lead actor: ${yes(s.lead_on)}, top&#8209;3 cast: ${yes(s.top3_on)}, any actor: ${yes(s.person_on)}</figcaption></figure>`;
            }).join("");
        });
    });
})();
