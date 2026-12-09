(() => {
  const key = "reliefsim.preferences";
  const themes = [...document.querySelectorAll("[data-theme-option]")];
  const motion = document.getElementById("reducedMotion");
  const status = document.getElementById("settingsStatus");

  let preferences = {};
  try { preferences = JSON.parse(localStorage.getItem(key) || "{}"); } catch { preferences = {}; }
  const selectedTheme = preferences.theme === "light" ? "light" : "dark";
  themes.forEach(button => {
    const selected = button.dataset.themeOption === selectedTheme;
    button.setAttribute("aria-pressed", String(selected));
    button.classList.toggle("selected", selected);
  });
  motion.checked = Boolean(preferences.reducedMotion);

  function save() {
    const theme = themes.find(button => button.getAttribute("aria-pressed") === "true")?.dataset.themeOption || "dark";
    preferences = { theme, reducedMotion: motion.checked };
    try {
      localStorage.setItem(key, JSON.stringify(preferences));
      status.textContent = "Preferences saved. They will be used on your next visit too.";
    } catch {
      status.textContent = "Preferences are active for this page, but this browser could not save them.";
    }
    document.documentElement.dataset.theme = preferences.theme;
    document.documentElement.dataset.motion = preferences.reducedMotion ? "reduced" : "normal";
  }

  themes.forEach(button => button.addEventListener("click", () => {
    themes.forEach(option => {
      const selected = option === button;
      option.setAttribute("aria-pressed", String(selected));
      option.classList.toggle("selected", selected);
    });
    save();
  }));
  motion.addEventListener("change", save);
})();
