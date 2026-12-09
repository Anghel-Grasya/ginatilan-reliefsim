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
const stepNavigation = document.querySelector(".setup-navigation");
const panels = stepButtons.map(button => byId(button.getAttribute("aria-controls")));
const stepLabels = stepButtons.map(button => button.querySelector(".step-label").textContent);
const confirmedSteps = new Set();
const stepStatusLabels = {active: "Current", completed: "Completed", upcoming: "Upcoming"};
const previousStep = byId("previousStep");
const nextStep = byId("nextStep");
const mapStatus = byId("mapStatus");
const setupStatus = byId("setupStatus");
const summaryFields = form.querySelectorAll("[data-summary]");
const nodeDetails = form.querySelectorAll("[data-node]");
const conditionHelp = byId("conditionHelp");
const defaultConditionHelp = conditionHelp.textContent;
const reviewClosureHelp = byId("reviewClosureHelp");
const reviewGISHelp = byId("reviewGISHelp");
const previewDemand = 800;
const capacities = {Truck: 100, Car: 30, Motorcycle: 10};
const conditions = {Normal: "Open", Interrupted: "Interrupted", "Under Clearing": "Under Clearing"};
const strategies = {
    "Closest-first": { label: "Closest-first", policy: "nearest" },
    "Highest-need-first": { label: "Highest-unmet-need-first", policy: "priority" },
};
const fieldChecks = [
    { input: nameInput, isValid: () => Boolean(nameInput.value.trim()), message: "Enter a scenario name." },
    { input: packsInput, isValid: () => packsInput.validity.valid, message: "Enter a whole number from 0 to 100,000." },
];
let {vehicleCount} = stateStore.getState();
let activeStep = 0;
let world;
let busy = false;

function renderProgress() {
    const valid = [...fieldChecks.map(check => check.isValid()), Boolean(form.elements.strategy.value), false];
    stepButtons.forEach((button, index) => {
        const active = index === activeStep;
        const completed = !active && confirmedSteps.has(index) && valid[index];
        const status = active ? "active" : completed ? "completed" : "upcoming";
        button.dataset.status = status;
        button.setAttribute("aria-label", `Step ${index + 1}, ${stepLabels[index]}, ${stepStatusLabels[status]}`);
        button.querySelector(".step-status").textContent = stepStatusLabels[status];
        if (active) button.setAttribute("aria-current", "step");
        else button.removeAttribute("aria-current");
        button.querySelector(".step-number").textContent = completed ? "✓" : index + 1;
    });
}

function showStep(index, focusSection = true) {
    activeStep = index;
    panels.forEach((panel, position) => { panel.hidden = position !== index; });
    previousStep.hidden = index === 0;
    nextStep.hidden = index === panels.length - 1;
    renderProgress();
    if (!focusSection) return;

    const heading = panels[index].querySelector("h2");
    heading.focus({preventScroll: true});
    if (heading.getBoundingClientRect().top < Math.max(0, stepNavigation.getBoundingClientRect().bottom)) {
        heading.scrollIntoView({block: "start"});
    }
}

function showFieldError(check, show) {
    if (show) check.input.setAttribute("aria-invalid", "true");
    else check.input.removeAttribute("aria-invalid");
    byId(`${check.input.id}Error`).textContent = show ? check.message : "";
}

function focusInvalidField(check) {
    showStep(fieldChecks.indexOf(check), false);
    showFieldError(check, true);
    check.input.focus();
}

function advanceStep() {
    const check = fieldChecks[activeStep];
    if (check && !check.isValid()) {
        focusInvalidField(check);
        return;
    }
    confirmedSteps.add(activeStep);
    showStep(activeStep + 1);
}

stepButtons.forEach((button, index) => button.addEventListener("click", () => showStep(index)));
previousStep.addEventListener("click", () => showStep(activeStep - 1));
nextStep.addEventListener("click", advanceStep);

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
        name: state.scenarioName.trim() || "Unnamed scenario",
        condition: conditions[state.roadCondition],
        fleet: `${state.vehicleCount} × ${state.vehicleType} · ${state.capacityPerVehicle} packs each`,
        packs: packsInput.validity.valid ? `${packs.toLocaleString()} packs` : "Enter 0–100,000",
        strategy: strategies[state.strategy].label,
        warehouse: start === null ? "Choose in GIS" : "Selected in GIS",
        receiver: end === null ? "Choose in GIS" : "Selected in GIS",
        closures: blocked.length.toLocaleString(),
        selectedClosures: blocked.length ? blocked.map(edge => `Link ${edge}`).join(", ") : "None selected",
    };
    for (const field of summaryFields) field.textContent = values[field.dataset.summary];
    const nodes = {warehouse: start, receiver: end};
    for (const detail of nodeDetails) {
        const node = nodes[detail.dataset.node];
        detail.hidden = node === null;
        detail.textContent = detail.hidden ? "" : `Road node ${node}`;
    }
    const missingClosures = Boolean(world) && state.roadCondition === "Interrupted" && blocked.length === 0;
    const conditionMessage = missingClosures ? reviewClosureHelp.textContent : defaultConditionHelp;
    if (conditionHelp.textContent !== conditionMessage) conditionHelp.textContent = conditionMessage;
    conditionHelp.classList.toggle("closure-help", missingClosures);
    reviewClosureHelp.hidden = !missingClosures;
    reviewGISHelp.hidden = start !== null && end !== null && start !== end;
    byId("fleetQuantity").value = state.vehicleCount;
    byId("fleetCapacity").textContent = `${state.fleetCapacity.toLocaleString()} packs per dispatch wave`;
    decrease.disabled = busy || state.vehicleCount === 1;
    increase.disabled = busy || state.vehicleCount === 10;
}

function syncDraft() {
    confirmedSteps.delete(activeStep);
    setStatus("");
    renderSummary(saveDraft());
    renderProgress();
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

form.addEventListener("input", event => {
    const check = fieldChecks.find(field => field.input === event.target);
    if (check?.input.hasAttribute("aria-invalid")) showFieldError(check, !check.isValid());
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
    const invalid = fieldChecks.find(check => !check.isValid());
    if (!invalid) return true;
    focusInvalidField(invalid);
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
    if (busy) return;
    if (activeStep < panels.length - 1) {
        advanceStep();
        return;
    }
    if (!validateSetup()) return;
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
    const graphHash = world.metadata.sha256["ginatilan_roads_clipped.geojson"];
    const request = {
        scenario_id: `setup-${graphHash.slice(0, 12)}-${start}-${end}-${state.availablePacks}-${state.vehicleCount}-${state.vehicleType.toLowerCase()}`,
        seed: 0,
        start,
        blocked,
        graph_sha256: graphHash,
        stock: state.availablePacks,
        demand: previewDemand,
        vehicle: state.vehicleType.toLowerCase(),
        fleet: state.vehicleCount,
        strategy: strategies[state.strategy].policy,
        include_playback: true,
        destinations: [{id: "receiver", name: "Selected receiving point", node: end, demand: previewDemand}],
    };
    setBusy(true);
    setStatus("Running the simulation in Python…");

    try {
        const result = await simulateFromPython(request);
        const timeline = result?.playback;
        if (result?.graph_sha256 !== graphHash || result.scenario_id !== request.scenario_id ||
            ["start", "stock", "demand", "vehicle", "fleet", "strategy"].some(key => result[key] !== request[key]) ||
            !Array.isArray(result.blocked) || result.blocked.length !== blocked.length ||
            blocked.some(edge => !result.blocked.includes(edge)) ||
            !Array.isArray(result.destinations) || result.destinations.length !== 1 ||
            result.destinations[0].id !== "receiver" || result.destinations[0].node !== end ||
            result.destinations[0].demand !== previewDemand ||
            timeline?.version !== 1 || !Number.isFinite(timeline.duration_min) ||
            !Array.isArray(timeline.vehicles) || timeline.vehicles.length !== request.fleet ||
            !Array.isArray(timeline.events) || !timeline.routes ||
            result.destinations[0].reachable && !timeline.routes.receiver) {
            throw new Error("Python returned an incomplete timeline or different scenario inputs.");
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
byId("previewDemand").textContent = `${previewDemand.toLocaleString()} packs`;
applyDraft(stateStore.getState());
renderSummary(saveDraft());
showStep(0, false);
initializeMap();
