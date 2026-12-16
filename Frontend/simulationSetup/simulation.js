import {loadWorld} from "../../web/api.js";
import {activeDepotName, previewRoutes, runGISPlan, travelModelLabel} from "../gis-planning.js";
import {createRoutePreview} from "./route-preview.js";

const byId = id => document.getElementById(id);
const stateStore = window.ReliefSimSimulationState;
const form = byId("setupForm");
const nameInput = byId("scenarioName");
const descriptionInput = byId("scenarioDescription");
const packsInput = byId("availablePacks");
const packKgInput = byId("packKg");
const customPayloadKgInput = byId("customPayloadKg");
const customSpeedKphInput = byId("customSpeedKph");
const customFuelLPer100KmInput = byId("customFuelLPer100Km");
const customInputs = {
    payloadKg: customPayloadKgInput,
    speedKph: customSpeedKphInput,
    fuelLPer100Km: customFuelLPer100KmInput,
};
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
const conditions = {Normal: "Open", Interrupted: "Interrupted", "Under Clearing": "Under Clearing"};
const strategyLabels = {"Closest-first": "Closest-first", "Highest-need-first": "Highest-unmet-need-first"};
const customCategory = vehicleType => ({
    Custom_truck: "truck", Custom_car: "car", Custom_motorcycle: "motorcycle",
}[vehicleType]);
const customSelected = () => Boolean(customCategory(form.elements.vehicleType.value));
const fieldChecks = [
    { step: 0, input: nameInput, isValid: () => Boolean(nameInput.value.trim()), message: "Enter a scenario name." },
    { step: 1, input: packsInput, isValid: () => packsInput.validity.valid, message: "Enter a whole number from 0 to 100,000." },
    { step: 1, input: packKgInput, isValid: () => packKgInput.validity.valid, message: "Enter pack mass from 0.1 to 100 kg." },
    { step: 1, input: customPayloadKgInput,
        isValid: () => !customSelected() || (customPayloadKgInput.validity.valid
            && (!packKgInput.validity.valid || customPayloadKgInput.valueAsNumber >= packKgInput.valueAsNumber)),
        message: "Enter a usable payload at least as large as one pack." },
    { step: 1, input: customSpeedKphInput,
        isValid: () => !customSelected() || customSpeedKphInput.validity.valid,
        message: "Enter a custom speed from 1 to 150 km/h." },
    { step: 1, input: customFuelLPer100KmInput,
        isValid: () => !customSelected() || customFuelLPer100KmInput.validity.valid,
        message: "Enter fuel use from 0.1 to 100 L/100 km." },
];
let {vehicleCount} = stateStore.getState();
let activeStep = 0;
let world;
let busy = false;

function renderProgress() {
    const valid = [
        fieldChecks.filter(check => check.step === 0).every(check => check.isValid()),
        fieldChecks.filter(check => check.step === 1).every(check => check.isValid()),
        Boolean(form.elements.strategy.value),
        false,
    ];
    stepButtons.forEach((button, index) => {
        const active = index === activeStep;
        const completed = !active && confirmedSteps.has(index) && valid[index];
        const status = active ? "active" : completed ? "completed" : "upcoming";
        button.dataset.status = status;
        button.setAttribute("aria-label", `Step ${index + 1}, ${stepLabels[index]}, ${stepStatusLabels[status]}`);
        button.querySelector(".step-status").textContent = stepStatusLabels[status];
        button.dataset.tip = `${stepLabels[index]} · ${stepStatusLabels[status]}`;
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
    showStep(check.step, false);
    showFieldError(check, true);
    check.input.focus();
}

function advanceStep() {
    const invalid = fieldChecks.find(check => check.step === activeStep && !check.isValid());
    if (invalid) {
        focusInvalidField(invalid);
        return;
    }
    confirmedSteps.add(activeStep);
    showStep(activeStep + 1);
}

stepButtons.forEach((button, index) => button.addEventListener("click", () => showStep(index)));
previousStep.addEventListener("click", () => showStep(activeStep - 1));
nextStep.addEventListener("click", advanceStep);
byId("reviewDisaster").addEventListener("click", () => showStep(panels.length - 1));

function setStatus(message, error = false) {
    setupStatus.textContent = message;
    setupStatus.dataset.error = String(error);
}

function saveDraft() {
    const vehicleType = form.elements.vehicleType.value;
    const current = stateStore.getState();
    const customVehicleSpecs = current.customVehicleSpecs;
    const category = customCategory(vehicleType);
    if (category) {
        for (const [key, input] of Object.entries(customInputs)) {
            if (input.validity.valid) customVehicleSpecs[category][key] = input.valueAsNumber;
        }
    }
    const packKg = packKgInput.validity.valid ? packKgInput.valueAsNumber : current.packKg;
    const patch = {
        scenarioName: nameInput.value,
        scenarioDescription: descriptionInput.value,
        vehicleType,
        vehicleCount,
        customVehicleSpecs,
        packKg,
        roadCondition: form.elements.roadCondition.value,
        strategy: form.elements.strategy.value,
        terrainModel: form.elements.travelModel.value === "terrain",
    };
    if (packsInput.validity.valid) patch.availablePacks = packsInput.valueAsNumber;
    return stateStore.updateScenario(patch);
}

function hasDistinctReceivers({start, destinations}) {
    return start !== null && destinations.length > 0 && destinations.every(site => site.node !== start);
}

function renderSummary(state) {
    const selection = stateStore.getGISSelection(world);
    const {start, destinations, blocked} = selection;
    const packs = packsInput.valueAsNumber;
    const values = {
        name: state.scenarioName.trim() || "Unnamed scenario",
        condition: conditions[state.roadCondition],
        fleet: `${state.vehicleCount} × ${stateStore.getVehicleProfile(state).label} · ` +
            `${state.capacityPerVehicle} packs each`,
        packs: packsInput.validity.valid ? `${packs.toLocaleString()} packs` : "Enter 0–100,000",
        strategy: strategyLabels[state.strategy],
        travelModel: travelModelLabel(state.terrainModel),
        warehouse: start === null ? "Choose in GIS" : activeDepotName(selection),
        receiver: destinations.length ? `${destinations.length} selected in GIS` : "Choose in GIS",
        closures: blocked.length.toLocaleString(),
        selectedClosures: blocked.length ? blocked.map(edge => `Link ${edge}`).join(", ") : "None selected",
    };
    for (const field of summaryFields) field.textContent = values[field.dataset.summary];
    const receivers = destinations.map(site => site.node);
    const nodes = {
        warehouse: start === null ? "" : `Road node ${start}`,
        receiver: receivers.length ? `Road node${receivers.length === 1 ? "" : "s"} ${receivers.join(", ")}` : "",
    };
    for (const detail of nodeDetails) {
        detail.textContent = nodes[detail.dataset.node];
        detail.hidden = !detail.textContent;
    }

    const demand = destinations.reduce((total, site) => total + site.demand, 0);
    const demandLabel = `${demand.toLocaleString()} packs`;
    byId("previewDemand").textContent = demandLabel;
    byId("planDemand").textContent = destinations.length ? demandLabel : "Choose receivers";
    byId("planCapacity").textContent = `${state.fleetCapacity.toLocaleString()} packs`;
    const shortfall = byId("planShortfall");
    const gap = Math.max(0, demand - packs);
    shortfall.textContent = !destinations.length ? "Choose receivers"
        : packsInput.validity.valid ? `${gap.toLocaleString()} packs` : "Check supply";
    shortfall.classList.toggle("closure-help", packsInput.validity.valid && gap > 0);
    const missingClosures = Boolean(world) && state.roadCondition === "Interrupted" && blocked.length === 0;
    const conditionMessage = missingClosures ? reviewClosureHelp.textContent : defaultConditionHelp;
    if (conditionHelp.textContent !== conditionMessage) conditionHelp.textContent = conditionMessage;
    conditionHelp.classList.toggle("closure-help", missingClosures);
    reviewClosureHelp.hidden = !missingClosures;
    reviewGISHelp.hidden = hasDistinctReceivers(selection);
    byId("fleetQuantity").value = state.vehicleCount;
    byId("fleetCapacity").textContent = `${state.fleetCapacity.toLocaleString()} packs per dispatch wave`;
    decrease.disabled = busy || state.vehicleCount === 1;
    increase.disabled = busy || state.vehicleCount === 10;
}

function setVehicleIcon(id, iconName) {
    const icon = byId(id);
    if (icon.classList.contains("lucide-" + iconName)) return;
    const placeholder = document.createElement("i");
    placeholder.id = id;
    placeholder.setAttribute("aria-hidden", "true");
    placeholder.dataset.lucide = iconName;
    icon.replaceWith(placeholder);
}

function setCustomInputs(spec) {
    customPayloadKgInput.value = spec.payloadKg;
    customSpeedKphInput.value = spec.speedKph;
    customFuelLPer100KmInput.value = spec.fuelLPer100Km;
}

function renderVehicleDetails(state) {
    const profile = stateStore.getVehicleProfile(state);
    byId("customVehicleSpecs").hidden = !profile.custom;
    byId("selectedVehicleName").textContent = profile.label;
    byId("selectedPayloadField").hidden = !profile.custom;
    const payloadValid = !profile.custom || customPayloadKgInput.validity.valid;
    const capacityValid = !profile.custom || (payloadValid && packKgInput.validity.valid);
    const display = (input, value, unit) => !profile.custom || input.validity.valid
        ? `${value?.toLocaleString()} ${unit}` : "—";
    byId("selectedPayload").textContent = profile.custom ? display(customPayloadKgInput, profile.payloadKg, "kg") : "";
    byId("selectedSpeed").textContent = display(customSpeedKphInput, profile.speedKph, "km/h");
    byId("selectedFuel").textContent = display(customFuelLPer100KmInput, profile.fuelLPer100Km, "L/100 km");
    byId("derivedPacks").textContent = capacityValid ? profile.capacityPacks.toLocaleString() : "—";
    byId("derivedFleet").textContent = capacityValid ? state.fleetCapacity.toLocaleString() : "—";
    const waves = state.fleetCapacity > 0 ? Math.ceil(state.availablePacks / state.fleetCapacity) : null;
    byId("derivedWaves").textContent = capacityValid && packsInput.validity.valid
        ? waves?.toLocaleString() ?? "—" : "—";
    document.querySelectorAll(".vehicle-category").forEach(button => {
        const active = button.dataset.category === profile.category;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
    });
    document.querySelectorAll(".vehicle-models .vehicle").forEach(label => {
        label.hidden = label.dataset.category !== profile.category;
    });
    setVehicleIcon("selectedVehicleIcon", profile.icon);
    setVehicleIcon("summaryVehicleIcon", profile.icon);
    window.lucide?.createIcons?.();
}

function syncDraft() {
    confirmedSteps.delete(activeStep);
    setStatus("");
    const state = saveDraft();
    renderSummary(state);
    renderVehicleDetails(state);
    renderProgress();
}

function applyDraft(state) {
    vehicleCount = Math.min(state.vehicleCount, 10);
    nameInput.value = state.scenarioName;
    descriptionInput.value = state.scenarioDescription;
    packsInput.value = Math.min(state.availablePacks, 100000);
    packKgInput.value = state.packKg ?? 10;
    form.elements.vehicleType.value = state.vehicleType;
    const category = customCategory(state.vehicleType);
    if (category) setCustomInputs(state.customVehicleSpecs[category]);
    form.elements.roadCondition.value = state.roadCondition;
    form.elements.strategy.value = state.strategy;
    form.elements.travelModel.value = state.terrainModel ? "terrain" : "flat";
}

form.addEventListener("input", event => {
    if (event.target.name === "vehicleType") return;
    for (const check of fieldChecks) {
        if (check.input.hasAttribute("aria-invalid")) showFieldError(check, !check.isValid());
    }
    syncDraft();
});

form.querySelectorAll('input[name="vehicleType"]').forEach(input => input.addEventListener("change", () => {
    const category = customCategory(input.value);
    if (category) setCustomInputs(stateStore.getState().customVehicleSpecs[category]);
    for (const check of fieldChecks.filter(check => Object.values(customInputs).includes(check.input))) {
        showFieldError(check, false);
    }
    syncDraft();
}));

document.querySelectorAll(".vehicle-category").forEach(button => button.addEventListener("click", () => {
    if (button.getAttribute("aria-pressed") === "true") return;
    form.querySelector(`.vehicle[data-category="${button.dataset.category}"] input`).click();
}));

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
    for (const control of form.querySelectorAll("input, textarea, .vehicle-category, #saveSetup, #runSimulation")) {
        control.disabled = value;
    }
    runButton.querySelector("span").textContent = value ? "Running…" : "Run Preview";
    runButton.dataset.tip = value ? "Running…" : "Run Preview";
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
    const selection = stateStore.getGISSelection(world);
    if (!hasDistinctReceivers(selection)) {
        setStatus("Choose distinct warehouse and receiving points in GIS Road Network.", true);
        return;
    }

    const state = saveDraft();
    setBusy(true);
    setStatus("Running the simulation in Python…");

    try {
        const run = await runGISPlan(selection, state);
        stateStore.savePreviewRun(run);
        setStatus("Preview ready. Opening Live 3D Simulation…");
        window.location.assign("../Live%20Simulation/live-simulation.html");
    } catch (error) {
        setBusy(false);
        setStatus(`Preview failed. ${error.message}`, true);
    }
});

async function showOpenRoutes(preview, selection) {
    const access = byId("planAccess");
    access.textContent = "Checking routes…";
    try {
        // The route preview uses zero demand. Keep the actual assumptions from GIS.
        const {destinations} = await preview;
        const reachable = destinations.filter(site => site.reachable).length;
        const rows = destinations.map(({name, reachable, distance_m}, index) => {
            const row = document.createElement("div");
            const label = document.createElement("dt");
            const status = document.createElement("dd");
            const demand = selection.destinations[index].demand;
            label.textContent = `${index + 1}. ${name} · ${demand.toLocaleString()} packs`;
            status.textContent = reachable ? `Reachable · ${distance_m.toLocaleString()} m` : "Unreachable";
            status.classList.toggle("closure-help", !reachable);
            row.append(label, status);
            return row;
        });
        byId("planRoutes").replaceChildren(...rows);
        access.textContent = `${reachable} reachable · ${destinations.length - reachable} unreachable`;
    } catch (error) {
        access.textContent = `Check unavailable. ${error.message}`;
    }
}

async function initializeMap() {
    try {
        world = await loadWorld();
        const state = stateStore.getState();
        const selection = stateStore.getGISSelection(world);
        renderSummary(state);
        byId("mapShell").hidden = false;
        byId("mapLegend").hidden = false;
        byId("mapSources").hidden = false;
        const map = createRoutePreview(world, selection);
        const roadCount = world.metadata.road_features.toLocaleString();
        mapStatus.textContent = `${roadCount} road features · Choose warehouse and receiving points in GIS Road Network.`;
        if (!hasDistinctReceivers(selection)) {
            byId("planAccess").textContent = "Choose a depot and distinct receivers in GIS";
            return;
        }
        // Reuse the scenario preview unless saved closures require a separate open-road check.
        const scenarioPreview = previewRoutes(selection, state);
        const openPreview = selection.blocked.length ? previewRoutes({...selection, blocked: []}, state) : scenarioPreview;
        showOpenRoutes(openPreview, selection);
        mapStatus.textContent = `${roadCount} road features · Checking the selected routes…`;
        try {
            const result = await scenarioPreview;
            const paths = Object.values(result.playback.routes);
            map.showRoutes(paths.map(route => route.nodes));
            const count = result.destinations.length - paths.length;
            mapStatus.textContent = `${roadCount} road features · ${paths.length} selected routes available · ${count} unreachable.`;
        } catch (error) {
            mapStatus.textContent = `${roadCount} road features · Route unavailable. ${error.message}`;
        }
    } catch (error) {
        byId("planAccess").textContent = "Road network unavailable. Reload to retry.";
        mapStatus.textContent = `Road network unavailable. Open this page through the Python server and reload. ${error.message}`;
    }
}

window.addEventListener("pageshow", event => {
    if (event.persisted) window.location.reload();
});
applyDraft(stateStore.getState());
const initialState = saveDraft();
renderSummary(initialState);
renderVehicleDetails(initialState);
showStep(0, false);
initializeMap();
