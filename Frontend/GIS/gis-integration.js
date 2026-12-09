import {TOUCH} from "three";
import {loadReference, loadWorld} from "../../web/api.js";
import {ROAD_STYLES} from "../../web/geo.mjs";
import {loadLandscape} from "../../web/landscape.js";
import {GISScene} from "../../web/scene.js";
import {activeDepotName, candidateName, matchesPlan, previewRoutes, receiverName, runGISPlan, VEHICLE_SPEED_KPH} from "../gis-planning.js";

const $ = id => document.getElementById(id);
const store = window.ReliefSimSimulationState;
const modes = [...document.querySelectorAll("[data-map-mode]")];
const color = {depot: "#8fbcff", candidate: "#c1e6ff", receiver: "#ffd278", disconnected: "#ff7d92", reference: "#c5a9ff"};
const text = (id, value) => { $(id).textContent = value; };
const scenes = {};
let world, selection, preview;
let mode = "start", view = "roads", intendedView = "roads", terrainLoading, terrainStatus;
let revision = 0, running = false, requestFailed = false, referenceSites = [];
const coordinate = ([lon, lat]) => `${lat.toFixed(5)}° N, ${lon.toFixed(5)}° E`;
const number = value => value.toLocaleString();
const paths = () => Object.values(preview?.playback.routes ?? {});
const ready = () => selection.start !== null && selection.destinations.length > 0;
const routeByNode = () => new Map(preview?.destinations.map(site => [site.node, site]));
const totalDemand = () => selection.destinations.reduce((sum, site) => sum + site.demand, 0);
const demandFields = () => [...$("receiverList").querySelectorAll('input[type="number"]')];

function renderScenario(state) {
    $("scenarioCondition").value = state.roadCondition;
    const fleet = `${Math.min(state.vehicleCount, 10)} × ${state.vehicleType}`;
    const speed = VEHICLE_SPEED_KPH[state.vehicleType.toLowerCase()];
    text("scenarioSummary", `${state.scenarioName} · ${fleet} · ${state.capacityPerVehicle} packs each · ${number(state.availablePacks)} packs in stock · ${state.strategy}. Route estimates use ${speed} km/h and exclude handling time.`);
}

function saveSelection() {
    const first = paths()[0];
    store.updateScenario({gisSelection: selection, selectedRoute: first
        ? {distanceM: first.distance_m, vertices: first.nodes.length} : null});
    text("gisClosureCount", number(selection.blocked.length));
}

function setMode(next) {
    mode = next;
    for (const button of modes) {
        const selected = button.dataset.mapMode === mode;
        button.classList.toggle("active", selected);
        button.setAttribute("aria-pressed", String(selected));
    }
}

function selectRow(id) {
    const row = $(id);
    if (!row) return;
    const panel = row.closest("details");
    if (panel) panel.open = true;
    row.focus({preventScroll: true});
    row.scrollIntoView({block: "nearest"});
}

function redrawMarkers() {
    const depots = selection.depotCandidates.map((site, index) => ({
        node: site.node, name: candidateName(index, site), shortName: site.node === selection.start ? "W" : `W${index + 1}`,
        color: site.node === selection.start ? color.depot : color.candidate, onSelect: () => selectRow(`depot-${site.node}`),
    }));
    const routes = routeByNode();
    const receivers = selection.destinations.map((site, index) => ({
        node: site.node, name: receiverName(index, site), shortName: `R${index + 1}`,
        color: routes.get(site.node)?.reachable === false ? color.disconnected : color.receiver,
        onSelect: () => selectRow(`receiver-${site.node}`),
    }));
    const references = referenceSites.flatMap((site, index) => site.point ? [{
        node: site.node, point: site.point, name: `2022 · ${site.name}`, shortName: `L${index + 1}`,
        color: color.reference, onSelect: () => selectRow(`reference-${index}`),
    }] : []);
    scenes[view].showSites([...depots, ...receivers, ...references]);
}

function renderMap() {
    scenes[view].showRoutes(paths().map(path => path.nodes));
    scenes[view].showBlocks(selection.blocked);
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

function locationRow(id, node, name, site) {
    const item = makeElement("li", undefined, "receiver-row");
    item.id = id;
    item.tabIndex = -1;
    const heading = makeElement("strong", name);
    const label = makeElement("label", "Location name");
    const input = makeElement("input");
    Object.assign(input, {type: "text", maxLength: 100, value: site.name || "", placeholder: name});
    input.onchange = () => {
        site.name = input.value.trim();
        heading.textContent = site.name || name;
        saveSelection();
        text("warehouseLocation", selection.start === null ? "No active dispatch depot" : activeDepotName(selection));
        renderRouteResults();
        redrawMarkers();
    };
    label.append(input);
    item.append(heading, makeElement("small", `${coordinate(world.nodes[node])} · Illustrative planning point`), label);
    return item;
}

function activeDepot(node) {
    selection.start = node;
    text("mapStatus", "Active dispatch depot updated. Checking routes from this location.");
    recalculate();
}

function renderSites() {
    text("warehouseLocation", selection.start === null ? "No active dispatch depot" : activeDepotName(selection));
    $("depotList").replaceChildren(...selection.depotCandidates.map((site, index) => {
        const name = candidateName(index);
        const item = locationRow(`depot-${site.node}`, site.node, name, site);
        item.firstChild.textContent = candidateName(index, site);
        if (site.node === selection.start) item.append(makeElement("small", "Active dispatch depot", "reachable-route"));
        else item.append(action("Set active", `Set ${candidateName(index, site)} active`, () => activeDepot(site.node)),
            action("Remove candidate", `Remove ${candidateName(index, site)}`, () => {
                selection.depotCandidates.splice(index, 1);
                saveSelection();
                renderSites();
                renderRouteResults();
                redrawMarkers();
            }));
        return item;
    }));
    const list = $("receiverList");
    list.replaceChildren();
    if (!selection.destinations.length) list.append(makeElement("li", "Choose Add receiver, then click a road."));
    for (const [index, site] of selection.destinations.entries()) {
        const {node, demand} = site;
        const name = receiverName(index, site);
        const item = locationRow(`receiver-${node}`, node, receiverName(index), site);
        item.firstChild.textContent = name;
        const controls = makeElement("div", undefined, "receiver-controls");
        const label = makeElement("label", "Assumed packs");
        const input = makeElement("input");
        Object.assign(input, {type: "number", min: "0", max: "100000", step: "1", required: true, value: demand});
        input.setAttribute("aria-label", `Assumed packs for ${name}`);
        input.oninput = () => {
            if (input.validity.valid && site.demand !== input.valueAsNumber) {
                site.demand = input.valueAsNumber;
                saveSelection();
            }
            renderRouteResults();
        };
        label.append(input);
        const remove = action("Remove", `Remove ${name}`, () => {
            selection.destinations.splice(index, 1);
            recalculate();
        });
        controls.append(label, remove);
        item.append(controls, makeElement("small", "", "receiver-route"), makeElement("small", "", "receiver-result"));
        list.append(item);
    }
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
    const valid = demandFields().every(field => field.validity.valid);
    text("demandTotal", !valid ? "Enter whole numbers from 0 to 100,000 packs."
        : total > 100000 ? "Total assumed demand must be 100,000 packs or less."
        : `${number(total)} assumed packs across ${selection.destinations.length} selected receivers`);
    $("runGISPlan").disabled = running || !preview || !valid || total > 100000;
    const routes = routeByNode();
    const results = new Map(recentResult()?.destinations.map(site => [site.node, site]));
    const speed = VEHICLE_SPEED_KPH[store.getState().vehicleType.toLowerCase()];
    for (const {node} of selection.destinations) {
        const row = $(`receiver-${node}`);
        const route = routes.get(node);
        const note = row.querySelector(".receiver-route");
        const km = route?.distance_m / 1000;
        note.textContent = route ? (route.reachable ? `Reachable · ${km.toFixed(2)} km · about ${Math.ceil(km / speed * 60)} min one way`
            : "Unreachable with these road links") : requestFailed ? "Route check failed"
            : ready() ? "Checking Python route…" : "Select an active dispatch depot";
        note.classList.toggle("unreachable-route", route?.reachable === false);
        note.classList.toggle("reachable-route", route?.reachable === true);
        const result = results.get(node);
        row.querySelector(".receiver-result").textContent = result
            ? `Last matching run · ${number(result.delivered)} delivered · ${number(result.unmet)} remaining` : "";
    }
}

async function recalculate() {
    const ticket = ++revision;
    preview = null;
    requestFailed = false;
    saveSelection();
    renderSites();
    renderMap();
    renderRouteResults();
    if (!ready()) {
        text("selectedRoute", "Choose an active depot and at least one receiver.");
        return;
    }
    text("selectedRoute", "Checking shortest paths in Python…");
    try {
        const result = await previewRoutes(selection, store.getState());
        if (ticket !== revision) return;
        preview = result;
        const count = preview.destinations.filter(site => site.reachable).length;
        text("selectedRoute", `${count} reachable · ${preview.destinations.length - count} unreachable` +
            (count ? " · Green paths come from Python." : " · The run will dispatch no trips."));
        saveSelection();
    } catch (error) {
        if (ticket !== revision) return;
        requestFailed = true;
        text("selectedRoute", error.message);
    }
    renderMap();
    renderRouteResults();
}

function pick(hit) {
    if (view !== "roads") return;
    if (!hit) {
        text("mapStatus", "No mapped road at that point. Zoom in and click an existing link.");
        return;
    }
    const {node, edge} = hit;
    text("lastRoadClass", world.edges[edge][3]);
    if (mode === "block") {
        const previous = selection.blocked.indexOf(edge);
        if (previous === -1) selection.blocked.push(edge);
        else selection.blocked.splice(previous, 1);
        text("mapStatus", previous === -1 ? "Hypothetical closure added." : "Road link reopened.");
    } else if (mode === "start") {
        if (selection.destinations.some(site => site.node === node)) {
            text("mapStatus", "This point is already a receiver. Choose another road point for the depot.");
            return;
        }
        if (!selection.depotCandidates.some(site => site.node === node)) selection.depotCandidates.push({node, name: ""});
        activeDepot(node);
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
            `${coordinates} with coordinates. Showing ${referenceSites.length} vetted scenario candidates for inspection.`);
        $("referenceList").replaceChildren(...referenceSites.map((site, index) => {
            const item = makeElement("li", undefined, "receiver-row");
            item.id = `reference-${index}`;
            item.tabIndex = -1;
            item.append(makeElement("strong", site.name),
                makeElement("small", site.point ? coordinate(site.point) : "Missing source coordinates"),
                makeElement("small", site.warning || (site.reachable
                    ? `Reachable from the reference depot · ${(site.distance_m / 1000).toFixed(2)} km`
                    : "Unreachable from the reference depot")));
            if (site.needs_verification) item.append(makeElement("small", "Source name or address needs verification."));
            return item;
        }));
        redrawMarkers();
    } catch (error) {
        text("referenceStatus", error.message);
    } finally {
        button.disabled = false;
    }
}

async function startRun() {
    if (!preview || running || totalDemand() > 100000 || !demandFields().every(field => field.reportValidity())) return;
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

function createScene(key, context = null) {
    const host = $(key === "roads" ? "gisRoads" : "gisTerrain");
    const canvas = makeElement("canvas");
    canvas.setAttribute("aria-label", key === "roads" ? "North-up Ginatilan road network" : "Interactive Ginatilan terrain");
    const labels = makeElement("div", undefined, "gis-labels");
    if (key === "roads") labels.id = "sceneLabels";
    host.replaceChildren(canvas, labels);
    return new GISScene(canvas, labels, world, key === "roads" ? pick : () => {}, context);
}

function showView(next, message) {
    view = next;
    const terrain = next === "terrain";
    $("gisRoads").hidden = terrain;
    $("gisTerrain").hidden = !terrain;
    $("gisTerrainCamera").hidden = !terrain;
    $("gisRoadView").setAttribute("aria-pressed", String(!terrain));
    $("gisTerrainView").setAttribute("aria-pressed", String(terrain));
    text("mapInstructions", terrain ? "Drag to orbit · right-drag to pan · scroll or pinch to zoom. Edit roads and facilities in 2D."
        : "Drag to pan · scroll or pinch to zoom · click a road to apply the selected action.");
    text("mapStatus", message);
    scenes[next].resize();
    renderMap();
}

async function switchView(next) {
    intendedView = next;
    if (next === "roads") {
        showView("roads", "Map ready · north up.");
        return;
    }
    if (scenes.terrain) {
        showView("terrain", terrainStatus);
        return;
    }
    if (terrainLoading) return;
    text("mapStatus", "Loading local elevation, satellite imagery and building footprints…");
    const notices = [];
    terrainLoading = loadLandscape(world, message => notices.push(message));
    $("gisTerrainView").setAttribute("aria-busy", "true");
    try {
        const context = await terrainLoading;
        if (context) scenes.terrain = createScene("terrain", context);
        terrainStatus = notices.join(" ") || "Terrain ready.";
        if (intendedView === "terrain") {
            if (scenes.terrain) showView("terrain", terrainStatus);
            else text("mapStatus", notices.join(" "));
        }
    } catch (error) {
        $("gisTerrain").replaceChildren();
        if (intendedView === "terrain") text("mapStatus", `Terrain unavailable. The 2D map is ready. ${error.message}`);
    } finally {
        terrainLoading = null;
        $("gisTerrainView").removeAttribute("aria-busy");
    }
}

async function initialize() {
    try {
        world = await loadWorld();
        selection = store.getGISSelection(world);
        const scene = scenes.roads = createScene("roads");
        scene.reportEmptyPicks = true;
        scene.controls.enableRotate = false;
        scene.controls.mouseButtons.LEFT = scene.controls.mouseButtons.RIGHT;
        scene.controls.touches.ONE = TOUCH.PAN;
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

for (const button of modes) button.onclick = () => {
    setMode(button.dataset.mapMode);
    if (intendedView !== "roads") switchView("roads");
};
$("gisRoadView").onclick = () => switchView("roads");
$("gisTerrainView").onclick = () => switchView("terrain");
$("gisZoomIn").onclick = () => scenes[view].zoom(1.35);
$("gisZoomOut").onclick = () => scenes[view].zoom(1 / 1.35);
$("gisFit").onclick = () => scenes[view].setView(view === "roads" ? "top" : "iso");
$("gisIso").onclick = () => scenes.terrain.setView("iso", true);
$("gisTop").onclick = () => scenes.terrain.setView("top", true);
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
$("scenarioCondition").onchange = event => store.updateRoadCondition(event.currentTarget.value);
store.subscribe(renderScenario);
renderScenario(store.getState());
window.ReliefSimGISIntegration = Object.freeze({
    roadNodeScreen: node => scenes[view]?.roadNodeScreen(node),
    routePaths: () => preview?.playback.routes ?? {},
    viewState: () => {
        const scene = scenes[view];
        if (!scene) return null;
        const {position, target, zoom} = scene.cameraPose();
        return {view, position: position.toArray(), target: target.toArray(), zoom,
            imagery: Boolean(scene.context?.texture), buildings: scene.context?.buildings.features.length ?? 0,
            trees: scene.trees ?? 0, frames: scene.frames ?? 0,
            routeCount: scene.routeLayer.children.length, closureCount: scene.blockLayer.children.length};
    },
});
window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
initialize();
