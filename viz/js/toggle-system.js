const themeBtn = document.getElementById("theme-toggle");
const root = document.documentElement;

function getActiveTheme() {
    if (root.dataset.theme) return root.dataset.theme;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyTheme(theme) {
    root.dataset.theme = theme;
    try { localStorage.setItem("trailer-theme", theme); } catch (e) { }   // storage can be blocked; the toggle still works
    document.dispatchEvent(new Event("themechange"));   // charts that read colors from CSS variables redraw
    if (themeBtn) {
        themeBtn.textContent = theme === "dark" ? "☀ Light" : "☾ Dark";
    }
}

// Initialize on load
let savedTheme = null;
try { savedTheme = localStorage.getItem("trailer-theme"); } catch (e) { }
applyTheme(savedTheme || getActiveTheme());

themeBtn?.addEventListener("click", () => {
    applyTheme(getActiveTheme() === "dark" ? "light" : "dark");
});