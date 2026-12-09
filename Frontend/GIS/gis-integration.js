import { loadWorld, routeFromPython } from "../../web/api.js";
import { GISScene } from "../../web/scene.js";

const byId = id => document.getElementById(id);
const container = byId("map");
const stateStore = window.ReliefSimSimulationState;
const conditionSelect = byId("scenarioCondition");
const routeStatus = byId("selectedRoute");
const scenarioStatus = byId("scenarioSummary");
const mapStatus = byId("mapStatus");
const roadCount = byId("gisRoadCount");
const closureCount = byId("gisClosureCount");
const modeButtons = [...document.querySelectorAll("[data-map-mode]")];
const clearButton = byId("clearClosures");

let scene;
let world;
let state = stateStore.getState();
let mode = "start";
let graphId;
let start = null;
let end = null;
let route = null;
let routeMessage = "";
let routeRevision = 0;
const blockedEdges = new Set();

function vehicleLabel(count, vehicleType) {
    return `${count} ${vehicleType}${count === 1 ? "" : "s"}`;
}

function renderScenario(nextState) {
    state = nextState;
    conditionSelect.value = state.roadCondition;

    const conditionNote = {
        Normal: "No road closures are inferred.",
        Interrupted: "Affected links are not inferred; mark illustrative closures on the map.",
        "Under Clearing": "No road-clearing progress data is available.",
    }[state.roadCondition];

    scenarioStatus.textContent =
        `${vehicleLabel(state.vehicleCount, state.vehicleType)} · ` +
        `${state.capacityPerVehicle} packs each (${state.fleetCapacity} fleet capacity) · ` +
        `${state.availablePacks} packs available · ${state.strategy}. ${conditionNote} ` +
        "The route service calculates shortest paths; delivery strategy is not applied to routing.";

    renderRouteStatus();
}

function saveSelection() {
    stateStore.updateScenario({gisSelection: {graphId, start, end, blocked: [...blockedEdges]}, selectedRoute: null});
    closureCount.textContent = blockedEdges.size.toLocaleString();
}

function renderRouteStatus() {
    if (routeMessage) {
        routeStatus.textContent = routeMessage;
        return;
    }

    if (route) {
        const distanceKm = route.distance_m / 1000;
        const speedKph = { Truck: 25, Car: 35, Motorcycle: 30 }[state.vehicleType];
        const etaMinutes = distanceKm / speedKph * 60;
        routeStatus.textContent =
            `${distanceKm.toFixed(2)} km · ${etaMinutes.toFixed(1)} min at assumed ${speedKph} km/h · ` +
            `${state.strategy} selected (route uses shortest-path service).`;
        return;
    }

    if (start !== null && end !== null) {
        routeStatus.textContent = "Route unavailable for the selected points and illustrative closures.";
    } else if (start !== null) {
        routeStatus.textContent = `Warehouse selected at graph node ${start}. Select Receiving point, then click a road.`;
    } else if (end !== null) {
        routeStatus.textContent = `Receiving point selected at graph node ${end}. Select Warehouse, then click a road.`;
    } else {
        routeStatus.textContent = "Choose a map action, then click near an existing road.";
    }
}

function setMode(nextMode) {
    mode = nextMode;
    modeButtons.forEach(button => {
        const selected = button.dataset.mapMode === mode;
        button.classList.toggle("active", selected);
        button.setAttribute("aria-pressed", String(selected));
    });
}

function showSelection() {
    scene.showFacilities(start, end);
}

function describePick(selection) {
    const roadType = world.edges[selection.edge][3];
    return `Graph node ${selection.node}, ${roadType} road`;
}

function pick(selection) {
    routeRevision++;
    route = null;
    routeMessage = "";

    if (mode === "block") {
        if (blockedEdges.has(selection.edge)) {
            blockedEdges.delete(selection.edge);
        } else {
            blockedEdges.add(selection.edge);
        }
        scene.showBlocks(blockedEdges);
        mapStatus.textContent =
            `${blockedEdges.size} illustrative road closure${blockedEdges.size === 1 ? "" : "s"} marked.`;
    } else if (mode === "start") {
        start = selection.node;
        showSelection();
    } else {
        end = selection.node;
        showSelection();
    }

    scene.showRoute([]);
    saveSelection();
    renderRouteStatus();
    if (start !== null && end !== null) calculateRoute();
    else if (mode !== "block") mapStatus.textContent = describePick(selection);
}

async function calculateRoute() {
    if (start === null || end === null) {
        routeMessage = "Select a Warehouse and Receiving point on the map before calculating a route.";
        renderRouteStatus();
        return;
    }

    if (start === end) {
        routeMessage = "Choose distinct warehouse and receiving points.";
        renderRouteStatus();
        return;
    }

    const currentRevision = ++routeRevision;
    route = null;
    routeMessage = "Calculating the shortest available route…";
    scene.showRoute([]);
    renderRouteStatus();

    try {
        const result = await routeFromPython({
            start,
            end,
            blocked: [...blockedEdges],
        });
        if (currentRevision !== routeRevision) return;

        route = result.route;
        routeMessage = route
            ? ""
            : "No connected route exists for these points and illustrative closures.";
        scene.showRoute(route?.nodes || []);
        stateStore.updateSelectedRoute(route
            ? { distanceM: route.distance_m, vertices: route.nodes.length }
            : null);
        renderRouteStatus();
        mapStatus.textContent = route
            ? `${route.nodes.length} route vertices returned by the existing Python routing service.`
            : routeMessage;
    } catch (error) {
        if (currentRevision !== routeRevision) return;
        routeMessage = `Route calculation failed: ${error.message}`;
        renderRouteStatus();
        mapStatus.textContent = routeMessage;
    }
}

function clearClosures() {
    blockedEdges.clear();
    scene.showBlocks(blockedEdges);
    route = null;
    routeMessage = "";
    routeRevision++;
    scene.showRoute([]);
    saveSelection();
    renderRouteStatus();
    mapStatus.textContent = "Illustrative road closures cleared.";
    if (start !== null && end !== null) calculateRoute();
}

function updateRoadCondition(event) {
    stateStore.updateRoadCondition(event.currentTarget.value);
}

modeButtons.forEach(button => {
    button.addEventListener("click", () => setMode(button.dataset.mapMode));
});
clearButton.addEventListener("click", clearClosures);
conditionSelect.addEventListener("change", updateRoadCondition);
stateStore.subscribe(renderScenario);
renderScenario(state);

window.ReliefSimGISIntegration = Object.freeze({
    updateScenario: patch => stateStore.updateScenario(patch),
    updateVehicleCount: count => stateStore.updateVehicleCount(count),
    updateRoadCondition: condition => stateStore.updateRoadCondition(condition),
    updateSelectedRoute: routeSummary => stateStore.updateSelectedRoute(routeSummary),
});

async function initializeMap() {
    if (!container) throw new Error("The existing #map container is missing.");

    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-label", "Interactive Three.js road network map of Ginatilan");
    const labelLayer = document.createElement("div");
    labelLayer.id = "sceneLabels";
    labelLayer.setAttribute("aria-hidden", "true");
    container.replaceChildren(canvas, labelLayer);

    try {
        world = await loadWorld();
        scene = new GISScene(canvas, labelLayer, world, pick);
        const selected = stateStore.getGISSelection(world);
        ({graphId, start, end} = selected);
        for (const id of selected.blocked) blockedEdges.add(id);
        scene.showBlocks(blockedEdges);
        showSelection();
        roadCount.textContent = world.metadata.road_features.toLocaleString();
        saveSelection();
        document.querySelectorAll("[data-map-control]").forEach(control => {
            control.disabled = false;
        });
        renderScenario(stateStore.getState());
        mapStatus.textContent =
            `Existing GIS map ready · ${world.metadata.road_features} road features loaded.`;
        renderRouteStatus();
        if (start !== null && end !== null) calculateRoute();
    } catch (error) {
        mapStatus.textContent =
            `GIS data unavailable. Start the project backend with "python server.py" from the repository root, ` +
            `then open http://127.0.0.1:8000/Frontend/GIS/gis.html (not a file:// URL). ` +
            `Details: ${error.message}`;
        console.error("Could not initialize the existing GIS map.", error);
    }
}

window.addEventListener("pageshow", event => {
    if (event.persisted) window.location.reload();
});
initializeMap();
