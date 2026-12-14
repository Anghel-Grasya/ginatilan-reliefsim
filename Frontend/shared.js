
(() => {
    const key = "reliefsim.preferences";
    const normalize = value => ({
        theme: value?.theme === "light" ? "light" : "dark",
        reducedMotion: value?.reducedMotion === true,
    });

    let preferences = normalize();
    try {
        preferences = normalize(JSON.parse(localStorage.getItem(key)));
    } catch {
        // Defaults work if the stored value cannot be read.
    }

    function applyPreferences() {
        document.documentElement.dataset.theme = preferences.theme;
        document.documentElement.dataset.motion = preferences.reducedMotion ? "reduced" : "normal";
    }

    applyPreferences();
    window.ReliefSimPreferences = Object.freeze({
        read: () => ({...preferences}),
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

    const mainLinks = [
        ["Dashboard", "Dashboard/dashboard.html", "house"],
        ["Simulation Setup", "simulationSetup/simulation.html", "sliders-horizontal"],
        ["GIS Road Network", "GIS/gis.html", "map"],
        ["Live 3D Simulation", "Live%20Simulation/live-simulation.html", "circle-play"],
        ["Results", "results.html", "chart-no-axes-column-increasing"],
        ["Scenario Comparison", "comparison.html", "layers"],
    ];
    const systemLinks = [
        ["About the Project", "about.html", "info"],
        ["Settings", "settings.html", "settings"],
    ];

    function navigation(links, label) {
        const entries = links.map(([name, file, icon]) => {
            const href = "/Frontend/" + file;
            const active = location.pathname === href ? ' class="active" aria-current="page"' : "";
            return `<a href="${href}"${active}><i data-lucide="${icon}" aria-hidden="true"></i>${name}</a>`;
        }).join("");
        return `<nav aria-label="${label} navigation">${entries}</nav>`;
    }

    document.addEventListener("DOMContentLoaded", () => {
        const sidebar = document.getElementById("sidebar");
        const menuButton = document.querySelector(".menu-toggle");
        if (sidebar && menuButton) {
            sidebar.innerHTML = `
                <a class="logo" href="/Frontend/Dashboard/dashboard.html" aria-label="Ginatilan ReliefSim 3D Dashboard">
                    <i data-lucide="map" aria-hidden="true"></i>
                    <div><h2>Ginatilan</h2><span>ReliefSim 3D</span></div>
                </a>
                <p class="menu-title">MAIN</p>${navigation(mainLinks, "Main")}
                <p class="menu-title system">SYSTEM</p>${navigation(systemLinks, "System")}
            `;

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
                    const active = sidebar.querySelector('[aria-current="page"]') ?? sidebar.querySelector("a");
                    active.focus({preventScroll: true});
                } else if (restoreFocus) {
                    menuButton.focus({preventScroll: true});
                }
            }

            setOpen(false);
            menuButton.addEventListener("click", () => setOpen(!document.body.classList.contains("nav-open")));
            backdrop.addEventListener("click", () => setOpen(false, true));
            sidebar.addEventListener("click", event => {
                if (event.target.closest("a[href]")) setOpen(false);
            });
            document.addEventListener("keydown", event => {
                if (event.key === "Escape" && document.body.classList.contains("nav-open")) setOpen(false, true);
            });
            mobile.addEventListener("change", () => setOpen(false));
        }
        window.lucide?.createIcons();
    });
})();
