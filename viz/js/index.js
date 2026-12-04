const root = document.getElementById("snap-root");
const frames = [...document.querySelectorAll(".app-frame")];
const trailerSection = document.getElementById("sec-view");
const trailerFrame = document.getElementById("trailer-view-frame");
const trailerNavLink = document.getElementById("nav-trailer-view");
const edgeUp = document.getElementById("edge-up");
const edgeDown = document.getElementById("edge-down");

const SECTION_META = {
    "top": { label: "Home" },
    "sec-about": { label: "About" },
    "sec-findings": { label: "Findings" },
    "sec-scope": { label: "TrailerScope" },
    "sec-view": { label: "Trailer View" }
};

let activeSectionId = "top";
let upTimer = null;
let downTimer = null;

const getVisibleSections = () =>
    [...document.querySelectorAll(".snap-section")].filter(s => !s.hidden);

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
        }, 1600);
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
        }, 1600);
    }
};

// Keep pills alive while hovered
edgeUp.addEventListener("mouseenter", () => clearTimeout(upTimer));
edgeUp.addEventListener("mouseleave", () => flashEdgePill("up"));
edgeDown.addEventListener("mouseenter", () => clearTimeout(downTimer));
edgeDown.addEventListener("mouseleave", () => flashEdgePill("down"));

// Detect scroll/wheel direction on main page AND inside embedded iframes
const attachScrollDirectionWatcher = (win) => {
    let touchStartY = 0;
    win.addEventListener("wheel", (e) => {
        if (Math.abs(e.deltaY) < 6) return;
        flashEdgePill(e.deltaY < 0 ? "up" : "down");
    }, { passive: true });

    win.addEventListener("touchstart", (e) => {
        touchStartY = e.touches[0].clientY;
    }, { passive: true });

    win.addEventListener("touchmove", (e) => {
        const dy = touchStartY - e.touches[0].clientY;
        if (Math.abs(dy) < 12) return;
        flashEdgePill(dy < 0 ? "up" : "down");
    }, { passive: true });
};

attachScrollDirectionWatcher(window);

// Unlock and scroll to Trailer View when a film is selected
window.openTrailerView = (imdbId) => {
    if (!imdbId) return;
    trailerFrame.src = `trailerView.html?id=${encodeURIComponent(imdbId)}&embed=1`;
    trailerSection.hidden = false;
    if (trailerNavLink) trailerNavLink.hidden = false;

    void trailerSection.offsetHeight;
    requestAnimationFrame(() => {
        trailerSection.scrollIntoView({ behavior: "smooth", block: "start" });
    });
};

// Sync dark/light theme across main page and all embedded pages
const syncFramesTheme = (theme) => {
    frames.forEach(f => {
        try {
            if (f.contentDocument) f.contentDocument.documentElement.dataset.theme = theme;
        } catch (_) { }
    });
};

const btn = document.getElementById("theme-toggle");
const syncLabel = () => {
    const current = document.documentElement.dataset.theme || "light";
    btn.textContent = current === "dark" ? "☀" : "☾";
    syncFramesTheme(current);
};
syncLabel();

btn.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("theme", next);
    syncLabel();
});

// Configure each embedded iframe on load
frames.forEach(f => {
    f.addEventListener("load", () => {
        try {
            const doc = f.contentDocument;
            if (!doc) return;
            doc.documentElement.dataset.theme = document.documentElement.dataset.theme || "light";
            const nav = doc.querySelector(".site-nav");
            if (nav) nav.style.display = "none";

            if (f.contentWindow) attachScrollDirectionWatcher(f.contentWindow);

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
    });
});

// Smooth scroll on brand / card / nav / floating pill click
const navLinks = [...document.querySelectorAll(".nav-links a")];

document.querySelectorAll('a[href^="#"]').forEach(link => {
    link.addEventListener("click", e => {
        const trailerId = link.dataset.trailerId;
        if (trailerId) {
            e.preventDefault();
            window.openTrailerView(trailerId);
            return;
        }
        const target = document.querySelector(link.getAttribute("href"));
        if (!target || target.hidden) return;
        e.preventDefault();
        edgeUp.classList.remove("is-shown");
        edgeDown.classList.remove("is-shown");
        target.scrollIntoView({ behavior: "smooth" });
    });
});

// Track active section
const io = new IntersectionObserver(entries => {
    entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        activeSectionId = entry.target.id;
        const id = "#" + activeSectionId;
        navLinks.forEach(a => a.classList.toggle("is-active", a.getAttribute("href") === id));
    });
}, { root, threshold: 0.5 });

document.querySelectorAll(".snap-section").forEach(s => io.observe(s));