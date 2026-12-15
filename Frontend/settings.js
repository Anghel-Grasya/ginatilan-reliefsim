(() => {
  const store = window.ReliefSimPreferences;
  const motion = document.getElementById("reducedMotion");
  const status = document.getElementById("settingsStatus");
  const preferences = store.read();
  motion.checked = preferences.reducedMotion;

  function save() {
    const saved = store.save(preferences);
    status.textContent = saved ? "Preferences saved." : "Preferences applied. Browser storage is unavailable.";
  }

  for (const key of ["theme", "accent"]) {
    const options = document.querySelectorAll(`[data-${key}-option]`);
    function update() {
      for (const button of options) {
        const selected = button.dataset[key + "Option"] === preferences[key];
        button.setAttribute("aria-pressed", String(selected));
        button.classList.toggle("selected", selected);
      }
    }
    update();
    for (const button of options) {
      button.addEventListener("click", () => {
        preferences[key] = button.dataset[key + "Option"];
        update();
        save();
      });
    }
  }
  motion.addEventListener("change", () => {
    preferences.reducedMotion = motion.checked;
    save();
  });

  const reset = document.getElementById("resetAll");
  const dialog = document.getElementById("resetDialog");
  reset.addEventListener("click", () => {
    dialog.showModal();
    document.getElementById("cancelReset").focus();
  });
  dialog.addEventListener("close", () => reset.focus());
  document.getElementById("cancelReset").addEventListener("click", () => dialog.close());
  document.getElementById("confirmReset").addEventListener("click", () => {
    dialog.close();
    status.textContent = window.ReliefSimSimulationState.resetAll()
      ? "Saved setup and this tab’s runs cleared. Preferences kept."
      : "Some simulation data could not be cleared. Check browser storage permissions.";
  });
})();
