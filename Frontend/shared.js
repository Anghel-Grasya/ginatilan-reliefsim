const reliefSimPreferences = (() => {
    try {
        return JSON.parse(localStorage.getItem("reliefsim.preferences") || "{}");
    } catch {
        return {};
    }
})();
document.documentElement.dataset.theme = reliefSimPreferences.theme === "light" ? "light" : "dark";
document.documentElement.dataset.motion = reliefSimPreferences.reducedMotion ? "reduced" : "normal";

document.addEventListener("DOMContentLoaded", () => {

    if (window.lucide) {
        window.lucide.createIcons();
    }

    const menuButton = document.querySelector(".menu-toggle");
    const sidebar = document.querySelector(".sidebar");
    if (!menuButton || !sidebar) return;

    const backdrop = document.createElement("button");
    backdrop.className = "nav-backdrop";
    backdrop.type = "button";
    backdrop.setAttribute("aria-label", "Close navigation");
    document.body.appendChild(backdrop);

    const closeNavigation = () => {
        document.body.classList.remove("nav-open");
        menuButton.setAttribute("aria-expanded", "false");
    };

    menuButton.addEventListener("click", () => {
        const isOpen = document.body.classList.toggle("nav-open");
        menuButton.setAttribute("aria-expanded", String(isOpen));
    });

    backdrop.addEventListener("click", closeNavigation);
    sidebar.querySelectorAll("a[href]").forEach((link) => {
        link.addEventListener("click", closeNavigation);
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") closeNavigation();
    });
});
