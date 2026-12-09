import {TOUCH} from "three";
import {loadReference, loadWorld} from "../../web/api.js";
import {ROAD_STYLES} from "../../web/geo.mjs";
import {GISScene} from "../../web/scene.js";
import {matchesPlan, previewRoutes, receiverName, runGISPlan} from "../gis-planning.js";

const $ = id => document.getElementById(id);
const store = window.ReliefSimSimulationState;
const modes = [...document.querySelectorAll("[data-map-mode]")];
const color = {depot: "#8fbcff", receiver: "#ffd278", disconnected: "#ff7d92", reference: "#c5a9ff"};
const text = (id, value) => { $(id).textContent = value; };
let world, scene, selection, preview;
let mode = "start", revision = 0, running = false;
let referenceSites = [];
let requestFailed = false;

const coordinate = ([lon, lat]) => `${lat.toFixed(5)}° N, ${lon.toFixed(5)}° E`;
const ready = () => selection.start !== null && selection.destinations.length > 0
    && selection.destinations.every(site => site.node !== selection.start);
const number = value => value.toLocaleString();

function renderScenario(state) {
    $("scenarioCondition").value = state.roadCondition;
    text("scenarioSummary", `${state.scenarioName} · ${state.vehicleCount} × ${state.vehicleType} · ` +
        `${state.capacityPerVehicle} packs each · ${number(state.availablePacks)} in stock · ${state.strategy}`);
}

function saveSelection(summary = null) {
    store.updateScenario({gisSelection: selection, selectedRoute: summary});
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
    row?.scrollIntoView({block: "nearest"});
    row?.focus({preventScroll: true});
}

function redrawMarkers() {
    const depot = selection.start === null ? [] : [{
        node: selection.start, name: "Active warehouse", shortName: "W", color: color.depot,
    }];
    const known = new Map(preview?.destinations.map(site => [site.node, site.reachable]));
    const receivers = selection.destinations.map(({node}, index) => ({
        node, name: receiverName(index), shortName: `R${index + 1}`,
        color: known.get(node) === false ? color.disconnected : color.receiver,
        onSelect: () => selectRow(`receiver-${node}`),
    }));
    const references = referenceSites.flatMap((site, index) => site.point ? [{
        node: site.node, point: site.point, name: `2022 · ${site.name}`, shortName: `L${index + 1}`,
        color: color.reference, onSelect: () => selectRow(`reference-${index}`),
    }] : []);
    scene.showSites([...depot, ...receivers, ...references]);
}

function makeElement(tag, value, className = "") {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value !== undefined) element.textContent = value;
    return element;
}

function recentResult() {
    try {
        const run = store.getPreviewRun();
        return matchesPlan(run, selection, store.getState()) ? run.result : null;
    } catch {
        return null;
    }
}

function renderReceivers() {
    const results = new Map(recentResult()?.destinations.map(site => [site.node, site]));
    const routes = new Map(preview?.destinations.map(site => [site.node, site]));
    const list = $("receiverList");
    list.replaceChildren();
    if (!selection.destinations.length) {
        list.append(makeElement("li", "Choose Add receiver, then click one or more mapped roads."));
    }
    for (const [index, {node, demand}] of selection.destinations.entries()) {
        const item = makeElement("li", undefined, "receiver-row");
        item.id = `receiver-${node}`;
        item.tabIndex = -1;
        const name = receiverName(index);
        const route = routes.get(node);
        const result = results.get(node);
        const note = route ? (route.reachable ? `Reachable · ${(route.distance_m / 1000).toFixed(2)} km`
            : "Unreachable with these road links") : requestFailed ? "Route check failed"
            : ready() ? "Checking Python route…" : "Select a distinct active warehouse";
        item.append(makeElement("strong", name),
            makeElement("small", coordinate(world.nodes[node])),
            makeElement("small", note, route?.reachable === false ? "unreachable-route" : ""));
        const controls = makeElement("div", undefined, "receiver-controls");
        const label = makeElement("label", "Assumed packs");
        const input = makeElement("input");
        Object.assign(input, {type: "number", min: "0", max: "100000", step: "1", required: true, value: demand});
        label.append(input);
        input.setAttribute("aria-label", `Assumed packs for ${name}`);
        input.addEventListener("input", () => {
            $("runGISPlan").disabled = running || !preview || ![...list.querySelectorAll("input")].every(field => field.validity.valid);
        });
        input.addEventListener("change", () => {
            if (!input.reportValidity()) return;
            selection.destinations[index].demand = input.valueAsNumber;
            recalculate();
        });
        const remove = makeElement("button", "Remove");
        remove.type = "button";
        remove.setAttribute("aria-label", `Remove ${name}`);
        remove.onclick = () => {
            selection.destinations.splice(index, 1);
            recalculate();
        };
        controls.append(label, remove);
        item.append(controls);
        if (result) item.append(makeElement("small",
            `Last matching run · ${number(result.delivered)} delivered · ${number(result.unmet)} remaining`));
        list.append(item);
    }
}

function renderPlan() {
    text("warehouseLocation", selection.start === null ? "Choose the active warehouse on the map."
        : `Illustrative point · ${coordinate(world.nodes[selection.start])}`);
    const total = selection.destinations.reduce((sum, site) => sum + site.demand, 0);
    text("demandTotal", `${number(total)} assumed packs across ${selection.destinations.length} selected receivers`);
    renderReceivers();
    redrawMarkers();
    $("runGISPlan").disabled = running || !preview;
}

async function recalculate() {
    const ticket = ++revision;
    preview = null;
    requestFailed = false;
    scene.showRoutes([]);
    scene.showBlocks(selection.blocked);
    saveSelection();
    renderPlan();
    if (!ready()) {
        text("selectedRoute", "Choose an active warehouse and at least one distinct receiver.");
        return;
    }
    text("selectedRoute", "Checking shortest paths in Python…");
    try {
        const result = await previewRoutes(selection, store.getState());
        if (ticket !== revision) return;
        preview = result;
        const paths = Object.values(preview.playback.routes);
        scene.showRoutes(paths.map(path => path.nodes));
        const count = preview.destinations.filter(site => site.reachable).length;
        text("selectedRoute", `${count} reachable · ${preview.destinations.length - count} unreachable` +
            (count ? " · Green paths come from Python." : " · The run will dispatch no trips."));
        const first = paths[0];
        saveSelection(first ? {distanceM: first.distance_m, vertices: first.nodes.length} : null);
    } catch (error) {
        if (ticket !== revision) return;
        requestFailed = true;
        text("selectedRoute", error.message);
    }
    renderPlan();
}

function pick(hit) {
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
            text("mapStatus", "This road point is already a receiver. Choose a different warehouse.");
            return;
        }
        selection.start = node;
        text("mapStatus", "Active warehouse updated.");
    } else {
        if (node === selection.start || selection.destinations.some(site => site.node === node)) {
            text("mapStatus", "Already selected. Choose a different road point to add a receiver.");
            return;
        }
        selection.destinations.push({node, demand: 100});
        text("mapStatus", `${receiverName(selection.destinations.length)} added with 100 assumed packs.`);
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
    if (!preview || running || ![...$("receiverList").querySelectorAll("input")].every(field => field.reportValidity())) return;
    const ticket = revision;
    running = true;
    $("runGISPlan").disabled = true;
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
        $("runGISPlan").disabled = !preview;
    }
}

async function initialize() {
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-label", "North-up interactive Ginatilan road network. Drag to pan.");
    const labels = document.createElement("div");
    labels.id = "sceneLabels";
    $("map").replaceChildren(canvas, labels);
    try {
        world = await loadWorld();
        selection = store.getGISSelection(world);
        scene = new GISScene(canvas, labels, world, pick);
        scene.reportEmptyPicks = true;
        scene.controls.enableRotate = false;
        // A primary drag pans on desktop; touch keeps the renderer's pan/zoom gestures.
        scene.controls.mouseButtons.LEFT = scene.controls.mouseButtons.RIGHT;
        scene.controls.touches.ONE = TOUCH.PAN;
        scene.setView("top");
        text("gisRoadCount", number(world.metadata.road_features));
        text("gisComponentCount", number(world.metadata.component_sizes.length));
        const legend = $("roadLegend");
        for (const [type, style] of Object.entries(ROAD_STYLES)) {
            if (!world.metadata.road_classes[type]) continue;
            const chip = makeElement("span", type);
            const dot = makeElement("i");
            dot.style.backgroundColor = style.color;
            chip.prepend(dot);
            legend.append(chip);
        }
        for (const control of document.querySelectorAll("[data-map-control]")) control.disabled = false;
        text("mapStatus", "Map ready · north up. Drag to pan, scroll to zoom, click a road to select.");
        setMode(mode);
        recalculate();
    } catch (error) {
        text("mapStatus", `Road network unavailable. ${error.message}`);
    }
}

for (const button of modes) button.onclick = () => setMode(button.dataset.mapMode);
$("gisZoomIn").onclick = () => scene.zoom(1.35);
$("gisZoomOut").onclick = () => scene.zoom(1 / 1.35);
$("gisFit").onclick = () => scene.setView("top");
$("clearClosures").onclick = () => {
    selection.blocked = [];
    text("mapStatus", "Hypothetical closures cleared.");
    recalculate();
};
$("loadGisExample").onclick = () => {
    if (selection.start === null && !selection.destinations.some(site => site.node === world.demo.start)) {
        selection.start = world.demo.start;
    }
    if (!selection.destinations.length && selection.start !== world.demo.end) {
        selection.destinations.push({node: world.demo.end, demand: 100});
    }
    recalculate();
};
$("recalculateRoutes").onclick = recalculate;
$("runGISPlan").onclick = startRun;
$("loadReferenceSites").onclick = inspectReference;
$("scenarioCondition").onchange = event => store.updateRoadCondition(event.currentTarget.value);
store.subscribe(renderScenario);
renderScenario(store.getState());
window.ReliefSimGISIntegration = Object.freeze({
    roadNodeScreen: node => scene?.roadNodeScreen(node),
    routePaths: () => preview?.playback.routes ?? {},
});
window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
initialize();
