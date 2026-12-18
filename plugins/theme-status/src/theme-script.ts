export const HEAD_THEME_SCRIPT = `(() => {
  try {
    const saved = localStorage.getItem("rin-theme-mode");
    const pref = saved === "light" || saved === "dark" || saved === "auto" ? saved : "auto";
    const dark = pref === "dark" || (pref === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    const root = document.documentElement;
    root.dataset.colorPreference = pref;
    root.dataset.colorMode = dark ? "dark" : "light";
    root.classList.toggle("dark", dark);
  } catch {}
})();`;

export const BODY_THEME_SCRIPT = `(() => {
  const root = document.documentElement;
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", () => {
    let saved = null;
    try { saved = localStorage.getItem("rin-theme-mode"); } catch {}
    const pref = saved || root.dataset.colorPreference || "auto";
    if (pref !== "auto") return;
    const dark = media.matches;
    root.dataset.colorPreference = "auto";
    root.dataset.colorMode = dark ? "dark" : "light";
    root.classList.toggle("dark", dark);
  });
})();`;
