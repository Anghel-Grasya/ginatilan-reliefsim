/* Interactive Ginatilan GIS preview: real boundary, roads, buildings and barangays,
   toggleable animated layers, receiving points, blocked links and a detouring truck. */
(() => {
    "use strict";
    const grid = document.querySelector(".gis-preview .map-grid");
    if (!grid) return;

    const NS = "http://www.w3.org/2000/svg";
    const store = window.ReliefSimSimulationState;
    const KEY = "reliefsim.dashboardLayers";
    const LAYERS = {roads: "Road network", boundary: "Municipal boundary", buildings: "Building footprints"};
    const fmt = n => n.toFixed(1);
    const svgEl = (name, attrs = {}, parent) => {
        const node = document.createElementNS(NS, name);
        for (const key in attrs) node.setAttribute(key, attrs[key]);
        if (parent) parent.appendChild(node);
        return node;
    };
    const htmlEl = (name, className, text) => {
        const node = document.createElement(name);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    };
    const getJson = url => fetch(url).then(r => r.ok ? r.json() : Promise.reject(new Error(`${url} ${r.status}`)));

    grid.querySelector(".map-shape")?.remove();
    const legend = grid.querySelector(".map-legend");
    const north = grid.querySelector(".north");

    // Layout: map on the left, legend + info on the right.
    const svg = svgEl("svg", {class: "gp-svg", role: "img", "aria-label": "Interactive map of Ginatilan with toggleable road, boundary and building layers"});
    grid.prepend(svg);
    const side = htmlEl("div", "gp-side");
    const info = htmlEl("div", "gp-info");
    if (legend) side.appendChild(legend);
    side.appendChild(info);
    grid.appendChild(side);
    const tip = htmlEl("div", "gp-tip");
    const loading = htmlEl("div", "gp-loading", "Loading Ginatilan map data…");
    const zoomBox = htmlEl("div", "gp-zoom");
    const zoomIn = htmlEl("button", "", "+"); zoomIn.type = "button"; zoomIn.setAttribute("aria-label", "Zoom in");
    const zoomOut = htmlEl("button", "", "−"); zoomOut.type = "button"; zoomOut.setAttribute("aria-label", "Zoom out");
    zoomBox.append(zoomIn, zoomOut);
    grid.append(tip, loading, zoomBox);

    if (legend) {
        const heading = htmlEl("h4", "", "Map layers");
        legend.prepend(heading);
        const all = htmlEl("button", "legend-all", "Show all layers");
        all.type = "button";
        all.dataset.all = "1";
        legend.appendChild(all);
    }
    if (north) {
        north.setAttribute("role", "button");
        north.setAttribute("tabindex", "0");
        north.setAttribute("aria-label", "Reset map view");
    }

    // Layer state
    const layerState = {roads: true, boundary: true, buildings: true};
    try {
        const saved = JSON.parse(localStorage.getItem(KEY) || "null");
        if (saved) for (const name in layerState) if (typeof saved[name] === "boolean") layerState[name] = saved[name];
    } catch { /* ignore */ }

    function syncLayers() {
        for (const name in layerState) {
            document.getElementById("L-" + name)?.classList.toggle("is-off", !layerState[name]);
            legend?.querySelector(`[data-layer="${name}"]`)?.setAttribute("aria-pressed", String(layerState[name]));
        }
        try { localStorage.setItem(KEY, JSON.stringify(layerState)); } catch { /* ignore */ }
    }
    legend?.addEventListener("click", event => {
        const item = event.target.closest("[data-layer]");
        if (item) { layerState[item.dataset.layer] = !layerState[item.dataset.layer]; syncLayers(); return; }
        if (event.target.closest("[data-all]")) { for (const name in layerState) layerState[name] = true; syncLayers(); }
    });
    legend?.querySelectorAll("[data-layer]").forEach(item => {
        const name = item.dataset.layer;
        item.addEventListener("mouseenter", () => svg.classList.add("hl-" + name));
        item.addEventListener("mouseleave", () => svg.classList.remove("hl-" + name));
        item.addEventListener("focus", () => svg.classList.add("hl-" + name));
        item.addEventListener("blur", () => svg.classList.remove("hl-" + name));
    });

    // Info panel
    function setInfo({tag, demo = false, title, lines = []}) {
        info.replaceChildren();
        if (tag) info.appendChild(htmlEl("span", "tag" + (demo ? " demo" : ""), tag));
        if (title) info.appendChild(htmlEl("b", "", title));
        lines.forEach(([text, muted]) => info.appendChild(htmlEl("div", muted ? "mut" : "", text)));
    }
    function showTip(event, text) {
        const r = grid.getBoundingClientRect();
        tip.textContent = text;
        tip.style.left = Math.min(event.clientX - r.left + 14, r.width - 230) + "px";
        tip.style.top = Math.max(4, event.clientY - r.top - 38) + "px";
        tip.style.opacity = 1;
    }
    const hideTip = () => { tip.style.opacity = 0; };

    // Projection
    let W = 1000, H = 900, base = {x: -20, y: -20, w: 1040, h: 940}, view = {...base};
    let project = p => p;

    function clampView(v) {
        v.w = Math.max(base.w / 8, Math.min(base.w, v.w));
        v.h = v.w * base.h / base.w;
        v.x = Math.max(base.x, Math.min(base.x + base.w - v.w, v.x));
        v.y = Math.max(base.y, Math.min(base.y + base.h - v.h, v.y));
        return v;
    }
    const applyView = () => svg.setAttribute("viewBox", `${view.x} ${view.y} ${view.w} ${view.h}`);
    let raf = 0;
    function goTo(target) {
        target = clampView({...target});
        const from = {...view}, t0 = performance.now();
        cancelAnimationFrame(raf);
        const step = now => {
            const k = Math.min(1, (now - t0) / 380), e = 1 - Math.pow(1 - k, 3);
            for (const key of ["x", "y", "w", "h"]) view[key] = from[key] + (target[key] - from[key]) * e;
            applyView();
            if (k < 1) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
    }
    function zoomAt(factor, cx, cy) {
        const w = view.w * factor, h = view.h * factor;
        goTo({x: cx - (cx - view.x) * factor, y: cy - (cy - view.y) * factor, w, h});
    }
    const toMap = (clientX, clientY) => {
        const point = svg.createSVGPoint();
        point.x = clientX; point.y = clientY;
        return point.matrixTransform(svg.getScreenCTM().inverse());
    };
    const resetView = () => goTo(base);
    zoomIn.onclick = () => zoomAt(.6, view.x + view.w / 2, view.y + view.h / 2);
    zoomOut.onclick = () => zoomAt(1.6, view.x + view.w / 2, view.y + view.h / 2);
    north?.addEventListener("click", resetView);
    north?.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); resetView(); } });
    let drag = null, justDragged = false;
    svg.addEventListener("pointerdown", event => {
        if (event.target.closest(".gp-site")) return;
        drag = {x: event.clientX, y: event.clientY};
        svg.setPointerCapture(event.pointerId);
        svg.classList.add("drag");
        cancelAnimationFrame(raf);
    });
    svg.addEventListener("pointermove", event => {
        if (!drag) return;
        const scale = svg.getScreenCTM().a;
        view.x -= (event.clientX - drag.x) / scale;
        view.y -= (event.clientY - drag.y) / scale;
        drag = {x: event.clientX, y: event.clientY, moved: true};
        clampView(view); applyView(); hideTip();
    });
    const endDrag = () => { justDragged = !!drag?.moved; drag = null; svg.classList.remove("drag"); setTimeout(() => { justDragged = false; }, 0); };
    svg.addEventListener("pointerup", endDrag);
    svg.addEventListener("pointercancel", endDrag);
    svg.addEventListener("dblclick", event => { const p = toMap(event.clientX, event.clientY); zoomAt(.55, p.x, p.y); });
    svg.addEventListener("wheel", event => {
        if (!(event.ctrlKey || event.metaKey)) return;
        event.preventDefault();
        const p = toMap(event.clientX, event.clientY);
        zoomAt(event.deltaY < 0 ? .8 : 1.25, p.x, p.y);
    }, {passive: false});

    const polygons = g => !g ? [] : g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    const lineParts = g => !g ? [] : g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];

    Promise.all([getJson("/ginatilan_boundary.geojson"), getJson("/ginatilan_roads_clipped.geojson"),
                 getJson("/assets/gis/buildings.geojson"), getJson("/assets/gis/barangays.geojson")])
        .then(build)
        .catch(error => { console.warn("GIS preview unavailable.", error); loading.textContent = "Map data is unavailable."; });

    function build([boundary, roads, buildings, barangays]) {
        let west = Infinity, east = -Infinity, south = Infinity, north_ = -Infinity;
        const rings = [];
        for (const feature of boundary.features) for (const poly of polygons(feature.geometry)) for (const ring of poly) {
            rings.push(ring);
            for (const [lon, lat] of ring) { west = Math.min(west, lon); east = Math.max(east, lon); south = Math.min(south, lat); north_ = Math.max(north_, lat); }
        }
        const cos = Math.cos((south + north_) / 2 * Math.PI / 180);
        const K = 1000 / ((east - west) * cos);
        H = (north_ - south) * K;
        project = ([lon, lat]) => [(lon - west) * cos * K, (north_ - lat) * K];
        base = {x: -20, y: -20, w: W + 40, h: H + 40};
        view = {...base};
        applyView();

        const ringPath = ring => "M" + ring.map(c => project(c).map(fmt).join(" ")).join("L") + "Z";
        const polyPath = g => polygons(g).map(poly => poly.map(ringPath).join("")).join("");

        const layer = id => svgEl("g", {class: "layer is-off", id: "L-" + id}, svg);
        const boundaryLayer = layer("boundary");
        const buildingLayer = layer("buildings");
        const roadLayer = layer("roads");

        // Boundary + barangays
        const outline = rings.map(ringPath).join("");
        svgEl("path", {class: "gp-fill", d: outline}, boundaryLayer);
        for (const feature of barangays.features) {
            const name = feature.properties?.adm4_en || "Barangay";
            const path = svgEl("path", {class: "gp-brgy", d: polyPath(feature.geometry)}, boundaryLayer);
            path.addEventListener("mousemove", event => { path.classList.add("on"); showTip(event, "Barangay " + name); });
            path.addEventListener("mouseleave", () => { path.classList.remove("on"); hideTip(); });
        }
        svgEl("path", {class: "gp-glow", d: outline}, boundaryLayer);
        svgEl("path", {class: "gp-march", d: outline}, boundaryLayer);

        // Buildings (pop in as a west-to-east wave)
        let buildingCount = 0;
        for (const feature of buildings.features) {
            const d = polyPath(feature.geometry);
            if (!d) continue;
            const first = polygons(feature.geometry)[0]?.[0]?.[0];
            const x = first ? project(first)[0] : 0;
            const path = svgEl("path", {class: "gp-bld", d}, buildingLayer);
            path.style.setProperty("--d", (x / W * .9 + Math.random() * .18).toFixed(2) + "s");
            buildingCount++;
        }

        // Roads
        const roadGroup = svgEl("g", {}, roadLayer);
        const flowGroup = svgEl("g", {}, roadLayer);
        let roadCount = 0;
        roads.features.forEach((feature, index) => {
            const highway = feature.properties?.highway;
            const rank = highway === "trunk" || highway === "secondary" ? "r-major"
                : highway === "tertiary" || highway === "primary" ? "r-mid" : "r-minor";
            let d = "";
            for (const part of lineParts(feature.geometry)) {
                const pts = [];
                for (const c of part) {
                    const p = project(c), last = pts[pts.length - 1];
                    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > .9) pts.push(p);
                }
                if (pts.length > 1) d += "M" + pts.map(p => p.map(fmt).join(" ")).join("L");
            }
            if (!d) return;
            roadCount++;
            const path = svgEl("path", {class: "gp-road " + rank, d, pathLength: "1"}, roadGroup);
            path.style.setProperty("--dl", Math.min(1.1, index * .007).toFixed(3) + "s");
            if (rank !== "r-minor") svgEl("path", {class: "gp-flow", d}, flowGroup);
        });

        loading.remove();
        const summary = [`${barangays.features.length} barangays · ${roadCount} road segments · ${buildingCount} buildings`, true];
        setInfo({tag: "Real GIS data", title: "Ginatilan, Cebu", lines: [summary,
            ["Roads, boundary, buildings and barangays come from the project's bundled GIS files.", true]]});
        requestAnimationFrame(() => requestAnimationFrame(syncLayers));

        getJson("/api/world").then(world => addScenario(world, roadLayer, summary)).catch(error => console.warn("Scenario overlay unavailable.", error));
    }

    // ----- Scenario overlay: depot, receiving points, blocked links, detouring truck -----
    function addScenario(world, roadLayer, summary) {
        const nodes = world.nodes, edges = world.edges;
        const adj = Array.from({length: nodes.length}, () => []);
        edges.forEach(([u, v, m], id) => { adj[u].push([v, m, id]); adj[v].push([u, m, id]); });

        function dijkstra(src, blocked) {
            const dist = new Float64Array(nodes.length).fill(Infinity);
            const prevNode = new Int32Array(nodes.length).fill(-1), prevEdge = new Int32Array(nodes.length).fill(-1);
            const heap = [[0, src]];
            dist[src] = 0;
            const push = item => { heap.push(item); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
            const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let l = 2 * i + 1, r = l + 1, s = i; if (l < heap.length && heap[l][0] < heap[s][0]) s = l; if (r < heap.length && heap[r][0] < heap[s][0]) s = r; if (s === i) break; [heap[s], heap[i]] = [heap[i], heap[s]]; i = s; } } return top; };
            while (heap.length) {
                const [cost, u] = pop();
                if (cost > dist[u]) continue;
                for (const [v, m, id] of adj[u]) {
                    if (blocked.has(id)) continue;
                    if (cost + m < dist[v]) { dist[v] = cost + m; prevNode[v] = u; prevEdge[v] = id; push([dist[v], v]); }
                }
            }
            return {dist, prevNode, prevEdge};
        }
        function pathTo(res, dst) {
            if (!Number.isFinite(res.dist[dst])) return null;
            const list = [dst], used = [];
            for (let n = dst; res.prevNode[n] !== -1; n = res.prevNode[n]) { list.push(res.prevNode[n]); used.push(res.prevEdge[n]); }
            return {nodes: list.reverse(), edges: used.reverse(), meters: res.dist[dst]};
        }
        const validNode = n => Number.isInteger(n) && n >= 0 && n < nodes.length;

        // Choose what to show: latest run, then saved setup, then an illustrative demo.
        const state = store?.getState?.();
        const selection = state?.gisSelection;
        const run = (store?.getPreviewRuns?.() || [])[0]?.result;
        let mode = "demo", start = null, sites = [], blocked = new Set();
        const runSites = (run?.destinations || []).filter(s => validNode(s.node));
        const savedSites = (selection?.destinations || []).filter(s => validNode(s.node));
        if (validNode(run?.start) && runSites.length) {
            mode = "run"; start = run.start; sites = runSites;
            blocked = new Set((run.blocked || []).filter(id => id >= 0 && id < edges.length));
        } else if (validNode(selection?.start) && savedSites.length) {
            mode = "setup"; start = selection.start; sites = savedSites;
            blocked = new Set((selection.blocked || []).filter(id => id >= 0 && id < edges.length));
        }

        const finish = (landmarks = []) => {
            if (mode === "demo") {
                const find = text => landmarks.find(l => l.name.toLowerCase().includes(text));
                const nearest = (point, reachable) => {
                    let best = -1, bestD = Infinity;
                    const cos = Math.cos(point[1] * Math.PI / 180);
                    nodes.forEach((n, i) => {
                        if (reachable && !Number.isFinite(reachable.dist[i])) return;
                        if (!reachable && !adj[i].length) return;
                        const d = ((n[0] - point[0]) * cos) ** 2 + (n[1] - point[1]) ** 2;
                        if (d < bestD) { bestD = d; best = i; }
                    });
                    return best;
                };
                const hall = find("bulwagang");
                if (!hall) return;
                start = nearest(hall.point);
                const reach = dijkstra(start, new Set());
                sites = ["anao", "cañorong", "guiwanon"].map(key => find(key)).filter(Boolean).map(l => ({
                    node: nearest(l.point, reach), name: l.name, demand: 100}));
                if (!sites.length) return;
                const far = sites.map(s => pathTo(reach, s.node)).filter(Boolean).sort((a, b) => b.meters - a.meters)[0];
                if (far && far.edges.length > 6) {
                    const mid = far.edges[Math.floor(far.edges.length * .45)];
                    const test = dijkstra(start, new Set([mid]));
                    if (sites.every(s => Number.isFinite(test.dist[s.node]))) blocked = new Set([mid]);
                }
            }
            draw();
        };

        function draw() {
            const res = dijkstra(start, blocked);
            const routes = sites.map(s => pathTo(res, s.node));
            const point = n => project(nodes[n]);
            const poly = list => "M" + list.map(n => point(n).map(fmt).join(" ")).join("L");

            routes.forEach(route => { if (route) svgEl("path", {class: "gp-route", d: poly(route.nodes)}, roadLayer); });

            const crossed = svgEl("g", {class: "gp-x"}, roadLayer);
            for (const id of blocked) {
                const [u, v] = edges[id];
                const a = point(u), b = point(v), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
                svgEl("path", {class: "gp-block", d: `M${fmt(a[0])} ${fmt(a[1])}L${fmt(b[0])} ${fmt(b[1])}`}, crossed);
                svgEl("circle", {cx: fmt(mx), cy: fmt(my), r: "14"}, crossed);
                svgEl("path", {d: `M${fmt(mx - 5.5)} ${fmt(my - 5.5)}l11 11M${fmt(mx + 5.5)} ${fmt(my - 5.5)}l-11 11`}, crossed);
                const hit = svgEl("circle", {class: "hit", cx: fmt(mx), cy: fmt(my), r: "20"}, crossed);
                hit.addEventListener("mousemove", event => showTip(event, "Blocked road link"));
                hit.addEventListener("mouseleave", hideTip);
            }

            // Truck follows the longest reachable route out and back.
            const longest = routes.filter(Boolean).sort((a, b) => b.meters - a.meters)[0];
            if (longest) {
                const pts = longest.nodes.map(point);
                const out = pts.map(p => p.map(fmt).join(" "));
                const loop = "M" + out.join("L") + "L" + out.slice(0, -1).reverse().join("L");
                let units = 0;
                pts.forEach((p, i) => { if (i) units += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]); });
                const truck = svgEl("g", {}, roadLayer);
                svgEl("circle", {class: "gp-truck-ring", r: "22"}, truck);
                svgEl("circle", {r: "10", fill: "#fff", stroke: "#18dbc1", "stroke-width": "4"}, truck);
                svgEl("animateMotion", {dur: Math.max(12, units * 2 / 40) + "s", repeatCount: "indefinite", path: loop, rotate: "auto"}, truck);
            }

            // Depot + receiving points stay visible whichever layers are on.
            const siteLayer = svgEl("g", {class: "gp-sites"}, svg);
            const [dx, dy] = point(start);
            const depot = svgEl("g", {class: "gp-depot"}, siteLayer);
            svgEl("rect", {x: fmt(dx - 11), y: fmt(dy - 11), width: "22", height: "22", rx: "4"}, depot);
            const depotLabel = svgEl("text", {x: fmt(dx + 18), y: fmt(dy + 7)}, depot);
            depotLabel.textContent = "Depot";

            const label = mode === "run" ? "Latest run" : mode === "setup" ? "Saved setup" : "Demo · illustrative sites";
            const totalDemand = sites.reduce((sum, s) => sum + (Number.isFinite(s.demand) ? s.demand : 0), 0);
            const defaultInfo = () => setInfo({tag: label, demo: mode === "demo",
                title: `${sites.length} receiving point${sites.length === 1 ? "" : "s"}`,
                lines: [[`${totalDemand} packs total demand` + (blocked.size ? ` · ${blocked.size} blocked link${blocked.size === 1 ? "" : "s"}` : ""), false],
                    [mode === "demo" ? "No saved setup yet. Showing a demo depot, three barangay sites and a detour." : "Click a receiving point for details.", true],
                    [summary[0], true]]});
            defaultInfo();

            sites.forEach((site, i) => {
                const [x, y] = point(site.node);
                const name = site.name || `Receiving point ${i + 1}`;
                const g = svgEl("g", {class: "gp-site", tabindex: "0", role: "button", "aria-label": name}, siteLayer);
                svgEl("circle", {class: "ring", cx: fmt(x), cy: fmt(y), r: "26"}, g);
                svgEl("circle", {class: "dot", cx: fmt(x), cy: fmt(y), r: "14"}, g);
                const num = svgEl("text", {x: fmt(x), y: fmt(y + 6)}, g);
                num.textContent = String(i + 1);
                const demandText = Number.isFinite(site.demand) ? `${site.demand} packs` : "demand not set";
                g.addEventListener("mousemove", event => showTip(event, `${name} · ${demandText}`));
                g.addEventListener("mouseleave", hideTip);
                const pick = () => {
                    siteLayer.querySelectorAll(".gp-site.sel").forEach(n => n.classList.remove("sel"));
                    g.classList.add("sel");
                    const route = routes[i];
                    const lines = [[`Demand: ${demandText}`, false]];
                    if (Number.isFinite(site.delivered)) lines.push([`Delivered: ${site.delivered} of ${site.demand} packs`, false]);
                    lines.push([route ? `Route: ${(route.meters / 1000).toFixed(2)} km by road` : "No reachable route with the current closures", false]);
                    if (mode === "demo") lines.push(["Illustrative site", true]);
                    setInfo({tag: label, demo: mode === "demo", title: name, lines});
                    goTo({x: x - base.w * .25, y: y - base.h * .25, w: base.w * .5, h: base.h * .5});
                };
                g.addEventListener("click", pick);
                g.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); pick(); } });
            });
            svg.addEventListener("click", event => {
                if (event.target.closest(".gp-site") || justDragged) return;
                siteLayer.querySelectorAll(".gp-site.sel").forEach(n => n.classList.remove("sel"));
                defaultInfo();
            });
        }

        if (mode === "demo") getJson("/assets/gis/landmarks.json").then(finish).catch(() => {});
        else finish();
    }
})();
