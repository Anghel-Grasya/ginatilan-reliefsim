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

    // Hide / Show buttons on floating panels: an eye icon, with the action as a tooltip.
    const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>';
    const EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>';
    for (const button of document.querySelectorAll(".panel-fold")) {
        const panel = button.closest(".stage-panel");
        const set = open => {
            panel.classList.toggle("is-collapsed", !open);
            button.setAttribute("aria-expanded", String(open));
            if (!button.hasAttribute("data-keep-icon")) {
                button.innerHTML = open ? EYE_OFF : EYE;
                button.dataset.tip = open ? "Hide panel" : "Show panel";
                button.setAttribute("aria-label", button.dataset.tip);
            }
        };
        const startClosed = panel.classList.contains("is-collapsed")
            || (button.hasAttribute("data-collapse-narrow") && narrow.matches);
        set(!startClosed);
        button.addEventListener("click", () => set(panel.classList.contains("is-collapsed")));
    }
});
