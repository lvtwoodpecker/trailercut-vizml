// Draft mode for the copy editor (scripts/copy_editor/server.py, local only): hover outlines a piece of text,
// double-click opens a box with its wording, Save writes it into the source file and updates the page.
(() => {
    const bar = document.createElement("div");
    bar.className = "ce-bar";
    bar.textContent = "Draft mode: double-click text to change it";
    document.body.appendChild(bar);

    const toast = (msg, bad = false) => {
        const t = document.createElement("div");
        t.className = "ce-toast" + (bad ? " ce-bad" : "");
        t.textContent = msg;
        document.body.appendChild(t);
        setTimeout(() => t.remove(), bad ? 7000 : 3000);
    };

    // the element to edit: the nearest one that holds text itself, not only inside its children
    const editable = el => {
        for (let e = el; e && e !== document.body; e = e.parentElement) {
            if (e.closest(".ce-box, .ce-bar, .ce-toast")) return null;
            if ([...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) return e;
        }
        return null;
    };

    let hovered = null;
    document.addEventListener("mouseover", ev => {
        const el = editable(ev.target);
        if (el === hovered) return;
        hovered?.classList.remove("ce-hover");
        hovered = el;
        el?.classList.add("ce-hover");
    });

    // which of the page's same-worded elements this one is: [k, n], in page order (the server needs it when
    // the wording is on the page more than once)
    const textOf = (e, svg) => (svg ? e.textContent : e.innerHTML).trim();
    const nthOf = (el, old, svg) => {
        const same = [...document.querySelectorAll("*")].filter(e => !e.closest(".ce-box, .ce-bar, .ce-toast") &&
            (e instanceof SVGElement) === svg && editable(e) === e && textOf(e, svg) === old);
        return [same.indexOf(el), same.length];
    };

    let box = null;
    const close = () => { box?.remove(); box = null; };

    async function open(el) {
        close();
        const svg = el instanceof SVGElement;
        const old = (svg ? el.textContent : el.innerHTML).trim();
        // text built from a template comes back with its computed parts in {braces}
        const how = await fetch("/__edit/lookup", { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ old }) }).then(r => r.json()).catch(() => ({ mode: "plain" }));
        if (how.mode === "none") return toast(how.reason, true);
        const tpl = how.mode === "template";
        box = document.createElement("div");
        box.className = "ce-box";
        box.innerHTML = `<textarea spellcheck="true"></textarea>
            <div class="ce-row"><span class="ce-hint">Enter: new line. Blank line: new paragraph. "- " at the start: bullet. ${tpl ? "The {...} parts are filled in by the page: move or delete them, but don't change them. " : ""}Cmd+Enter saves, Esc cancels${/<\w/.test(old) ? ". Keep tags like &lt;b&gt; as they are" : ""}</span>
            <button type="button" class="ce-cancel">Cancel</button><button type="button" class="ce-save">Save</button></div>`;
        const ta = box.querySelector("textarea");
        // show existing formatting the way it's typed: <br> as a line break, list items as "- " lines
        const plain = h => h.replace(/<br\s*\/?>\s*<br\s*\/?>/gi, "\n\n").replace(/<br\s*\/?>/gi, "\n")
            .replace(/<\/?ul[^>]*>/gi, "\n").replace(/<li[^>]*>/gi, "- ").replace(/<\/li>/gi, "\n")
            .replace(/[ \t]*\n[ \t]*/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
        ta.value = plain(tpl ? how.text : old);
        const start = ta.value;
        document.body.appendChild(box);
        const r = el.getBoundingClientRect();
        box.style.left = `${Math.max(8, Math.min(r.left + scrollX, scrollX + innerWidth - box.offsetWidth - 8))}px`;
        box.style.top = `${r.bottom + scrollY + 6}px`;
        ta.style.height = `${Math.min(260, Math.max(60, ta.scrollHeight))}px`;
        ta.focus();
        ta.select();

        const save = async () => {
            const val = ta.value.trim();
            if (val === start.trim()) return close();
            const res = await fetch("/__edit/save", { method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ old, new: val, template: tpl, tag: el.tagName.toLowerCase(), svg, page: location.pathname, nth: nthOf(el, old, svg) }) })
                .then(r => r.json()).catch(e => ({ ok: false, reason: String(e) }));
            if (!res.ok) return toast(res.reason, true);
            const unbrace = h => h.replace(/\{([^{}]*)\}/g, "$1");   // braces only mark the computed parts
            if (svg) el.textContent = unbrace(res.html);
            else if (res.outer) el.outerHTML = res.outer;
            else el.innerHTML = unbrace(res.html);
            close();
            toast(`Saved to ${res.file}, line ${res.line}`);
        };
        box.querySelector(".ce-save").onclick = save;
        box.querySelector(".ce-cancel").onclick = close;
        ta.addEventListener("keydown", ev => {
            if (ev.key === "Escape") { ev.preventDefault(); close(); }
            if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); save(); }
            ev.stopPropagation();   // keep the page's own shortcuts (space, arrows) out of the box
        });
    }

    // capture phase: runs before the page's own double-click handlers, and only stops them on text
    window.addEventListener("dblclick", ev => {
        const el = editable(ev.target);
        if (!el) return;
        ev.preventDefault();
        ev.stopImmediatePropagation();
        window.getSelection()?.removeAllRanges();
        open(el);
    }, true);
    document.addEventListener("mousedown", ev => { if (box && !box.contains(ev.target)) close(); });
})();
