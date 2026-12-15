(() => {
  const key = "reliefsim.preferences";
  const themes = [...document.querySelectorAll("[data-theme-option]")];
  const accents = [...document.querySelectorAll("[data-accent-option]")];
  const motion = document.getElementById("reducedMotion");
  const status = document.getElementById("settingsStatus");
  const resetAll = document.getElementById("resetAll");
  const resetDialog = document.getElementById("resetDialog");
  const cancelReset = document.getElementById("cancelReset");
  const confirmReset = document.getElementById("confirmReset");
  const supportedAccents = new Set(["teal", "ocean", "lavender", "amber"]);

  let preferences = {};
  try { preferences = JSON.parse(localStorage.getItem(key) || "{}"); } catch { preferences = {}; }
  // Dark is the only supported appearance. Normalize preferences saved by
  // older versions so a previously selected light theme cannot persist.
  preferences.theme = "dark";
  preferences.accent = supportedAccents.has(preferences.accent) ? preferences.accent : "teal";
  document.documentElement.dataset.theme = "dark";
  document.documentElement.dataset.accent = preferences.accent;
  themes.forEach(button => {
    const selected = button.dataset.themeOption === "dark";
    button.setAttribute("aria-pressed", String(selected));
    button.classList.toggle("selected", selected);
  });
  accents.forEach(button => {
    const selected = button.dataset.accentOption === preferences.accent;
    button.setAttribute("aria-pressed", String(selected));
    button.classList.toggle("selected", selected);
  });
  motion.checked = Boolean(preferences.reducedMotion);

  const syncMotion = () => {
    document.documentElement.dataset.motion = preferences.reducedMotion || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
      ? "reduced" : "normal";
  };
  syncMotion();

  function save() {
    const accent = accents.find(button => button.getAttribute("aria-pressed") === "true")?.dataset.accentOption || "teal";
    preferences = { theme: "dark", accent, reducedMotion: motion.checked };
    try {
      localStorage.setItem(key, JSON.stringify(preferences));
      status.textContent = "Preferences saved. They will be used on your next visit too.";
    } catch {
      status.textContent = "Preferences are active for this page, but this browser could not save them.";
    }
    document.documentElement.dataset.theme = "dark";
    document.documentElement.dataset.accent = preferences.accent;
    syncMotion();
  }

  themes.forEach(button => button.addEventListener("click", () => {
    themes.forEach(option => {
      const selected = option === button;
      option.setAttribute("aria-pressed", String(selected));
      option.classList.toggle("selected", selected);
    });
    save();
  }));
  accents.forEach(button => button.addEventListener("click", () => {
    accents.forEach(option => {
      const selected = option === button;
      option.setAttribute("aria-pressed", String(selected));
      option.classList.toggle("selected", selected);
    });
    save();
  }));
  motion.addEventListener("change", save);

  function closeResetDialog() {
    if (resetDialog?.open) resetDialog.close();
    resetAll?.focus();
  }

  function performReset() {
    const reset = window.ReliefSimSimulationState?.resetAll;
    if (!reset) {
      status.textContent = "Simulation data could not be reset on this page.";
      return;
    }
    const saved = reset();
    status.textContent = saved
      ? "Simulation data reset. The next simulation will start from zero runs."
      : "Simulation data reset for this page, but the browser could not clear all stored data.";
  }

  resetAll?.addEventListener("click", () => {
    if (resetDialog?.showModal) resetDialog.showModal();
    else if (window.confirm("Reset all simulation data? This will remove the saved setup, every simulation run, comparison history, and dashboard summaries.")) performReset();
  });
  cancelReset?.addEventListener("click", closeResetDialog);
  confirmReset?.addEventListener("click", () => {
    closeResetDialog();
    performReset();
  });
  resetDialog?.addEventListener("close", () => resetAll?.focus());
})();
