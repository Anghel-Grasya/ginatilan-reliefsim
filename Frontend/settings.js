(() => {
  const store = window.ReliefSimPreferences;
  const themes = [...document.querySelectorAll("[data-theme-option]")];
  const motion = document.getElementById("reducedMotion");
  const status = document.getElementById("settingsStatus");

  const preferences = store.read();
  const selectedTheme = preferences.theme;
  themes.forEach(button => {
    const selected = button.dataset.themeOption === selectedTheme;
    button.setAttribute("aria-pressed", String(selected));
    button.classList.toggle("selected", selected);
  });
  motion.checked = preferences.reducedMotion;

  function save() {
    const theme = themes.find(button => button.getAttribute("aria-pressed") === "true")?.dataset.themeOption || "dark";
    const saved = store.save({theme, reducedMotion: motion.checked});
    status.textContent = saved ? "Preferences saved." : "Preferences applied. Browser storage is unavailable.";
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
