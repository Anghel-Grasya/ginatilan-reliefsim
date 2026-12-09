import {loadWorld, routeFromPython, simulateFromPython} from "../../web/api.js";
import {createRoutePreview} from "./route-preview.js";

const byId = id => document.getElementById(id);
const stateStore = window.ReliefSimSimulationState;
const form = byId("setupForm");
const nameInput = byId("scenarioName");
const descriptionInput = byId("scenarioDescription");
const packsInput = byId("availablePacks");
const runButton = byId("runSimulation");
const decrease = byId("decreaseFleet");
const increase = byId("increaseFleet");
const stepButtons = [...document.querySelectorAll("[data-step]")];
const previousStep = byId("previousStep");
const nextStep = byId("nextStep");
const mapStatus = byId("mapStatus");
const setupStatus = byId("setupStatus");
const capacities = {Truck: 100, Car: 30, Motorcycle: 10};
const conditions = {Normal: "Open", Interrupted: "Interrupted", "Under Clearing": "Under Clearing"};
const strategies = {"Closest-first": "nearest", "Highest-need-first": "priority"};
let {vehicleCount} = stateStore.getState();
let activeStep = 0;
let world;
let busy = false;

function showStep(index, focusSection = true) {
    activeStep = index;
    const current = stepButtons[index];
    stepButtons.forEach(button => button.removeAttribute("aria-current"));
    current.setAttribute("aria-current", "step");
    previousStep.disabled = index === 0;
    nextStep.disabled = index === stepButtons.length - 1;
    const section = byId(current.getAttribute("aria-controls"));
    section.scrollIntoView({block: "start"});
    if (focusSection) section.querySelector("h2").focus({preventScroll: true});
}

stepButtons.forEach((button, index) => button.addEventListener("click", () => showStep(index)));
previousStep.addEventListener("click", () => showStep(activeStep - 1));
nextStep.addEventListener("click", () => showStep(activeStep + 1));

function setStatus(message, error = false) {
    setupStatus.textContent = message;
    setupStatus.dataset.error = String(error);
}

function saveDraft() {
    const vehicleType = form.elements.vehicleType.value;
    const patch = {
        scenarioName: nameInput.value,
        scenarioDescription: descriptionInput.value,
        vehicleType,
        vehicleCount,
        capacityPerVehicle: capacities[vehicleType],
        roadCondition: form.elements.roadCondition.value,
        strategy: form.elements.strategy.value,
    };
    if (packsInput.validity.valid) patch.availablePacks = packsInput.valueAsNumber;
    return stateStore.updateScenario(patch);
}

function renderSummary(state) {
    const {start, end, blocked} = stateStore.getGISSelection(world);
    const packs = packsInput.valueAsNumber;
    const values = {
        summaryName: state.scenarioName.trim() || "Unnamed scenario",
        summaryCondition: conditions[state.roadCondition],
        summaryFleet: `${state.vehicleCount} × ${state.vehicleType} · ${state.capacityPerVehicle} packs each`,
        summaryPacks: packsInput.validity.valid ? packs.toLocaleString() : "Enter 0–100,000",
        summaryStrategy: state.strategy,
        summaryWarehouse: start === null ? "Choose in GIS" : `Node ${start}`,
        summaryReceiver: end === null ? "Choose in GIS" : `Node ${end}`,
        summaryClosures: blocked.length.toLocaleString(),
    };
    for (const [id, value] of Object.entries(values)) byId(id).textContent = value;
    byId("fleetQuantity").value = state.vehicleCount;
    byId("fleetCapacity").textContent = `${state.fleetCapacity.toLocaleString()} packs per dispatch wave`;
    decrease.disabled = busy || state.vehicleCount === 1;
    increase.disabled = busy || state.vehicleCount === 10;
}

function syncDraft() {
    setStatus("");
    renderSummary(saveDraft());
}

function applyDraft(state) {
    vehicleCount = Math.min(state.vehicleCount, 10);
    nameInput.value = state.scenarioName;
    descriptionInput.value = state.scenarioDescription;
    packsInput.value = Math.min(state.availablePacks, 100000);
    form.elements.vehicleType.value = state.vehicleType;
    form.elements.roadCondition.value = state.roadCondition;
    form.elements.strategy.value = state.strategy;
}

form.addEventListener("input", () => {
    nameInput.setCustomValidity("");
    syncDraft();
});

decrease.addEventListener("click", () => {
    vehicleCount--;
    syncDraft();
});

increase.addEventListener("click", () => {
    vehicleCount++;
    syncDraft();
});

function validateSetup() {
    nameInput.setCustomValidity(nameInput.value.trim() ? "" : "Enter a scenario name.");
    const invalid = [nameInput, packsInput].find(input => !input.validity.valid);
    if (!invalid) return true;
    showStep(invalid === nameInput ? 0 : 1, false);
    invalid.reportValidity();
    return false;
}

byId("saveSetup").addEventListener("click", () => {
    if (!validateSetup()) return;
    nameInput.value = nameInput.value.trim();
    renderSummary(saveDraft());
    const saved = stateStore.isPersisted();
    setStatus(saved ? "Setup saved in this browser." : "Browser storage is unavailable. Setup is open in this tab.", !saved);
});

function setBusy(value) {
    busy = value;
    for (const control of form.querySelectorAll("input, textarea, #saveSetup, #runSimulation")) {
        control.disabled = value;
    }
    runButton.querySelector("span").textContent = value ? "Running…" : "Run Preview";
    decrease.disabled = value || vehicleCount === 1;
    increase.disabled = value || vehicleCount === 10;
}

form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy || !validateSetup()) return;
    if (!world) {
        setStatus("The road network must finish loading before you can run a preview.", true);
        return;
    }
    const {start, end, blocked} = stateStore.getGISSelection(world);
    if (start === null || end === null || start === end) {
        setStatus("Choose distinct warehouse and receiving points in GIS Road Network.", true);
        return;
    }

    const state = saveDraft();
    const scenario = {
        name: state.scenarioName.trim(),
        description: state.scenarioDescription,
        condition: conditions[state.roadCondition],
    };
    setBusy(true);
    setStatus("Running the simulation in Python…");

    try {
        const result = await simulateFromPython({
            start, end, blocked,
            stock: state.availablePacks,
            vehicle: state.vehicleType.toLowerCase(),
            fleet: state.vehicleCount,
            strategy: strategies[state.strategy],
            include_playback: true,
        });
        if (result.graph_sha256 !== world.metadata.sha256["ginatilan_roads_clipped.geojson"] ||
            result.start !== start || result.strategy !== strategies[state.strategy] ||
            !result.destinations?.some(site => site.node === end) ||
            result.playback?.version !== 1 || result.playback.vehicles?.length !== state.vehicleCount ||
            !Array.isArray(result.playback.events) || !result.playback.routes) {
            throw new Error("Python returned an incomplete timeline or a different graph.");
        }
        stateStore.savePreviewRun({scenario, result});
        setStatus("Preview ready. Opening Live 3D Simulation…");
        window.location.assign("../Live%20Simulation/live-simulation.html");
    } catch (error) {
        setBusy(false);
        setStatus(`Preview failed. ${error.message}`, true);
    }
});

async function initializeMap() {
    try {
        world = await loadWorld();
        const state = stateStore.getState();
        const {start, end, blocked} = stateStore.getGISSelection(world);
        renderSummary(state);
        byId("mapShell").hidden = false;
        byId("mapLegend").hidden = false;
        byId("mapSources").hidden = false;
        const preview = createRoutePreview(world, {start, end, blocked});
        const roadCount = world.metadata.road_features.toLocaleString();
        mapStatus.textContent = `${roadCount} road features · Choose warehouse and receiving points in GIS Road Network.`;
        if (start === null || end === null) return;
        if (start === end) {
            mapStatus.textContent = `${roadCount} road features · Choose distinct warehouse and receiving points.`;
            return;
        }
        mapStatus.textContent = `${roadCount} road features · Checking the selected route…`;
        try {
            const {route} = await routeFromPython({start, end, blocked});
            preview.showRoute(route?.nodes ?? []);
            mapStatus.textContent = route
                ? `${roadCount} road features · ${(route.distance_m / 1000).toFixed(2)} km selected route.`
                : `${roadCount} road features · No connected route for the selected points and closures.`;
        } catch (error) {
            mapStatus.textContent = `${roadCount} road features · Route unavailable. ${error.message}`;
        }
    } catch (error) {
        mapStatus.textContent = `Road network unavailable. Open this page through the Python server and reload. ${error.message}`;
    }
}

window.addEventListener("pageshow", event => {
    if (event.persisted) window.location.reload();
});
applyDraft(stateStore.getState());
renderSummary(saveDraft());
initializeMap();