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
const terrainPresets = [...document.querySelectorAll("[data-terrain-preset]")];
const color = {depot: "#8fbcff", candidate: "#c1e6ff", receiver: "#ffd278", disconnected: "#ff7d92", reference: "#c5a9ff"};
const text = (id, value) => { $(id).textContent = value; };
const modeHelp = {
    start: "Choose depot. Click an existing road to save a candidate.",
    end: "Add receiver. Click an existing road to place a receiving center.",
    block: "Block / reopen road. Click a road link to toggle a hypothetical closure.",
};
const scenes = {};
let world, selection, preview;
let mode = "start", view = "roads", requestedView = "roads", viewRequest = 0;
let mapAssets, assetRequest, terrainStatus;
const activeScene = () => view === "terrain" ? scenes.terrain : scenes.roads;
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
    text("mapInstructions", view === "terrain"
        ? "Left-drag to orbit, right-drag to pan, and scroll or pinch to zoom."
        : `${modeHelp[mode]} Drag to pan and scroll to zoom.`);
}

function selectRow(id) {
    const row = $(id);
    if (!row) return;
    const panel = row.closest("details");
    if (panel) panel.open = true;
    const editor = row.querySelector("details");
    if (editor) editor.open = true;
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
    activeScene().showSites([...depots, ...receivers, ...references]);
}

function renderMap() {
    const scene = activeScene();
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

function locationRow(id, site, name, badgeText, expanded) {
    const item = makeElement("li", undefined, "receiver-row");
    item.id = id;
    item.tabIndex = -1;
    const editor = makeElement("details", undefined, "location-editor");
    editor.open = expanded.has(id);
    const summary = makeElement("summary");
    const heading = makeElement("span", site.name || name, "location-name");
    const badge = makeElement("small", badgeText, "location-badge");
    summary.append(heading, badge);
    const fields = makeElement("div", undefined, "location-fields");
    const label = makeElement("label", "Name");
    const input = makeElement("input");
    Object.assign(input, {type: "text", maxLength: 100, value: site.name || "", placeholder: name});
    input.onchange = () => {
        site.name = input.value.trim();
        input.value = site.name;
        heading.textContent = site.name || name;
        saveSelection();
        renderRouteResults();
        redrawMarkers();
    };
    label.append(input);
    fields.append(label);
    editor.append(summary, fields);
    item.append(editor);
    return {item, fields};
}

function activeDepot(node) {
    selection.start = node;
    text("mapStatus", selection.destinations.length ? "Active depot changed. Checking routes."
        : "Active depot set. Choose Add receiver to place a delivery stop.");
    recalculate();
}

function expandedEditors(list) {
    return new Set([...list.querySelectorAll(".location-editor[open]")].map(editor => editor.parentElement.id));
}

function renderDepots() {
    const depotList = $("depotList");
    const expanded = expandedEditors(depotList);
    text("gisDepotCount", number(selection.depotCandidates.length));
    depotList.replaceChildren();
    if (!selection.depotCandidates.length) depotList.append(makeElement("li", "Choose a depot on the map."));
    for (const [index, site] of selection.depotCandidates.entries()) {
        const active = site.node === selection.start;
        const {item} = locationRow(`depot-${site.node}`, site, candidateName(index), active ? "Active" : "Alternative", expanded);
        item.classList.toggle("active-depot", active);
        item.append(makeElement("small", coordinate(world.nodes[site.node])));
        if (!active) {
            const controls = makeElement("div", undefined, "location-actions");
            controls.append(action("Set active", `Set ${candidateName(index, site)} active`, () => {
                activeDepot(site.node);
                $(`depot-${site.node}`).querySelector("summary").focus();
            }), action("Remove", `Remove ${candidateName(index, site)}`, () => {
                selection.depotCandidates.splice(index, 1);
                saveSelection();
                renderDepots();
                redrawMarkers();
                $("gisDepotsSummary").focus();
            }));
            item.append(controls);
        }
        depotList.append(item);
    }
}

function renderSites() {
    renderDepots();
    text("gisReceiverPanelCount", number(selection.destinations.length));
    const list = $("receiverList");
    const expanded = expandedEditors(list);
    list.replaceChildren();
    if (!selection.destinations.length) list.append(makeElement("li", "Choose Add receiver, then click a road."));
    for (const [index, site] of selection.destinations.entries()) {
        const {node, demand} = site;
        const name = receiverName(index, site);
        const {item, fields} = locationRow(`receiver-${node}`, site, receiverName(index), `${number(demand)} packs`, expanded);
        fields.prepend(makeElement("small", `${coordinate(world.nodes[node])} · Illustrative site`));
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
            $("gisReceiversSummary").focus();
        });
        fields.append(label);
        const controls = makeElement("div", undefined, "location-actions");
        controls.append(makeElement("small", "", "receiver-route"), remove);
        item.append(controls, makeElement("small", "", "receiver-result"));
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
    text("warehouseLocation", selection.start === null ? "Choose in 2D" : activeDepotName(selection));
    text("gisReceiverCount", number(selection.destinations.length));
    text("gisDemandCount", number(total));
    text("demandTotal", !valid ? "Enter whole numbers from 0 to 100,000 packs."
        : total > 100000 ? "Total assumed demand must be 100,000 packs or less." : "");
    $("runGISPlan").disabled = running || !preview || !valid || total > 100000;
    const routes = routeByNode();
    const results = new Map(recentResult()?.destinations.map(site => [site.node, site]));
    const speed = VEHICLE_SPEED_KPH[store.getState().vehicleType.toLowerCase()];
    for (const {node, demand} of selection.destinations) {
        const row = $(`receiver-${node}`);
        row.querySelector(".location-badge").textContent = `${number(demand)} packs`;
        const route = routes.get(node);
        const note = row.querySelector(".receiver-route");
        const km = route?.distance_m / 1000;
        const unreachable = selection.blocked.length ? "Unreachable with current closures" : "Unreachable on this road network";
        note.textContent = route ? (route.reachable ? `Reachable · ${km.toFixed(2)} km · about ${Math.ceil(km / speed * 60)} min one way`
            : unreachable) : requestFailed ? "Route check failed"
            : ready() ? "Checking Python route…" : "Select an active dispatch depot";
        note.classList.toggle("unreachable-route", route?.reachable === false);
        note.classList.toggle("reachable-route", route?.reachable === true);
        const result = results.get(node);
        row.querySelector(".receiver-result").textContent = result
            ? `Last matching run · ${number(result.delivered)} delivered · ${number(result.unmet)} remaining` : "";
    }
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
    const count = number(selection.blocked.length);
    text("gisClosureCount", count);
    text("gisClosurePanelCount", count);
    const list = $("closureList");
    list.replaceChildren();
    for (const edge of selection.blocked) {
        const item = makeElement("li");
        item.append(makeElement("span", `Link ${edge} · ${world.edges[edge][3]}`),
            action("Reopen", `Reopen link ${edge}`, () => {
                toggleClosure(edge);
                $("gisClosuresSummary").focus();
            }));
        list.append(item);
    }
    if (!selection.blocked.length) list.append(makeElement("li", "No marked closures."));
    $("clearClosures").disabled = !selection.blocked.length;
}

async function recalculate() {
    const ticket = ++revision;
    preview = null;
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
    if (view === "terrain") return;
    if (!hit) {
        text("mapStatus", "No mapped road at that point. Zoom in and click an existing link.");
        return;
    }
    const {node, edge} = hit;
    text("lastRoadClass", world.edges[edge][3]);
    if (mode === "block") {
        toggleClosure(edge);
        return;
    } else if (mode === "start") {
        if (selection.destinations.some(site => site.node === node)) {
            text("mapStatus", "This point is already a receiver. Choose another road point for the depot.");
            return;
        }
        if (selection.depotCandidates.some(site => site.node === node)) {
            selectRow(`depot-${node}`);
            return;
        }
        selection.depotCandidates.push({node, name: ""});
        if (selection.start === null) {
            activeDepot(node);
        } else {
            saveSelection();
            renderDepots();
            redrawMarkers();
            text("mapStatus", "Alternative saved. Choose Set active in Dispatch depots to route from it.");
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
    return new GISScene(canvas, labels, world, key === "roads" ? pick : null, context, {terrainInspection: key === "terrain"});
}

function showView(next, message) {
    view = next;
    const terrain = next === "terrain";
    $("gisRoads").hidden = terrain;
    $("gisTerrain").hidden = !terrain;
    $("gisTerrainCamera").hidden = !terrain;
    $("gisPlanningActions").hidden = terrain;
    $("gisTerrainNote").hidden = !terrain;
    for (const button of viewButtons) {
        button.setAttribute("aria-pressed", String(button.dataset.gisView === next));
    }
    if (!terrain) scenes.roads.setFlatImagery(next === "satellite" ? mapAssets.context : null);
    renderMapInstructions();
    text("mapStatus", message);
    activeScene().resize();
    renderMap();
}

function loadMapAssets() {
    if (mapAssets) return mapAssets;
    if (!assetRequest) {
        const notices = [];
        assetRequest = loadLandscape(world, message => notices.push(message), {includeBuildings: false})
            .then(context => {
                const result = {context, notice: notices.join(" ")};
                if (context?.texture) mapAssets = result;
                return result;
            })
            .finally(() => { assetRequest = null; });
    }
    return assetRequest;
}

async function switchView(next) {
    requestedView = next;
    const request = ++viewRequest;
    for (const button of viewButtons) button.removeAttribute("aria-busy");
    if (next === "roads") {
        showView(next, "North-up road map.");
        return;
    }
    if (next === "terrain" && scenes.terrain) {
        showView(next, terrainStatus);
        return;
    }
    const button = viewButtons.find(button => button.dataset.gisView === next);
    button.setAttribute("aria-busy", "true");
    text("mapStatus", next === "terrain" ? "Loading elevation and imagery…" : "Loading satellite imagery…");
    try {
        const {context, notice} = await loadMapAssets();
        if (request !== viewRequest) return;
        if (next === "satellite") {
            if (!context?.texture) {
                text("mapStatus", "Satellite imagery is unavailable. The 2D road map is available.");
                return;
            }
            showView(next, "North-up satellite map.");
        } else if (context) {
            scenes.terrain = createScene("terrain", context);
            terrainStatus = notice || "Terrain ready for inspection.";
            showView(next, terrainStatus);
            setTerrainPreset("iso");
        } else {
            text("mapStatus", notice);
        }
    } catch (error) {
        if (request !== viewRequest) return;
        if (next === "terrain") {
            delete scenes.terrain;
            $("gisTerrain").replaceChildren();
            showView("roads", `Terrain unavailable. ${error.message}`);
        } else {
            text("mapStatus", `Satellite imagery unavailable. ${error.message}`);
        }
    } finally {
        if (request === viewRequest) button.removeAttribute("aria-busy");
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
    if (view === "terrain") return;
    setMode(button.dataset.mapMode);
    if (requestedView === "terrain") switchView(view);
};
document.querySelector(".map-next").onclick = () => $("gisRouteSummary").focus({preventScroll: true});
for (const button of viewButtons) button.onclick = () => switchView(button.dataset.gisView);
$("gisZoomIn").onclick = () => activeScene().zoom(1.35);
$("gisZoomOut").onclick = () => activeScene().zoom(1 / 1.35);
function setTerrainPreset(preset, smooth = false) {
    scenes.terrain.setView(preset, smooth);
    for (const button of terrainPresets) {
        button.setAttribute("aria-pressed", String(button.dataset.terrainPreset === preset));
    }
}

$("gisFit").onclick = () => {
    if (view === "terrain") setTerrainPreset("iso");
    else scenes.roads.setView("top");
};
for (const button of terrainPresets) button.onclick = () => setTerrainPreset(button.dataset.terrainPreset, true);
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
    roadNodeScreen: node => activeScene()?.roadNodeScreen(node),
    routePaths: () => preview?.playback.routes ?? {},
    viewState: () => {
        const scene = activeScene();
        if (!scene) return null;
        const {position, target, zoom} = scene.cameraPose();
        return {view, preset: scene.view, position: position.toArray(), target: target.toArray(), zoom,
            projection: scene.camera.type, distance: scene.controls.getDistance(),
            elevationRange: scene.frameBounds.max.y - scene.frameBounds.min.y,
            imagery: Boolean(scene.context?.texture || scene.flatImagery?.visible), scenery: scene.scenery.children.length,
            vehicles: scene.vehicles.size, frames: scene.frames ?? 0,
            routeCount: scene.routeLayer.children.length, closureCount: scene.blockLayer.children.length};
    },
});
window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
initialize();
