
(() => {
    const preferences = window.ReliefSimPreferences;
    const themes = [...document.querySelectorAll("[data-theme-option]")];
    const motion = document.getElementById("reducedMotion");
    const status = document.getElementById("settingsStatus");

    function render() {
        const {theme, reducedMotion} = preferences.read();
        for (const button of themes) {
            const selected = button.dataset.themeOption === theme;
            button.setAttribute("aria-pressed", String(selected));
            button.classList.toggle("selected", selected);
        }
        motion.checked = reducedMotion;
    }

    function save(patch) {
        const saved = preferences.save({...preferences.read(), ...patch});
        status.textContent = saved ? "Preferences saved in this browser."
            : "Preferences applied on this page. Browser storage is unavailable.";
        render();
    }

    render();
    for (const button of themes) {
        button.addEventListener("click", () => save({theme: button.dataset.themeOption}));
    }
    motion.addEventListener("change", () => save({reducedMotion: motion.checked}));
})();
