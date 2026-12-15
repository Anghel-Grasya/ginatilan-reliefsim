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
let inspectedItem = null;
const invalidDemandDrafts = new Map();
const demandError = "Enter a whole number from 0 to 100,000.";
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
    text("gisTravelAssumption", state.terrainModel
        ? "Terrain-aware estimates use road class and grade. Driving time excludes handling."
        : `Travel estimates use ${speed} km/h and exclude handling time.`);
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

function showItemDetails(title, rows, label, onClick) {
    text("gisItemHeading", title);
    const entries = rows.map(([term, value]) => {
        const entry = makeElement("div");
        entry.append(makeElement("dt", term), makeElement("dd", value));
        return entry;
    });
    $("gisItemDetails").replaceChildren(...entries);
    const button = $("gisItemAction");
    button.hidden = !onClick;
    button.textContent = label ?? "";
    button.onclick = onClick ?? null;
    $("gisItemPanel").hidden = false;
}

function renderItemDetails() {
    $("gisItemPanel").hidden = true;
    if (!inspectedItem) return;
    const {kind, key} = inspectedItem;
    if (kind === "road") {
        const blocked = selection.blocked.includes(key);
        showItemDetails("Road link " + key, [
            ["Road class", world.edges[key][3]],
            ["Status", blocked ? "Hypothetical closure" : "Open"],
        ], blocked ? "Reopen road" : "Block road", () => toggleClosure(key));
        return;
    }

    const row = $(kind + "-" + key);
    if (!row) {
        inspectedItem = null;
        return;
    }
    if (kind === "reference") {
        const site = referenceSites[key];
        const notes = Array.from(row.querySelectorAll("small"), note => ["Reference detail", note.textContent]);
        showItemDetails(site.name, [["Site type", "2022 LGU reference"], ...notes]);
        return;
    }

    const sites = kind === "depot" ? selection.depotCandidates : selection.destinations;
    const index = sites.findIndex(site => site.node === key);
    const site = sites[index];
    const rows = [
        ["Site type", kind === "receiver" ? "Illustrative receiver" :
            key === selection.start ? "Active dispatch depot" : "Alternative dispatch depot"],
        ["Road node", String(key)],
        ["Coordinates", coordinate(world.nodes[key])],
    ];
    if (kind === "receiver") {
        rows.push(["Assumed packs", invalidDemandDrafts.has(key) ? "Invalid demand" : number(site.demand)],
            ["Route", row.querySelector(".receiver-route").textContent]);
        const result = row.querySelector(".receiver-result").textContent;
        if (result) rows.push(["Deliveries", result]);
    } else if (site.node === selection.start) {
        const state = store.getState();
        rows.push(["Assumed stock", number(state.availablePacks) + " packs"],
            ["Fleet capacity", number(state.fleetCapacity) + " packs per wave"],
            ["Receivers", selection.destinations.map((dest, i) => receiverName(i, dest)).join(", ") || "None selected"]);
        const run = recentResult();
        if (run) rows.push(["Last matching run", number(run.delivered) + " delivered · " + number(run.unused_stock) + " left in stock"]);
    }
    const name = kind === "depot" ? candidateName(index, site) : receiverName(index, site);
    showItemDetails(name, rows, "Edit " + kind, () => selectRow(row.id));
}

function inspectMapItem(kind, key) {
    inspectedItem = {kind, key};
    renderItemDetails();
    const heading = $("gisItemHeading");
    heading.focus({preventScroll: true});
    $("gisItemPanel").scrollIntoView({block: "nearest"});
}

function redrawMarkers() {
    const depots = selection.depotCandidates.map((site, index) => ({
        node: site.node, name: candidateName(index, site), shortName: site.node === selection.start ? "W" : `W${index + 1}`,
        color: site.node === selection.start ? color.depot : color.candidate,
        onSelect: () => inspectMapItem("depot", site.node), onContext: () => inspectMapItem("depot", site.node),
    }));
    const routes = routeByNode();
    const receivers = selection.destinations.map((site, index) => ({
        node: site.node, name: receiverName(index, site), shortName: `R${index + 1}`,
        color: routes.get(site.node)?.reachable === false ? color.disconnected : color.receiver,
        onSelect: () => inspectMapItem("receiver", site.node), onContext: () => inspectMapItem("receiver", site.node),
    }));
    const references = referenceSites.flatMap((site, index) => site.point ? [{
        node: site.node, point: site.point, name: `2022 · ${site.name}`, shortName: `L${index + 1}`,
        color: color.reference, onSelect: () => inspectMapItem("reference", index),
        onContext: () => inspectMapItem("reference", index),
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
                renderItemDetails();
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
        Object.assign(input, {type: "number", min: "0", max: "100000", step: "1", required: true,
            value: invalidDemandDrafts.get(node) ?? demand});
        input.setAttribute("aria-label", `Assumed packs for ${name}`);
        const error = makeElement("p", "", "demand-error");
        error.id = "receiver-demand-error-" + node;
        input.setAttribute("aria-describedby", error.id);
        const renderDemandError = () => {
            const invalid = invalidDemandDrafts.has(node);
            input.setAttribute("aria-invalid", String(invalid));
            error.textContent = invalid ? demandError : "";
        };
        input.oninput = () => {
            if (input.validity.valid) {
                invalidDemandDrafts.delete(node);
                if (site.demand !== input.valueAsNumber) {
                    site.demand = input.valueAsNumber;
                    saveSelection();
                }
            } else {
                invalidDemandDrafts.set(node, input.value);
            }
            renderDemandError();
            renderRouteResults();
        };
        renderDemandError();
        label.append(input);
        const remove = action("Remove", `Remove ${name}`, () => {
            invalidDemandDrafts.delete(node);
            selection.destinations.splice(index, 1);
            recalculate();
            $("gisReceiversSummary").focus();
        });
        fields.append(label, error);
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
    const valid = invalidDemandDrafts.size === 0 && demandFields().every(field => field.validity.valid);
    text("warehouseLocation", selection.start === null ? "Choose in 2D" : activeDepotName(selection));
    text("gisReceiverCount", number(selection.destinations.length));
    text("gisDemandCount", valid ? number(total) : "—");
    text("demandTotal", !valid ? "Enter whole numbers from 0 to 100,000 packs."
        : total > 100000 ? "Total assumed demand must be 100,000 packs or less." : "");
    $("runGISPlan").disabled = running || !preview || !valid || total > 100000;
    const routes = routeByNode();
    const results = new Map(recentResult()?.destinations.map(site => [site.node, site]));
    const speed = VEHICLE_SPEED_KPH[store.getState().vehicleType.toLowerCase()];
    for (const {node, demand} of selection.destinations) {
        const row = $(`receiver-${node}`);
        row.querySelector(".location-badge").textContent = invalidDemandDrafts.has(node)
            ? "Invalid demand" : `${number(demand)} packs`;
        const route = routes.get(node);
        const note = row.querySelector(".receiver-route");
        const km = route?.distance_m / 1000;
        const unreachable = selection.blocked.length ? "Unreachable with current closures" : "Unreachable on this road network";
        const minutes = route?.outbound_travel_min ?? km / speed * 60;
        note.textContent = route ? (route.reachable ? `Reachable · ${km.toFixed(2)} km · about ${Math.ceil(minutes)} min one way`
            : unreachable) : requestFailed ? "Route check failed"
            : ready() ? "Checking Python route…" : "Select an active dispatch depot";
        note.classList.toggle("unreachable-route", route?.reachable === false);
        note.classList.toggle("reachable-route", route?.reachable === true);
        const result = results.get(node);
        row.querySelector(".receiver-result").textContent = result
            ? `Last matching run · ${number(result.delivered)} delivered · ${number(result.unmet)} remaining` : "";
    }
    renderItemDetails();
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
            inspectMapItem("depot", node);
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
        renderItemDetails();
    } catch (error) {
        text("referenceStatus", error.message);
    } finally {
        button.disabled = false;
    }
}

async function startRun() {
    if (!preview || running || invalidDemandDrafts.size || totalDemand() > 100000 ||
        !demandFields().every(field => field.reportValidity())) return;
    const ticket = revision;
    running = true;
    renderRouteResults();
    text("gisRunStatus", "Running the selected plan in Python…");
    try {
        const run = await runGISPlan(selection, store.getState());
        if (ticket !== revision || invalidDemandDrafts.size || !matchesPlan(run, selection, store.getState())) {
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
        scene.onContextPick = hit => inspectMapItem("road", hit.edge);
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

for (const button of modes) button.onclick = () => setMode(button.dataset.mapMode);
document.querySelector(".map-next").onclick = () => $("gisRouteSummary").focus({preventScroll: true});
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
$("scenarioCondition").onchange = event => store.updateRoadCondition(event.currentTarget.value);
let travelState = store.getState();
store.subscribe(state => {
    const travelChanged = state.terrainModel !== travelState.terrainModel || state.vehicleType !== travelState.vehicleType;
    travelState = state;
    renderScenario(state);
    if (travelChanged && selection) recalculate();
});
renderScenario(travelState);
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
