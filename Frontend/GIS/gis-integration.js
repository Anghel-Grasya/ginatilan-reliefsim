import {TOUCH} from "three";
import {loadReference, loadWorld} from "../../web/api.js";
import {ROAD_STYLES} from "../../web/geo.mjs";
import {loadLandscape} from "../../web/landscape.js";
import {GISScene} from "../../web/scene.js";
import {activeDepotName, candidateName, matchesPlan, previewRoutes, receiverName, runGISPlan, VEHICLE_SPEED_KPH} from "../gis-planning.js";

const $ = id => document.getElementById(id);
const store = window.ReliefSimSimulationState;
const modes = [...document.querySelectorAll("[data-map-mode]")];
const viewButtons = [...document.querySelectorAll("[data-gis-view]")];
const color = {depot: "#8fbcff", candidate: "#c1e6ff", receiver: "#ffd278", disconnected: "#ff7d92", reference: "#c5a9ff"};
const text = (id, value) => { $(id).textContent = value; };
const modeHelp = {
    start: "Choose depot. Click an existing road to save a candidate.",
    end: "Add receiver. Click an existing road to place a receiving center.",
    block: "Block / reopen road. Click a road link to toggle a hypothetical closure.",
};
let world, scene, selection, preview;
let mode = "start", view = "roads", viewRequest = 0;
let mapAssets, assetRequest;
let revision = 0, running = false, requestFailed = false, referenceSites = [];
const coordinate = ([lon, lat]) => `${lat.toFixed(5)}° N, ${lon.toFixed(5)}° E`;
const number = value => value.toLocaleString();
const paths = () => Object.values(preview?.playback.routes ?? {});
const ready = () => selection.start !== null && selection.destinations.length > 0;
const routeByNode = () => new Map(preview?.destinations.map(site => [site.node, site]));
const totalDemand = () => selection.destinations.reduce((sum, site) => sum + site.demand, 0);
const demandValid = () => selection.destinations.every(site => Number.isInteger(site.demand) && site.demand >= 0 && site.demand <= 100000);

function renderScenario(state) {
    text("gisScenarioName", state.scenarioName.trim() || "GIS planning scenario");
    text("gisScenarioCondition", state.roadCondition);
    text("gisScenarioFleet", `${Math.min(state.vehicleCount, 10)} × ${state.vehicleType} · ${state.capacityPerVehicle} packs each`);
    text("gisScenarioStrategy", state.strategy);
    text("gisScenarioSupply", `${number(state.availablePacks)} packs in stock`);
    const speed = VEHICLE_SPEED_KPH[state.vehicleType.toLowerCase()];
    text("gisTravelAssumption", `Travel estimates use ${speed} km/h and exclude handling time.`);
}

function saveSelection() {
    const first = paths()[0];
    store.updateScenario({gisSelection: selection, selectedRoute: first
        ? {distanceM: first.distance_m, vertices: first.nodes.length} : null});
}

function setMode(next) {
    mode = next;
    for (const button of modes) {
        const selected = button.dataset.mapMode === mode;
        button.classList.toggle("active", selected);
        button.setAttribute("aria-pressed", String(selected));
    }
    renderMapInstructions();
}

function renderMapInstructions() {
    text("mapInstructions", `${modeHelp[mode]} Drag to pan and scroll to zoom.`);
}

function selectRow(kind, key, event) {
    const box = $("map").getBoundingClientRect();
    const at = event?.clientX === undefined ? [box.left + box.width / 2, box.top + box.height / 2]
        : [event.clientX, event.clientY];
    openPopover(kind, key, at[0], at[1]);
}

function redrawMarkers() {
    const depots = selection.depotCandidates.map((site, index) => ({
        node: site.node, name: candidateName(index, site), shortName: site.node === selection.start ? "W" : `W${index + 1}`,
        color: site.node === selection.start ? color.depot : color.candidate, onSelect: event => selectRow("depot", site.node, event), onContext: event => selectRow("depot", site.node, event),
    }));
    const routes = routeByNode();
    const receivers = selection.destinations.map((site, index) => ({
        node: site.node, name: receiverName(index, site), shortName: `R${index + 1}`,
        color: routes.get(site.node)?.reachable === false ? color.disconnected : color.receiver,
        onSelect: event => selectRow("receiver", site.node, event), onContext: event => selectRow("receiver", site.node, event),
    }));
    const references = referenceSites.flatMap((site, index) => site.point ? [{
        node: site.node, point: site.point, name: `2022 · ${site.name}`, shortName: `L${index + 1}`,
        color: color.reference, onSelect: event => selectRow("reference", index, event), onContext: event => selectRow("reference", index, event),
    }] : []);
    scene.showSites([...depots, ...receivers, ...references]);
}

function renderMap() {
    scene.showRoutes(paths().map(path => path.nodes));
    scene.showBlocks(selection.blocked);
    redrawMarkers();
}

function makeElement(tag, value, className = "") {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value !== undefined) element.textContent = value;
    return element;
}

function action(label, name, onClick) {
    const button = makeElement("button", label);
    button.type = "button";
    button.setAttribute("aria-label", name);
    button.onclick = onClick;
    return button;
}

function activeDepot(node) {
    selection.start = node;
    text("mapStatus", selection.destinations.length ? "Active depot changed. Checking routes."
        : "Active depot set. Choose Add receiver to place a delivery stop.");
    recalculate();
}

function renderSites() {
    $("loadGisExample").disabled = selection.start !== null || selection.destinations.length > 0 || selection.blocked.length > 0;
}

function recentResult() {
    try {
        const run = store.getPreviewRun();
        return matchesPlan(run, selection, store.getState()) ? run.result : null;
    } catch {
        return null;
    }
}

function renderRouteResults() {
    const total = totalDemand();
    const valid = demandValid();
    text("warehouseLocation", selection.start === null ? "Choose in 2D" : activeDepotName(selection));
    text("gisReceiverCount", number(selection.destinations.length));
    text("gisDemandCount", number(total));
    text("demandTotal", !valid ? "Enter whole numbers from 0 to 100,000 packs."
        : total > 100000 ? "Total assumed demand must be 100,000 packs or less." : "");
    $("runGISPlan").disabled = running || !preview || !valid || total > 100000;
    refreshPopoverRoute();
}

// ---- Right-click popover (anchored on the map, next to the clicked item) ----
let popover = null;
const closePopover = () => {
    popover = null;
    $("mapPopover").hidden = true;
    $("mapPopover").replaceChildren();
};

function routeNote(node) {
    const route = routeByNode().get(node);
    const speed = VEHICLE_SPEED_KPH[store.getState().vehicleType.toLowerCase()];
    if (!route) return {message: requestFailed ? "Route check failed" : ready() ? "Checking Python route…"
        : "Select an active dispatch depot", cls: ""};
    if (!route.reachable) return {message: selection.blocked.length ? "Unreachable with current closures"
        : "Unreachable on this road network", cls: "unreachable-route"};
    const km = route.distance_m / 1000;
    return {message: `Reachable · ${km.toFixed(2)} km · about ${Math.ceil(km / speed * 60)} min one way`, cls: "reachable-route"};
}

function refreshPopoverRoute() {
    if (!popover || popover.kind !== "receiver") return;
    const note = $("mapPopover").querySelector(".popover-route");
    if (!note) return;
    const {message, cls} = routeNote(popover.key);
    note.textContent = message;
    note.className = `popover-route ${cls}`;
    const result = new Map(recentResult()?.destinations.map(site => [site.node, site])).get(popover.key);
    const last = $("mapPopover").querySelector(".popover-last");
    if (last) last.textContent = result
        ? `Last matching run · ${number(result.delivered)} delivered · ${number(result.unmet)} remaining` : "";
}

function popoverContent() {
    const {kind, key} = popover;
    const box = makeElement("div", undefined, "popover-body");
    const head = makeElement("header");
    const close = makeElement("button", "×", "popover-close");
    close.type = "button";
    close.setAttribute("aria-label", "Close details");
    close.onclick = closePopover;
    const nameField = (site, fallback) => {
        const label = makeElement("label", "Name");
        const input = makeElement("input");
        Object.assign(input, {type: "text", maxLength: 100, value: site.name || "", placeholder: fallback});
        input.onchange = () => {
            site.name = input.value.trim();
            input.value = site.name;
            saveSelection();
            redrawMarkers();
            renderRouteResults();
            heading.textContent = site.name || fallback;
        };
        label.append(input);
        return label;
    };
    let heading;
    if (kind === "depot") {
        const index = selection.depotCandidates.findIndex(site => site.node === key);
        if (index < 0) return null;
        const site = selection.depotCandidates[index];
        const fallback = candidateName(index);
        const active = key === selection.start;
        heading = makeElement("strong", site.name || fallback);
        head.append(heading, close);
        box.append(head, makeElement("small", `${active ? "Active depot" : "Alternative depot"} · ${coordinate(world.nodes[key])}`),
            nameField(site, fallback));
        const actions = makeElement("div", undefined, "popover-actions");
        if (!active) {
            actions.append(action("Set active", `Set ${candidateName(index, site)} active`, () => {
                closePopover();
                activeDepot(key);
            }), action("Remove", `Remove ${candidateName(index, site)}`, () => {
                selection.depotCandidates.splice(index, 1);
                saveSelection();
                closePopover();
                renderSites();
                redrawMarkers();
            }));
        }
        box.append(actions);
    } else if (kind === "receiver") {
        const index = selection.destinations.findIndex(site => site.node === key);
        if (index < 0) return null;
        const site = selection.destinations[index];
        const fallback = receiverName(index);
        heading = makeElement("strong", site.name || fallback);
        head.append(heading, close);
        box.append(head, makeElement("small", `Receiving center · ${coordinate(world.nodes[key])} · Illustrative site`),
            nameField(site, fallback));
        const label = makeElement("label", "Assumed packs");
        const input = makeElement("input");
        Object.assign(input, {type: "number", min: "0", max: "100000", step: "1", required: true, value: site.demand});
        input.setAttribute("aria-label", `Assumed packs for ${receiverName(index, site)}`);
        const error = makeElement("small", "", "popover-error");
        input.oninput = () => {
            const valid = input.validity.valid && Number.isInteger(input.valueAsNumber);
            error.textContent = valid ? "" : "Enter a whole number from 0 to 100,000.";
            if (valid && site.demand !== input.valueAsNumber) {
                site.demand = input.valueAsNumber;
                saveSelection();
            }
            renderRouteResults();
        };
        label.append(input);
        box.append(label, error, makeElement("small", "", "popover-route"), makeElement("small", "", "popover-last"),
            (() => {
                const actions = makeElement("div", undefined, "popover-actions");
                actions.append(action("Remove", `Remove ${receiverName(index, site)}`, () => {
                    selection.destinations.splice(index, 1);
                    closePopover();
                    recalculate();
                }));
                return actions;
            })());
    } else if (kind === "reference") {
        const site = referenceSites[key];
        if (!site) return null;
        heading = makeElement("strong", site.name);
        head.append(heading, close);
        box.append(head, makeElement("small", "2022 LGU reference"),
            makeElement("small", site.point ? coordinate(site.point) : "Missing source coordinates"),
            makeElement("small", site.warning || (site.reachable
                ? `Reachable from the reference depot · ${(site.distance_m / 1000).toFixed(2)} km`
                : "Unreachable from the reference depot")));
        if (site.needs_verification) box.append(makeElement("small", "Source name or address needs verification."));
    } else if (kind === "road") {
        const blocked = selection.blocked.includes(key);
        heading = makeElement("strong", `Road link ${key}`);
        head.append(heading, close);
        box.append(head, makeElement("small", `Class · ${world.edges[key][3]}`),
            makeElement("small", blocked ? "Status · Hypothetical closure" : "Status · Open"));
        const actions = makeElement("div", undefined, "popover-actions");
        actions.append(action(blocked ? "Reopen road" : "Block road", blocked ? `Reopen link ${key}` : `Block link ${key}`, () => {
            closePopover();
            toggleClosure(key);
        }));
        box.append(actions);
    }
    return box;
}

function renderPopover() {
    const holder = $("mapPopover");
    const content = popover && popoverContent();
    if (!content) return closePopover();
    holder.replaceChildren(content);
    holder.hidden = false;
    const map = $("map").getBoundingClientRect();
    const pad = 8, gap = 14;
    let left = popover.x - map.left + gap, top = popover.y - map.top + gap;
    left = Math.max(pad, Math.min(left, map.width - holder.offsetWidth - pad));
    if (top + holder.offsetHeight > map.height - pad) top = popover.y - map.top - holder.offsetHeight - gap;
    top = Math.max(pad, Math.min(top, map.height - holder.offsetHeight - pad));
    holder.style.left = `${left}px`;
    holder.style.top = `${top}px`;
    refreshPopoverRoute();
}

function openPopover(kind, key, x, y) {
    popover = {kind, key, x, y};
    renderPopover();
    $("mapPopover").querySelector("input, button")?.focus({preventScroll: true});
}

function setRouteStatus(message, warning = false) {
    text("selectedRoute", message);
    $("selectedRoute").classList.toggle("unreachable-route", warning);
}

function toggleClosure(edge) {
    const previous = selection.blocked.indexOf(edge);
    if (previous === -1) selection.blocked.push(edge);
    else selection.blocked.splice(previous, 1);
    text("mapStatus", previous === -1 ? "Hypothetical closure added." : "Road link reopened.");
    recalculate();
}

function renderClosures() {
    text("gisClosureCount", number(selection.blocked.length));
    $("clearClosures").disabled = !selection.blocked.length;
}

async function recalculate() {
    const ticket = ++revision;
    preview = null;
    if (popover && popover.kind !== "receiver") closePopover();
    requestFailed = false;
    saveSelection();
    renderSites();
    renderClosures();
    renderMap();
    renderRouteResults();
    if (!ready()) {
        setRouteStatus("Choose an active depot and at least one receiver.");
        return;
    }
    setRouteStatus("Checking shortest paths in Python…");
    try {
        const result = await previewRoutes(selection, store.getState());
        if (ticket !== revision) return;
        preview = result;
        const count = preview.destinations.filter(site => site.reachable).length;
        setRouteStatus(`${count} reachable · ${preview.destinations.length - count} unreachable` +
            (count ? "" : " · No trips can reach the selected receivers."), count === 0);
        saveSelection();
    } catch (error) {
        if (ticket !== revision) return;
        requestFailed = true;
        setRouteStatus(error.message, true);
    }
    renderMap();
    renderRouteResults();
}

function pick(hit) {
    closePopover();
    if (!hit) {
        text("mapStatus", "No mapped road at that point. Zoom in and click an existing link.");
        return;
    }
    const {node, edge} = hit;
    if (mode === "block") {
        toggleClosure(edge);
        return;
    } else if (mode === "start") {
        if (selection.destinations.some(site => site.node === node)) {
            text("mapStatus", "This point is already a receiver. Choose another road point for the depot.");
            return;
        }
        if (selection.depotCandidates.some(site => site.node === node)) {
            text("mapStatus", "This road point is already a saved depot. Right-click it for details.");
            return;
        }
        selection.depotCandidates.push({node, name: ""});
        if (selection.start === null) {
            activeDepot(node);
        } else {
            saveSelection();
            renderSites();
            redrawMarkers();
            text("mapStatus", "Alternative saved. Right-click it and choose Set active to route from it.");
        }
        return;
    } else {
        if (selection.depotCandidates.some(site => site.node === node) || selection.destinations.some(site => site.node === node)) {
            text("mapStatus", "Already selected. Choose a different road point to add a receiver.");
            return;
        }
        selection.destinations.push({node, demand: 100, name: ""});
        text("mapStatus", `${receiverName(selection.destinations.length - 1)} added with 100 assumed packs.`);
    }
    recalculate();
}

async function inspectReference() {
    const button = $("loadReferenceSites");
    button.disabled = true;
    text("referenceStatus", "Checking the local LGU reference kit…");
    try {
        const reference = await loadReference({scenario: "odette", assume_demand: false});
        referenceSites = reference.receiving;
        const coordinates = reference.facilities.filter(site => site.has_coordinates).length;
        text("referenceStatus", `${reference.facility_year} inventory: ${reference.facilities.length} records, ` +
            `${coordinates} with coordinates. Showing ${referenceSites.length} vetted scenario candidates. Right-click a purple marker for details.`);
        redrawMarkers();
    } catch (error) {
        text("referenceStatus", error.message);
    } finally {
        button.disabled = false;
    }
}

async function startRun() {
    if (!preview || running || totalDemand() > 100000 || !demandValid()) return;
    const ticket = revision;
    running = true;
    renderRouteResults();
    text("gisRunStatus", "Running the selected plan in Python…");
    try {
        const run = await runGISPlan(selection, store.getState());
        if (ticket !== revision || !matchesPlan(run, selection, store.getState())) {
            text("gisRunStatus", "The plan changed while Python was running. Run it again.");
            return;
        }
        store.savePreviewRun(run);
        location.assign("../Live%20Simulation/live-simulation.html");
    } catch (error) {
        text("gisRunStatus", `Could not start playback. ${error.message}`);
    } finally {
        running = false;
        renderRouteResults();
    }
}

function createScene() {
    const canvas = makeElement("canvas");
    canvas.setAttribute("aria-label", "North-up Ginatilan road network");
    const labels = makeElement("div", undefined, "gis-labels");
    labels.id = "sceneLabels";
    $("gisRoads").replaceChildren(canvas, labels);
    return new GISScene(canvas, labels, world, pick);
}

function showView(next, message) {
    view = next;
    for (const button of viewButtons) {
        button.setAttribute("aria-pressed", String(button.dataset.gisView === next));
    }
    scene.setFlatImagery(next === "satellite" ? mapAssets : null);
    text("mapStatus", message);
}

function loadMapAssets() {
    if (mapAssets) return mapAssets;
    if (!assetRequest) {
        assetRequest = loadLandscape(world, () => {}, {includeBuildings: false})
            .then(context => {
                if (context?.texture) mapAssets = context;
                return mapAssets;
            })
            .finally(() => { assetRequest = null; });
    }
    return assetRequest;
}

async function switchView(next) {
    const request = ++viewRequest;
    const satelliteButton = $("gisSatelliteView");
    if (next === "roads") {
        satelliteButton.removeAttribute("aria-busy");
        showView(next, "North-up road map.");
        return;
    }
    satelliteButton.setAttribute("aria-busy", "true");
    text("mapStatus", "Loading satellite imagery…");
    try {
        const context = await loadMapAssets();
        if (request !== viewRequest) return;
        if (context) showView(next, "North-up satellite map.");
        else text("mapStatus", "Satellite imagery is unavailable. The 2D road map is available.");
    } catch (error) {
        if (request === viewRequest) text("mapStatus", `Satellite imagery unavailable. ${error.message}`);
    } finally {
        if (request === viewRequest) satelliteButton.removeAttribute("aria-busy");
    }
}

async function initialize() {
    try {
        world = await loadWorld();
        selection = store.getGISSelection(world);
        scene = createScene();
        scene.reportEmptyPicks = true;
        scene.controls.enableRotate = false;
        scene.controls.mouseButtons.LEFT = scene.controls.mouseButtons.RIGHT;
        scene.controls.touches.ONE = TOUCH.PAN;
        let rightDown = null;
        scene.canvas.addEventListener("pointerdown", event => {
            rightDown = event.button === 2 ? [event.clientX, event.clientY] : null;
        });
        scene.canvas.addEventListener("contextmenu", event => {
            event.preventDefault();
            const dragged = rightDown && Math.hypot(event.clientX - rightDown[0], event.clientY - rightDown[1]) > 5;
            rightDown = null;
            if (dragged) return;
            const hit = scene.pick(event.clientX, event.clientY);
            if (hit) openPopover("road", hit.edge, event.clientX, event.clientY);
            else closePopover();
        });
        scene.setView("top");
        text("gisRoadCount", number(world.metadata.road_features));
        text("gisComponentCount", number(world.metadata.component_sizes.length));
        for (const [type, style] of Object.entries(ROAD_STYLES)) {
            if (!world.metadata.road_classes[type]) continue;
            const chip = makeElement("span", type);
            const dot = makeElement("i");
            dot.style.backgroundColor = style.color;
            chip.prepend(dot);
            $("roadLegend").append(chip);
        }
        for (const control of document.querySelectorAll("[data-map-control]")) control.disabled = false;
        showView("roads", "Map ready · north up.");
        setMode(mode);
        recalculate();
    } catch (error) {
        text("mapStatus", `Road network unavailable. ${error.message}`);
    }
}

for (const button of modes) button.onclick = () => setMode(button.dataset.mapMode);
for (const button of viewButtons) button.onclick = () => switchView(button.dataset.gisView);
$("gisZoomIn").onclick = () => scene.zoom(1.35);
$("gisZoomOut").onclick = () => scene.zoom(1 / 1.35);
$("gisFit").onclick = () => scene.setView("top");
$("clearClosures").onclick = () => {
    selection.blocked = [];
    text("mapStatus", "Hypothetical closures cleared.");
    recalculate();
};
$("loadGisExample").onclick = () => {
    selection.start = world.demo.start;
    selection.depotCandidates = [{node: world.demo.start, name: "Connected example depot"}];
    selection.destinations = [{node: world.demo.end, demand: 100, name: "Connected example receiver"}];
    recalculate();
};
$("recalculateRoutes").onclick = recalculate;
$("runGISPlan").onclick = startRun;
$("loadReferenceSites").onclick = inspectReference;
document.addEventListener("keydown", event => { if (event.key === "Escape") closePopover(); });
document.addEventListener("pointerdown", event => {
    if (popover && !event.target.closest("#mapPopover, .scene-label")) closePopover();
});
store.subscribe(renderScenario);
renderScenario(store.getState());
window.ReliefSimGISIntegration = Object.freeze({
    roadNodeScreen: node => scene?.roadNodeScreen(node),
    routePaths: () => preview?.playback.routes ?? {},
    viewState: () => {
        if (!scene) return null;
        const {position, target, zoom} = scene.cameraPose();
        return {view, position: position.toArray(), target: target.toArray(), zoom,
            projection: scene.camera.type, elevationRange: scene.frameBounds.max.y - scene.frameBounds.min.y,
            imagery: Boolean(scene.flatImagery?.visible),
            routeCount: scene.routeLayer.children.length, closureCount: scene.blockLayer.children.length};
    },
});
window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
initialize();
