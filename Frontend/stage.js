// Shared behaviour for the full-screen map pages (GIS Road Network, Live 3D).
document.addEventListener("DOMContentLoaded", () => {
    const body = document.body;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const narrow = window.matchMedia("(max-width: 1023px)");

    // Menu button: on desktop it hides or shows the sidebar to give the map more room.
    const menu = document.querySelector(".menu-toggle");
    if (menu) {
        if (desktop.matches) menu.setAttribute("aria-expanded", "true");
        menu.addEventListener("click", () => {
            if (!desktop.matches) return;
            const collapsed = body.classList.toggle("sidebar-collapsed");
            menu.setAttribute("aria-expanded", String(!collapsed));
        });
    }

    // Browser full screen (also hides the sidebar while active).
    const full = document.getElementById("stageFullscreen");
    if (full) {
        if (!document.fullscreenEnabled) full.hidden = true;
        full.addEventListener("click", async () => {
            try {
                if (document.fullscreenElement) await document.exitFullscreen();
                else await document.documentElement.requestFullscreen();
            } catch (error) {
                const status = document.getElementById("mapStatus");
                if (status) status.textContent = `Could not change full screen. ${error.message}`;
                else throw error;
            }
        });
        document.addEventListener("fullscreenchange", () => {
            const on = Boolean(document.fullscreenElement);
            full.textContent = on ? "Exit full screen" : "Full screen";
            body.classList.toggle("sidebar-collapsed", on);
            if (menu && desktop.matches) menu.setAttribute("aria-expanded", String(!on));
        });
    }

    // Hide / Show buttons on floating panels.
    for (const button of document.querySelectorAll(".panel-fold")) {
        const panel = button.closest(".stage-panel");
        const set = open => {
            panel.classList.toggle("is-collapsed", !open);
            button.setAttribute("aria-expanded", String(open));
            button.textContent = open ? "Hide" : "Show";
        };
        const startClosed = panel.classList.contains("is-collapsed")
            || (button.hasAttribute("data-collapse-narrow") && narrow.matches);
        set(!startClosed);
        button.addEventListener("click", () => set(panel.classList.contains("is-collapsed")));
    }
});
