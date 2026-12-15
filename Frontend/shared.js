(() => {
    const key = "reliefsim.preferences";
    const accents = ["teal", "ocean", "lavender", "amber"];
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const normalize = value => ({
        theme: value?.theme === "light" ? "light" : "dark",
        accent: accents.includes(value?.accent) ? value.accent : "teal",
        reducedMotion: value?.reducedMotion === true,
    });
    let preferences = normalize();
    try {
        preferences = normalize(JSON.parse(localStorage.getItem(key)));
    } catch {
        // Keep the defaults if storage is unavailable or contains invalid JSON.
    }

    function applyPreferences() {
        document.documentElement.dataset.theme = preferences.theme;
        document.documentElement.dataset.accent = preferences.accent;
        document.documentElement.dataset.motion = preferences.reducedMotion || reducedMotion.matches ? "reduced" : "normal";
    }

    applyPreferences();
    reducedMotion.addEventListener("change", applyPreferences);
    window.ReliefSimPreferences = Object.freeze({
        read: () => ({ ...preferences }),
        save(value) {
            preferences = normalize(value);
            applyPreferences();
            try {
                localStorage.setItem(key, JSON.stringify(preferences));
                return true;
            } catch {
                return false;
            }
        },
    });

    document.addEventListener("DOMContentLoaded", () => {
        const menuButton = document.querySelector(".menu-toggle");
        const sidebar = document.getElementById("sidebar");
        if (menuButton && sidebar) {
            const mobile = matchMedia("(max-width: 1023px)");
            const backdrop = document.createElement("button");
            backdrop.className = "nav-backdrop";
            backdrop.type = "button";
            backdrop.setAttribute("aria-label", "Close navigation");
            backdrop.tabIndex = -1;
            document.body.appendChild(backdrop);

            function setOpen(open, restoreFocus = false) {
                document.body.classList.toggle("nav-open", open);
                menuButton.setAttribute("aria-expanded", String(open));
                sidebar.inert = mobile.matches && !open;
                backdrop.hidden = !open;
                if (open) {
                    sidebar.querySelector('[aria-current="page"]')?.focus({ preventScroll: true });
                } else if (restoreFocus) {
                    menuButton.focus({ preventScroll: true });
                }
            }

            setOpen(false);
            menuButton.addEventListener("click", () => setOpen(sidebar.inert, true));
            backdrop.addEventListener("click", () => setOpen(false, true));
            sidebar.addEventListener("click", event => {
                if (mobile.matches && event.target.closest("a[href]")) setOpen(false, true);
            });
            document.addEventListener("keydown", event => {
                if (event.key === "Escape" && !backdrop.hidden) setOpen(false, true);
            });
            mobile.addEventListener("change", () => setOpen(false));
            document.body.classList.add("nav-enhanced");
        }
        const project = document.querySelector(".project-menu");
        if (project) {
            const closeOutside = event => {
                if (!project.contains(event.target)) project.open = false;
            };
            document.addEventListener("pointerdown", closeOutside);
            document.addEventListener("focusin", closeOutside);
            document.addEventListener("keydown", event => {
                if (event.key === "Escape" && project.open) {
                    project.open = false;
                    project.querySelector("summary").focus();
                }
            });
        }
        window.lucide?.createIcons();
    });
})();
