const themeBtn = document.getElementById("theme-toggle");
const root = document.documentElement;

function getActiveTheme() {
    if (root.dataset.theme) return root.dataset.theme;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyTheme(theme) {
    root.dataset.theme = theme;
    localStorage.setItem("trailer-theme", theme);
    if (themeBtn) {
        themeBtn.textContent = theme === "dark" ? "☀ Light" : "☾ Dark";
    }
}

// Initialize on load
const savedTheme = localStorage.getItem("trailer-theme");
applyTheme(savedTheme || getActiveTheme());

themeBtn?.addEventListener("click", () => {
    applyTheme(getActiveTheme() === "dark" ? "light" : "dark");
});