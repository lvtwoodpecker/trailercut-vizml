const root = document.getElementById("snap-root");
const frames = [...document.querySelectorAll(".app-frame")];
const navLinks = [...document.querySelectorAll(".nav-links a")];
const railItems = [...document.querySelectorAll(".rail-item")];

const trailerSection = document.getElementById("sec-view");
const trailerFrame = document.getElementById("trailer-view-frame");
const trailerNavLink = document.getElementById("nav-trailer-view");

const sectionRail = document.getElementById("section-rail");
const railView = document.getElementById("rail-view");
const edgeUp = document.getElementById("edge-up");
const edgeDown = document.getElementById("edge-down");
const btn = document.getElementById("theme-toggle");

const SECTION_META = {
    "top": { label: "Home" },
    "sec-about": { label: "About" },
    "sec-findings": { label: "Findings" },
    "sec-scope": { label: "TrailerScope" },
    "sec-view": { label: "Trailer View" }
};

let activeSectionId = "top";
let isSnapping = false;
let snapLockTimer = null;
let snapTarget = 0;
let edgeArmedDir = null; // "up" | "down" | null

let upTimer = null;
let downTimer = null;
let railTimer = null;

const getVisibleSections = () =>
    [...document.querySelectorAll(".snap-section")].filter(s => !s.hidden);

const setActiveUI = (id) => {
    activeSectionId = id;
    const hash = "#" + id;
    navLinks.forEach(a => a.classList.toggle("is-active", a.getAttribute("href") === hash));
    railItems.forEach(a => a.classList.toggle("is-active", a.getAttribute("href") === hash));
};

const disarmEdge = () => {
    edgeArmedDir = null;
};

// --- Right-Edge Section Rail ---
const flashSectionRail = () => {
    if (!sectionRail) return;
    sectionRail.classList.add("is-scrolling");
    clearTimeout(railTimer);
    railTimer = setTimeout(() => {
        if (!sectionRail.matches(":hover")) {
            sectionRail.classList.remove("is-scrolling");
        }
    }, 1000);
};

sectionRail?.addEventListener("mouseenter", () => clearTimeout(railTimer));
sectionRail?.addEventListener("mouseleave", () => flashSectionRail());
root?.addEventListener("scroll", flashSectionRail, { passive: true });

// --- Floating Edge Pills ---
const flashEdgePill = (direction) => {
    const visible = getVisibleSections();
    const idx = visible.findIndex(s => s.id === activeSectionId);
    if (idx === -1) return;

    if (direction === "up") {
        const prev = visible[idx - 1];
        if (!prev) return;
        edgeUp.href = "#" + prev.id;
        edgeUp.textContent = `↑ ${SECTION_META[prev.id].label}`;
        edgeUp.hidden = false;
        requestAnimationFrame(() => edgeUp.classList.add("is-shown"));
        clearTimeout(upTimer);
        upTimer = setTimeout(() => {
            edgeUp.classList.remove("is-shown");
            setTimeout(() => { if (!edgeUp.classList.contains("is-shown")) edgeUp.hidden = true; }, 260);
        }, 1800);
    } else if (direction === "down") {
        const next = visible[idx + 1];
        if (next) {
            edgeDown.href = "#" + next.id;
            edgeDown.textContent = `${SECTION_META[next.id].label} ↓`;
        } else if (activeSectionId !== "top") {
            edgeDown.href = "#top";
            edgeDown.textContent = "Back to top ↑";
        } else {
            return;
        }
        edgeDown.hidden = false;
        requestAnimationFrame(() => edgeDown.classList.add("is-shown"));
        clearTimeout(downTimer);
        downTimer = setTimeout(() => {
            edgeDown.classList.remove("is-shown");
            setTimeout(() => { if (!edgeDown.classList.contains("is-shown")) edgeDown.hidden = true; }, 260);
        }, 1800);
    }
};

edgeUp?.addEventListener("mouseenter", () => clearTimeout(upTimer));
edgeUp?.addEventListener("mouseleave", () => flashEdgePill("up"));
edgeDown?.addEventListener("mouseenter", () => clearTimeout(downTimer));
edgeDown?.addEventListener("mouseleave", () => flashEdgePill("down"));

// --- Snap Navigation ---
const snapToSection = (target) => {
    if (!target || target.hidden || !root) return;
    isSnapping = true;
    disarmEdge();
    clearTimeout(snapLockTimer);

    setActiveUI(target.id);
    edgeUp?.classList.remove("is-shown");
    edgeDown?.classList.remove("is-shown");

    // no behavior here: the container's CSS decides (smooth, or instant under prefers-reduced-motion)
    snapTarget = Math.min(target.offsetTop, root.scrollHeight - root.clientHeight);
    root.scrollTo({ top: target.offsetTop });
    flashSectionRail();

    // keys follow the screen: focus goes into the page now shown (or back to the home page), so the next
    // key scrolls that page and not the one that just left
    const frame = target.querySelector("iframe");
    if (frame) frame.contentWindow?.focus();
    else if (document.activeElement?.tagName === "IFRAME") document.activeElement.blur();

    // the lock lasts until the page arrives (see the scroll listener below), 900 ms at most
    snapLockTimer = setTimeout(endSnap, 900);
    if (Math.abs(root.scrollTop - snapTarget) < 2) endSnap();
};

const endSnap = () => {
    isSnapping = false;
    clearTimeout(snapLockTimer);
};

root?.addEventListener("scroll", () => {
    if (isSnapping && Math.abs(root.scrollTop - snapTarget) < 2) endSnap();
}, { passive: true });

const stepSection = (direction) => {
    if (isSnapping) return;
    const visible = getVisibleSections();
    const idx = visible.findIndex(s => s.id === activeSectionId);
    if (idx === -1) return;

    const nextIdx = Math.max(0, Math.min(visible.length - 1, idx + direction));
    if (nextIdx === idx) return;
    snapToSection(visible[nextIdx]);
};

// --- Iframe Scroll Boundary Detection ---
const getScrollableEl = (doc) => {
    const candidates = [
        doc.scrollingElement,
        doc.documentElement,
        doc.body,
        ...doc.querySelectorAll("main, .page, .wrap, .content, [data-scroll]")
    ].filter(Boolean);

    return candidates.find(el => {
        const style = doc.defaultView?.getComputedStyle(el);
        const canOverflow = !style || /(auto|scroll)/.test(style.overflowY);
        return canOverflow && el.scrollHeight - el.clientHeight > 4;
    }) || doc.scrollingElement || doc.documentElement;
};

// An element inside an embedded page that scrolls on its own and can still move that way (a key goes to it first)
const innerScroller = (el, doc, dir) => {
    for (let n = el; n && n !== doc.body && n !== doc.documentElement; n = n.parentElement) {
        const oy = doc.defaultView.getComputedStyle(n).overflowY;
        if (!/(auto|scroll)/.test(oy) || n.scrollHeight - n.clientHeight < 2) continue;
        if (dir > 0 ? n.scrollTop + n.clientHeight < n.scrollHeight - 1 : n.scrollTop > 1) return n;
    }
    return null;
};

// keys that move the page, and which way
const KEY_DIR = { PageDown: 1, ArrowDown: 1, " ": 1, End: 1, PageUp: -1, ArrowUp: -1, Home: -1 };

// --- Wheel gestures ---
// A wheel has no "fingers down / fingers up", so a gesture is read off its events, on one clock for the home
// page and every embedded page (the momentum of a gesture runs on into whichever page it lands in). A new gesture
// starts after a pause, when the push swells again inside the last one's momentum (a second flick), or when the
// wheel turns round for real (not the small bounce some trackpads send as the fingers lift).
const GESTURE_GAP = 140;   // ms without an event
const STEP_PUSH = 40;      // px of push at a page's edge (or on the home screen) that moves one section
const EDGE_STOP = 0.2;     // a gesture that scrolled more than this share of a page stops at its edge
const newGesture = (t, dir, abs) => ({ t, dir, peak: abs, low: abs, back: 0, backN: 0, push: 0, inner: 0, done: false });
let G = newGesture(-1e9, 0, 0);

const readGesture = (e, win) => {
    const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? win.innerHeight : 1;
    const abs = Math.abs(e.deltaY * unit), dir = Math.sign(e.deltaY);
    const t = win.performance.timeOrigin + e.timeStamp;
    const gap = t - G.t;
    G.t = t;
    if (!dir) return null;
    if (gap > GESTURE_GAP) {
        G = newGesture(t, dir, abs);
    } else if (dir !== G.dir) {
        G.back += abs; G.backN += 1;
        if (G.back < 24 && G.backN < 3) return null;   // a bounce
        G = newGesture(t, dir, abs);
    } else if (G.low < G.peak * 0.5 && abs > G.low * 2.5 + 8) {
        G = newGesture(t, dir, abs);                    // a new flick inside the old one's momentum
    } else {
        G.back = 0; G.backN = 0;
        if (abs >= G.peak) { G.peak = abs; G.low = abs; } else G.low = Math.min(G.low, abs);
    }
    return { dir, abs };
};

// The one wheel rule for the home page and the pages in it. A page scrolls as usual. At its edge a gesture moves
// one section, and the rest of that gesture (its momentum) is swallowed so it can't scroll on or skip a section.
// A gesture that scrolled a good stretch of the page stops at the edge instead, so a flick through a page doesn't
// fly on into the next; the next gesture moves on, with no pause needed. One that started at the edge, or only had
// a few px left to go (a page barely taller than the screen), moves on at once.
const onWheel = (e, win, doc, isIframe) => {
    if (e.ctrlKey) return; // pinch zoom
    const cancel = () => { if (e.cancelable) e.preventDefault(); };
    // The home page has nothing of its own to scroll but the sections, so it takes every wheel event. It has to
    // cancel the first one of a gesture: Chrome won't let the rest be cancelled if the first went through.
    if (!isIframe) cancel();

    const g = readGesture(e, win);
    if (!g) { if (G.done) cancel(); return; }
    flashSectionRail();
    if (isSnapping || G.done) { cancel(); return; }

    if (isIframe) {
        const t = e.target instanceof win.Element ? e.target : null;
        const se = doc.scrollingElement || doc.documentElement;
        const pageCan = g.dir > 0 ? se.scrollTop + se.clientHeight < se.scrollHeight - 1 : se.scrollTop > 1;
        if (pageCan || (t && innerScroller(t, doc, g.dir))) {
            G.inner += g.abs;
            disarmEdge();
            return;
        }
        cancel();
        if (G.inner > se.clientHeight * EDGE_STOP) {
            G.done = true;
            edgeArmedDir = g.dir > 0 ? "down" : "up";
            flashEdgePill(edgeArmedDir);
            return;
        }
    }

    G.push += g.abs;
    if (G.push < STEP_PUSH) return;
    G.done = true;
    stepSection(g.dir);
};

// --- Unified Wheel, Touch & Key Controller ---
const attachSnapController = (win, doc = win.document, isIframe = false, nativeTouch = false) => {
    let touchStartY = 0;
    let touchStartScrollY = 0;

    win.addEventListener("wheel", (e) => onWheel(e, win, doc, isIframe), { passive: false });

    // Keyboard. On the home page every scroll key moves a section (Home and End go to the first and last).
    // Inside an embedded page the keys scroll that page as usual, and only once it is at its end (or top)
    // does the next key move on, the same as the wheel. Keys meant for a control are left alone.
    win.addEventListener("keydown", (e) => {
        let dir = KEY_DIR[e.key];
        if (!dir || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.key === " " && e.shiftKey) dir = -1;
        const t = e.target instanceof win.Element ? e.target : null;
        if (t?.closest("input, textarea, select, [contenteditable], [role=slider], [role=listbox], [role=radiogroup], [role=menu], iframe, video")) return;
        if (e.key === " " && t?.closest("a, button, summary, [role=button]")) return;

        if (!isIframe) {
            e.preventDefault();
            const visible = getVisibleSections();
            if (e.key === "Home" || e.key === "End") {
                if (!isSnapping) snapToSection(e.key === "Home" ? visible[0] : visible[visible.length - 1]);
            } else {
                stepSection(dir);
            }
            return;
        }

        if (t && innerScroller(t, doc, dir)) return;
        const se = doc.scrollingElement || doc.documentElement;
        // a page key with only a sliver of page left that way moves on, like the wheel
        const rest = dir > 0 ? se.scrollHeight - se.clientHeight - se.scrollTop : se.scrollTop;
        const atEdge = rest <= 2 || (e.key !== "ArrowDown" && e.key !== "ArrowUp" && rest < se.clientHeight * EDGE_STOP);
        if (!atEdge) return;
        e.preventDefault();
        stepSection(dir);
    });

    if (nativeTouch) return;

    win.addEventListener("touchstart", (e) => {
        touchStartY = e.touches[0].clientY;
        touchStartScrollY = win.scrollY;
    }, { passive: true });

    win.addEventListener("touchend", (e) => {
        const dy = touchStartY - e.changedTouches[0].clientY;
        if (Math.abs(dy) < 55) return;

        const beforeY = win.scrollY;
        // in an embedded page: a swipe that scrolled a good stretch of the page to its edge stops there; one that
        // started there, or had only a few px left (the same rule as the wheel), moves on
        const scrolledToEdge = isIframe && Math.abs(beforeY - touchStartScrollY) > win.innerHeight * EDGE_STOP;
        setTimeout(() => {
            if (isIframe && Math.abs(win.scrollY - beforeY) > 1) {
                disarmEdge();
                return;
            }
            const dir = dy > 0 ? "down" : "up";
            if (scrolledToEdge || (!isIframe && edgeArmedDir !== dir)) {
                edgeArmedDir = dir;
                flashEdgePill(dir);
                return;
            }
            stepSection(dir === "down" ? 1 : -1);
        }, 60);
    }, { passive: true });
};

attachSnapController(window, document, false);

// --- Load Film & Scroll to Trailer View ---
window.openTrailerView = (imdbId) => {
    if (!imdbId || !trailerSection || !trailerFrame) return;

    const nextSrc = `trailerView.html?id=${encodeURIComponent(imdbId)}&embed=1`;
    if (trailerFrame.getAttribute("src") !== nextSrc) {
        trailerFrame.src = nextSrc;
    }

    trailerSection.hidden = false;
    if (trailerNavLink) trailerNavLink.hidden = false;
    if (railView) railView.hidden = false;

    snapToSection(trailerSection);
};

// --- Theme Sync ---
const syncFramesTheme = (theme) => {
    frames.forEach(f => {
        try {
            if (f.contentDocument) f.contentDocument.documentElement.dataset.theme = theme;
        } catch (_) { }
    });
};

const syncLabel = () => {
    const current = document.documentElement.dataset.theme || "light";
    if (btn) btn.textContent = current === "dark" ? "☀" : "☾";
    syncFramesTheme(current);
};
syncLabel();

btn?.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("theme", next);
    syncLabel();
});

// --- Embedded Iframe Setup ---
const touchScreen = window.matchMedia("(pointer: coarse)").matches;

const setupIframe = (f) => {
    try {
        const doc = f.contentDocument;
        // skip the blank document a frame starts with: Chrome keeps its window for the real page, so wiring it
        // too would give that page a second controller
        if (!doc || !doc.body || doc.URL === "about:blank" || doc.body.dataset.snapWired) return;
        doc.body.dataset.snapWired = "1";

        doc.documentElement.dataset.theme = document.documentElement.dataset.theme || "light";

        const nav = doc.querySelector(".site-nav");
        if (nav) nav.style.display = "none";

        // Keep trailerView.html in its native full-viewport layout;
        // only add bottom breathing room to scrollable pages (About, Findings)
        const isTrailerView = f.id === "trailer-view-frame";
        if (!isTrailerView) {
            doc.documentElement.style.overflowY = "auto";
            doc.documentElement.style.overscrollBehaviorY = "contain";
            doc.body.style.paddingBottom = "64px";
        } else if (!touchScreen) {
            doc.documentElement.style.overscrollBehaviorY = "contain";
        }

        // On a touch screen the Trailer View lets a swipe that starts at its top run on into the home page,
        // which snaps it to TrailerScope. That also covers swipes that start on the YouTube player, a page of
        // its own whose touches never reach our handlers, so its controller leaves touch alone.
        if (f.contentWindow) attachSnapController(f.contentWindow, doc, true, isTrailerView && touchScreen);

        doc.addEventListener("click", (e) => {
            const anchor = e.target.closest('a[href*="trailerView.html"]');
            if (!anchor) return;
            const url = new URL(anchor.href, window.location.origin);
            const id = url.searchParams.get("id");
            if (id) {
                e.preventDefault();
                window.openTrailerView(id);
            }
        });
    } catch (_) { }
};

frames.forEach(f => {
    f.addEventListener("load", () => setupIframe(f));
    if (f.contentDocument?.readyState === "complete") {
        setupIframe(f);
    }
});

// --- Smooth Anchor Navigation ---
document.querySelectorAll('a[href^="#"]').forEach(link => {
    link.addEventListener("click", e => {
        const trailerId = link.dataset.trailerId;
        if (trailerId) {
            e.preventDefault();
            window.openTrailerView(trailerId);
            return;
        }
        const href = link.getAttribute("href");
        // If navbar "Explore a trailer" (#sec-view) is clicked and iframe has no film loaded yet, load default
        if (href === "#sec-view" && trailerFrame && !trailerFrame.getAttribute("src")) {
            e.preventDefault();
            window.openTrailerView("tt0032138");
            return;
        }
        const target = document.querySelector(href);
        if (!target || target.hidden) return;
        e.preventDefault();
        snapToSection(target);
    });
});

// --- Active Section Observer ---
const io = new IntersectionObserver(entries => {
    if (isSnapping) return;
    entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        setActiveUI(entry.target.id);
        flashSectionRail();
    });
}, { root, threshold: 0.5 });

document.querySelectorAll(".snap-section").forEach(s => io.observe(s));