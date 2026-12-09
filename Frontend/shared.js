document.addEventListener("DOMContentLoaded", () => {
    if (window.lucide) {
        window.lucide.createIcons();
    }

    const profileMenus = [...document.querySelectorAll(".profile-menu")];

    function closeProfileMenus(restoreFocus = false) {
        profileMenus.forEach(menu => {
            const toggle = menu.querySelector(".profile-toggle");
            const panel = menu.querySelector(".profile-dropdown");
            const wasOpen = toggle.getAttribute("aria-expanded") === "true";
            toggle.setAttribute("aria-expanded", "false");
            panel.hidden = true;
            if (restoreFocus && wasOpen) toggle.focus();
        });
    }

    profileMenus.forEach(menu => {
        const toggle = menu.querySelector(".profile-toggle");
        const panel = menu.querySelector(".profile-dropdown");
        if (!toggle || !panel) {
            throw new Error("Project information menu is missing its toggle or panel.");
        }

        const aboutSection = document.createElement("section");
        const aboutHeading = document.createElement("h2");
        aboutHeading.textContent = "About Project";
        const aboutText = document.createElement("p");
        aboutText.textContent =
            "Ginatilan ReliefSim 3D is a GIS-based 3D disaster relief simulator for distribution, route planning, and scenario analysis in Ginatilan, Cebu.";
        aboutSection.append(aboutHeading, aboutText);

        const teamSection = document.createElement("section");
        const teamHeading = document.createElement("h2");
        teamHeading.textContent = "Team Information";
        const teamName = document.createElement("p");
        teamName.textContent = "Project Team";
        const teamDetails = document.createElement("p");
        teamDetails.textContent =
            "Individual team members and roles are not listed in the project documentation.";
        teamSection.append(teamHeading, teamName, teamDetails);
        panel.append(aboutSection, teamSection);

        toggle.addEventListener("click", () => {
            const shouldOpen = toggle.getAttribute("aria-expanded") !== "true";
            closeProfileMenus();
            if (shouldOpen) {
                panel.hidden = false;
                toggle.setAttribute("aria-expanded", "true");
            }
        });
    });

    document.addEventListener("pointerdown", event => {
        if (event.target instanceof Element && !event.target.closest(".profile-menu")) {
            closeProfileMenus();
        }
    });

    document.addEventListener("focusin", event => {
        if (event.target instanceof Element && !event.target.closest(".profile-menu")) {
            closeProfileMenus();
        }
    });

    document.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;
        const openMenu = profileMenus.find(
            menu => menu.querySelector(".profile-toggle").getAttribute("aria-expanded") === "true",
        );
        if (openMenu) {
            closeProfileMenus(true);
        }
    });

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
