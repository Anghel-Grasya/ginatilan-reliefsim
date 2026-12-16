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
    /* icon-buttons */
    (() => {
        // Page scripts sometimes set a button's text (Pause/Resume, Full screen/Exit...). Keep it icon-only.
        const repaint = button => {
            if (button.querySelector(":scope > .icon-label") && button.querySelector("svg, i[data-lucide]")) return;
            const label = button.textContent.trim();
            if (!label) return;
            let map = {};
            try { map = JSON.parse(button.dataset.iconMap || "{}"); } catch { map = {}; }
            const name = map[label] || button.dataset.icon;
            button.replaceChildren();
            const icon = document.createElement("i");
            icon.dataset.lucide = name;
            icon.setAttribute("aria-hidden", "true");
            const text = document.createElement("span");
            text.className = "icon-label";
            text.textContent = label;
            button.append(icon, text);
            button.dataset.tip = label;
            button.setAttribute("aria-label", label);
            window.lucide?.createIcons({root: button});
        };
        const observer = new MutationObserver(records => {
            for (const record of records) {
                const button = record.target.closest?.("[data-icon]") || record.target.parentElement?.closest("[data-icon]");
                if (button) repaint(button);
            }
        });
        for (const button of document.querySelectorAll("button[data-icon]")) {
            observer.observe(button, { childList: true, characterData: true, subtree: true });
        }
    })();
        window.lucide?.createIcons();
    });
})();


/* Floating name tags for icon-only controls: any element with data-tip="Name"
   (or data-tip-from="#selector" to copy another element's text). */
(() => {
    const style = document.createElement("style");
    style.textContent = `
.sr-label{position:absolute!important;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.ui-tip{position:fixed;z-index:10000;left:0;top:0;max-width:260px;padding:5px 9px;border-radius:7px;background:#06141c;border:1px solid #3a6577;color:#e8f3f6;font:600 12px/1.3 system-ui,sans-serif;pointer-events:none;opacity:0;transform:translateY(3px);transition:opacity .12s,transform .12s;box-shadow:0 6px 18px rgb(0 0 0/35%)}
.ui-tip.is-on{opacity:1;transform:none}
html[data-theme="light"] .ui-tip{background:#fff;color:#294750;border-color:#b9d0d4}
@media (prefers-reduced-motion:reduce){.ui-tip{transition:none}}`;
    document.head.append(style);

    const tip = document.createElement("div");
    tip.className = "ui-tip";
    tip.setAttribute("role", "tooltip");
    let timer = 0;
    const SEL = "[data-tip],[data-tip-from]";
    const label = el => el.dataset.tip
        || (el.dataset.tipFrom && document.querySelector(el.dataset.tipFrom)?.textContent.trim()) || "";

    function show(el) {
        const text = label(el);
        if (!text || el.closest(".sidebar")) return;
        clearTimeout(timer);
        const container = el.closest("dialog") || document.body;
        if (tip.parentElement !== container) container.append(tip);
        tip.hidden = false;
        tip.textContent = text;
        const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect();
        let top = r.top - t.height - 8;
        if (top < 6) top = r.bottom + 8;
        const left = Math.min(Math.max(6, r.left + r.width / 2 - t.width / 2), innerWidth - t.width - 6);
        tip.style.left = `${left}px`;
        tip.style.top = `${top}px`;
        tip.classList.add("is-on");
    }
    const hide = () => { clearTimeout(timer); tip.classList.remove("is-on"); tip.hidden = true; };

    document.addEventListener("pointerover", event => {
        const el = event.target.closest?.(SEL);
        if (el) show(el);
    });
    document.addEventListener("pointerout", event => {
        const el = event.target.closest?.(SEL);
        if (el && !el.contains(event.relatedTarget)) hide();
    });
    document.addEventListener("focusin", event => {
        const el = event.target.closest?.(SEL);
        if (el && el.matches(":focus-visible")) show(el);
    });
    document.addEventListener("focusout", hide);
    document.addEventListener("keydown", event => { if (event.key === "Escape") hide(); });
    document.addEventListener("scroll", hide, true);
    document.addEventListener("pointerdown", event => {
        if (event.pointerType === "touch") {
            const el = event.target.closest?.(SEL);
            if (el) { show(el); timer = setTimeout(hide, 1400); }
        } else hide();
    });
})();
