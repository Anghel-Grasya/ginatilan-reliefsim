const reliefSimPreferences = (() => {
    try {
        return JSON.parse(localStorage.getItem("reliefsim.preferences") || "{}");
    } catch {
        return {};
    }
})();
// ReliefSim uses a dark theme. Ignore legacy light-theme preferences.
document.documentElement.dataset.theme = "dark";
const supportedReliefSimAccents = ["teal", "ocean", "lavender", "amber"];
document.documentElement.dataset.accent = supportedReliefSimAccents.includes(reliefSimPreferences.accent)
    ? reliefSimPreferences.accent
    : "teal";
const reliefSimReducedMotionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
const syncReliefSimMotion = () => {
    document.documentElement.dataset.motion = reliefSimPreferences.reducedMotion || reliefSimReducedMotionQuery?.matches
        ? "reduced"
        : "normal";
};
syncReliefSimMotion();
reliefSimReducedMotionQuery?.addEventListener?.("change", syncReliefSimMotion);

function replayPageTransition(main) {
    if (document.documentElement.dataset.motion === "reduced") {
        main.classList.remove("page-content-enter");
        return;
    }
    main.classList.remove("page-content-enter");
    void main.offsetWidth;
    main.classList.add("page-content-enter");
}

document.addEventListener("DOMContentLoaded", () => {

    const pageMain = document.querySelector("main.content, main.main, main.about-main");
    if (pageMain) {
        pageMain.classList.add("page-content-enter");
        window.addEventListener("pageshow", event => {
            if (event.persisted) replayPageTransition(pageMain);
        });
    }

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
