/* Animated hero banner: georeferenced Sentinel-2 image, real Ginatilan roads,
   Ken Burns drift, mouse parallax, spotlight, relief-route lines and click pings. */
(() => {
    "use strict";
    const hero = document.querySelector(".hero");
    const fx = hero && hero.querySelector(".hero-fx");
    if (!fx) return;

    const NS = "http://www.w3.org/2000/svg";
    const root = document.documentElement;
    const KEY = "reliefsim.dashboardFx";
    const MODES = ["subtle", "medium", "bold"];
    const IMG = {w: 960, h: 912, west: 123.30451031200009, east: 123.3892736420001,
                 south: 9.537777862000027, north: 9.617333498000065};
    const reduced = () => root.dataset.motion === "reduced";

    let mode = "medium";
    try { const saved = localStorage.getItem(KEY); if (MODES.includes(saved)) mode = saved; } catch { /* storage unavailable */ }
    root.dataset.fx = mode;

    fx.innerHTML =
        '<div class="hero-fx__kb"><div class="hero-fx__p1">' +
        `<svg class="hero-fx__map" xmlns="${NS}" preserveAspectRatio="none" viewBox="0 0 ${IMG.w} ${IMG.h}">` +
        `<image href="/assets/gis/sentinel-2-2021.png" width="${IMG.w}" height="${IMG.h}"/>` +
        '<path class="hfx-road"/><g class="hfx-routes"></g></svg></div></div>' +
        '<div class="hero-fx__p2"><i class="hfx-mist m1"></i><i class="hfx-mist m2"></i></div>' +
        '<div class="hero-fx__spot"></div><div class="hero-fx__radar"><i></i></div><div class="hero-fx__shade"></div>';

    const svg = fx.querySelector("svg");
    const roadPath = svg.querySelector(".hfx-road");
    const routesG = svg.querySelector(".hfx-routes");
    const p2 = fx.querySelector(".hero-fx__p2");
    for (let i = 0; i < 18; i++) {
        const dot = document.createElement("i");
        dot.className = "hfx-pt";
        dot.style.cssText = `left:${35 + Math.random() * 63}%;top:${30 + Math.random() * 68}%;` +
            `animation-duration:${4 + Math.random() * 5}s;animation-delay:${-Math.random() * 6}s`;
        p2.appendChild(dot);
    }

    // Intensity switch
    const sw = document.createElement("div");
    sw.className = "fx-switch";
    sw.setAttribute("role", "group");
    sw.setAttribute("aria-label", "Hero animation intensity");
    sw.innerHTML = "<span>Motion</span>" + MODES.map(m =>
        `<button type="button" data-m="${m}" aria-pressed="${m === mode}">${m[0].toUpperCase() + m.slice(1)}</button>`).join("");
    hero.appendChild(sw);
    sw.addEventListener("click", event => {
        const button = event.target.closest("button[data-m]");
        if (!button) return;
        mode = button.dataset.m;
        root.dataset.fx = mode;
        sw.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b === button)));
        try { localStorage.setItem(KEY, mode); } catch { /* ignore */ }
    });

    // Mouse parallax, spotlight, click ping
    hero.addEventListener("mousemove", event => {
        if (reduced()) return;
        const r = hero.getBoundingClientRect();
        const x = event.clientX - r.left, y = event.clientY - r.top;
        fx.style.setProperty("--mx", x + "px");
        fx.style.setProperty("--my", y + "px");
        fx.style.setProperty("--px", (x / r.width - .5).toFixed(3));
        fx.style.setProperty("--py", (y / r.height - .5).toFixed(3));
    });
    hero.addEventListener("mouseleave", () => { fx.style.setProperty("--px", 0); fx.style.setProperty("--py", 0); });
    hero.addEventListener("click", event => {
        if (reduced() || event.target.closest("button, a, .fx-switch")) return;
        const r = hero.getBoundingClientRect();
        const ping = document.createElement("i");
        ping.className = "hfx-ping";
        ping.style.left = event.clientX - r.left + "px";
        ping.style.top = event.clientY - r.top + "px";
        hero.appendChild(ping);
        ping.addEventListener("animationend", () => ping.remove());
    });
    // SVG motion runs independently of CSS animations.
    function watchMotion(panel, map) {
        let visible = true;
        function sync() {
            const paused = !visible || document.hidden || reduced();
            panel.classList.toggle("fx-paused", paused);
            if (paused) map.pauseAnimations();
            else map.unpauseAnimations();
        }
        new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            sync();
        }).observe(panel);
        document.addEventListener("visibilitychange", sync);
        new MutationObserver(sync).observe(root, {attributes: true, attributeFilter: ["data-motion"]});
        sync();
    }
    watchMotion(hero, svg);
    document.addEventListener("DOMContentLoaded", () => {
        const preview = document.querySelector(".gp-svg");
        if (preview) watchMotion(preview.closest(".gis-preview"), preview);
    });

    // Roads projected onto the image
    let lines = [];
    let view = {x: 0, y: 0, w: IMG.w, h: IMG.h};
    const project = ([lon, lat]) => [(lon - IMG.west) / (IMG.east - IMG.west) * IMG.w,
                                     (IMG.north - lat) / (IMG.north - IMG.south) * IMG.h];
    const parts = geometry => geometry.type === "LineString" ? [geometry.coordinates]
        : geometry.type === "MultiLineString" ? geometry.coordinates : [];
    const clampPoint = (p, margin) => p[0] > view.x + margin && p[0] < view.x + view.w - margin
        && p[1] > view.y + margin && p[1] < view.y + view.h - margin;
    const lengthOf = line => line.reduce((sum, p, i) => i ? sum + Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0, 0);
    const toPath = line => "M" + line.map(p => p[0].toFixed(1) + " " + p[1].toFixed(1)).join("L");

    function visibleRun(line) {
        let best = [], current = [];
        for (const p of line) {
            if (clampPoint(p, 6)) current.push(p);
            else { if (current.length > best.length) best = current; current = []; }
        }
        return current.length > best.length ? current : best;
    }

    function drawRoutes() {
        routesG.replaceChildren();
        const candidates = lines.map(visibleRun).filter(run => run.length > 4)
            .map(run => ({run, length: lengthOf(run)})).sort((a, b) => b.length - a.length);
        const chosen = [];
        for (const item of candidates) {
            if (chosen.length === 3) break;
            if (chosen.every(c => Math.hypot(c.run[0][0] - item.run[0][0], c.run[0][1] - item.run[0][1]) > 70)) chosen.push(item);
        }
        chosen.forEach(({run}, index) => {
            const group = document.createElementNS(NS, "g");
            group.setAttribute("class", "hfx-rt");
            const d = toPath(run);
            const path = document.createElementNS(NS, "path");
            path.setAttribute("class", "hfx-route");
            path.setAttribute("pathLength", "1");
            path.setAttribute("d", d);
            path.style.animationDelay = `${-index * 2.6}s`;
            const dot = document.createElementNS(NS, "circle");
            dot.setAttribute("class", "hfx-dot");
            dot.setAttribute("r", "3.2");
            const motion = document.createElementNS(NS, "animateMotion");
            motion.setAttribute("dur", `${5.5 + index}s`);
            motion.setAttribute("begin", `${-index * 1.7}s`);
            motion.setAttribute("repeatCount", "indefinite");
            motion.setAttribute("path", d);
            dot.appendChild(motion);
            const end = run[run.length - 1];
            const pulse = document.createElementNS(NS, "circle");
            pulse.setAttribute("class", "hfx-pulse");
            pulse.setAttribute("cx", end[0]); pulse.setAttribute("cy", end[1]); pulse.setAttribute("r", "5");
            const node = document.createElementNS(NS, "circle");
            node.setAttribute("class", "hfx-node");
            node.setAttribute("cx", end[0]); node.setAttribute("cy", end[1]); node.setAttribute("r", "3");
            group.append(path, pulse, node, dot);
            routesG.appendChild(group);
        });
    }

    function fit() {
        const r = fx.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const scale = Math.max(r.width / IMG.w, r.height / IMG.h);
        const w = r.width / scale, h = r.height / scale;
        view = {x: (IMG.w - w) / 2, y: (IMG.h - h) / 2, w, h};
        svg.setAttribute("viewBox", `${view.x} ${view.y} ${w} ${h}`);
        if (lines.length) drawRoutes();
    }

    let timer = 0;
    new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(fit, 120); }).observe(fx);
    fit();

    fetch("/ginatilan_roads_clipped.geojson").then(r => r.ok ? r.json() : Promise.reject(r.status)).then(data => {
        let d = "";
        for (const feature of data.features || []) {
            for (const part of parts(feature.geometry || {})) {
                const line = [];
                for (const c of part) {
                    const p = project(c);
                    const last = line[line.length - 1];
                    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1.2) line.push(p);
                }
                if (line.length < 2) continue;
                lines.push(line);
                d += toPath(line);
            }
        }
        roadPath.setAttribute("d", d);
        drawRoutes();
    }).catch(error => console.warn("Hero road overlay unavailable.", error));
})();
