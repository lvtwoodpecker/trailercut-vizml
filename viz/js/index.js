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
    root.scrollTo({ top: target.offsetTop });
    flashSectionRail();

    // keys follow the screen: focus goes into the page now shown (or back to the home page), so the next
    // key scrolls that page and not the one that just left
    const frame = target.querySelector("iframe");
    if (frame) frame.contentWindow?.focus();
    else if (document.activeElement?.tagName === "IFRAME") document.activeElement.blur();

    snapLockTimer = setTimeout(() => {
        isSnapping = false;
    }, 700);
};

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

// One gesture moves one section. Once a wheel gesture has moved a section, the rest of it (momentum, a long
// spin) is swallowed until the wheel pauses, in whichever page it lands in, so it can't scroll on or skip.
let swallowUntilPause = false;
let lastAnyWheel = 0;

// --- Unified Wheel, Touch & Key Controller ---
const attachSnapController = (win, doc = win.document, isIframe = false, nativeTouch = false) => {
    let touchStartY = 0;
    let touchStartScrollY = 0;
    let lastWheelEventTime = 0;
    let gestureBlockedUntilPause = false;
    let boundaryAccum = 0;

    win.addEventListener("wheel", (e) => {
        if (e.ctrlKey) return; // pinch zoom

        if (isIframe) {
            const targetEl = e.target instanceof win.Element ? e.target : null;
            if (targetEl?.closest(".detail-drawer, [data-no-snap]")) {
                disarmEdge();
                return;
            }
        }

        const now = Date.now();
        const quietFor = now - lastAnyWheel;
        lastAnyWheel = now;

        // The home page itself has nothing to scroll but the sections, so it takes every wheel event. It has to
        // cancel the first one of a gesture: Chrome won't let the rest be cancelled if the first went through.
        if (!isIframe) e.preventDefault();

        if (isSnapping || (swallowUntilPause && quietFor < 220)) {
            if (isIframe && e.cancelable) e.preventDefault();
            return;
        }
        swallowUntilPause = false;

        const se = doc.scrollingElement || doc.documentElement;
        const atIframeTop = isIframe && win.scrollY <= 2;
        const atIframeBottom = isIframe && (win.scrollY + win.innerHeight >= se.scrollHeight - 2);
        const atIframeEdge = (e.deltaY < 0 && atIframeTop) || (e.deltaY > 0 && atIframeBottom);

        // Ignore tiny noise (especially finger-lift rebound on trackpads when scrolling up mid-page)
        const threshold = (e.deltaY < 0 && !atIframeTop) ? 18 : 6;
        if (Math.abs(e.deltaY) < threshold) return;

        const isNewGesture = (now - lastWheelEventTime) > 220;
        lastWheelEventTime = now;

        if (isNewGesture) {
            gestureBlockedUntilPause = false;
            boundaryAccum = 0;
        }

        const dir = e.deltaY > 0 ? "down" : "up";
        flashSectionRail();

        // Inside an iframe: sample whether the iframe actually scrolls natively
        if (isIframe) {
            if (atIframeEdge) {
                if (gestureBlockedUntilPause) {
                    edgeArmedDir = dir;
                    flashEdgePill(dir);
                    return;
                }

                // Always show the edge pill immediately on boundary push
                edgeArmedDir = dir;
                flashEdgePill(dir);

                boundaryAccum += Math.abs(e.deltaY);
                if (boundaryAccum < 65) return;

                gestureBlockedUntilPause = true;
                boundaryAccum = 0;
                swallowUntilPause = true;
                stepSection(dir === "down" ? 1 : -1);
                return;
            }

            const beforeY = win.scrollY;
            setTimeout(() => {
                const moved = Math.abs(win.scrollY - beforeY) > 1;
                if (moved) {
                    disarmEdge();
                    gestureBlockedUntilPause = true;
                    boundaryAccum = 0;
                    return;
                }

                // Just hit the edge mid-gesture: arm pill & absorb inertia until pause
                edgeArmedDir = dir;
                gestureBlockedUntilPause = true;
                boundaryAccum = 0;
                flashEdgePill(dir);
            }, 40);
            return;
        }

        // Parent window (Home screen): no edge to reach first, a deliberate push moves one section
        if (gestureBlockedUntilPause) return;

        boundaryAccum += Math.abs(e.deltaY);
        if (boundaryAccum < 40) return;

        gestureBlockedUntilPause = true;
        boundaryAccum = 0;
        swallowUntilPause = true;
        stepSection(dir === "down" ? 1 : -1);
    }, { passive: false });

    // Keyboard navigation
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

        if (t?.closest(".detail-drawer, [data-no-snap]")) return;
        if (t && innerScroller(t, doc, dir)) return;
        const se = doc.scrollingElement || doc.documentElement;
        const atEdge = dir > 0 ? win.scrollY + win.innerHeight >= se.scrollHeight - 2 : win.scrollY <= 1;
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
        const targetEl = e.target instanceof win.Element ? e.target : null;
        if (isIframe && targetEl?.closest(".detail-drawer, [data-no-snap]")) return;

        const dy = touchStartY - e.changedTouches[0].clientY;
        if (Math.abs(dy) < 55) return;

        const beforeY = win.scrollY;
        const scrolledToEdge = isIframe && Math.abs(beforeY - touchStartScrollY) > 1;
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
            doc.body.style.paddingBottom = "8px";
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