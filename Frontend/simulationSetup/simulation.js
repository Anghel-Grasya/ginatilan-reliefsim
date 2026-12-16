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
// Capacity (whole packs) of the selected vehicle at the pack mass currently typed in the form.
const selectedVehicleCapacity = () => stateStore.getVehicleProfile(
    {...stateStore.getState(), packKg: packKgInput.valueAsNumber}).capacityPacks;
const fieldChecks = [
    { step: 0, input: nameInput, isValid: () => Boolean(nameInput.value.trim()), message: "Enter a scenario name." },
    { step: 1, input: packsInput, isValid: () => packsInput.validity.valid, message: "Enter a whole number from 0 to 100,000." },
    { step: 1, input: packKgInput,
        isValid: () => packKgInput.validity.valid && selectedVehicleCapacity() >= 1,
        get message() {
            return packKgInput.validity.valid ? "The selected vehicle can’t carry one pack. Lower the pack mass or edit the vehicle’s payload."
                : "Enter pack mass from 0.1 to 100 kg.";
        } },
];
let {vehicleCount} = stateStore.getState();
let viewCategory = stateStore.getVehicleProfile().category;
let listKey = "";
let openMenu = null;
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
    const packKg = packKgInput.validity.valid ? packKgInput.valueAsNumber : current.packKg;
    const patch = {
        scenarioName: nameInput.value,
        scenarioDescription: descriptionInput.value,
        vehicleType,
        vehicleCount,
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

function vehicleSpecText(profile) {
    return `${profile.capacityPacks.toLocaleString()} packs · ${profile.speedKph} km/h · ${profile.fuelLPer100Km} L/100 km`;
}

function menuItem(action, icon, label, disabled = false) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "vehicle-menu-item";
    item.setAttribute("role", "menuitem");
    item.dataset.action = action;
    item.disabled = disabled;
    if (action === "delete") item.classList.add("danger");
    const glyph = document.createElement("i");
    glyph.dataset.lucide = icon;
    glyph.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    text.textContent = label;
    item.append(glyph, text);
    return item;
}

function buildVehicleCard(vehicle, state) {
    const profile = stateStore.getVehicleProfile({...state, vehicleType: vehicle.id});
    const card = document.createElement("div");
    card.className = "vehicle-card";
    card.dataset.id = vehicle.id;
    card.dataset.category = vehicle.category;

    const label = document.createElement("label");
    label.className = "choice vehicle";
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "vehicleType";
    input.value = vehicle.id;
    const body = document.createElement("span");
    const glyph = document.createElement("i");
    glyph.dataset.lucide = profile.icon;
    glyph.setAttribute("aria-hidden", "true");
    const name = document.createElement("strong");
    name.textContent = vehicle.label;
    const specs = document.createElement("small");
    specs.textContent = vehicleSpecText(profile);
    body.append(glyph, name, specs);
    label.append(input, body);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "vehicle-menu-btn";
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-label", `More actions for ${vehicle.label}`);
    button.dataset.tip = "More actions";
    const dots = document.createElement("i");
    dots.dataset.lucide = "ellipsis-vertical";
    dots.setAttribute("aria-hidden", "true");
    button.append(dots);

    const menu = document.createElement("div");
    menu.className = "vehicle-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", `${vehicle.label} actions`);
    menu.hidden = true;
    menu.append(menuItem("edit", "pencil", "Edit"),
        menuItem("delete", "trash-2", "Delete", state.vehicles.length <= 1));
    card.append(label, button, menu);
    return card;
}

// Rebuild the cards only when the list itself changed, so keyboard focus survives ordinary edits.
function renderVehicleList(state) {
    const container = byId("vehicleModels");
    const key = JSON.stringify([state.vehicles, state.packKg]);
    if (key !== listKey) {
        listKey = key;
        closeMenu();
        container.replaceChildren(...state.vehicles.map(vehicle => buildVehicleCard(vehicle, state)));
        for (const button of container.querySelectorAll(".vehicle-menu-btn")) button.disabled = busy;
    }
    let visible = 0;
    for (const card of container.children) {
        const show = card.dataset.category === viewCategory;
        card.hidden = !show;
        if (show) visible++;
        card.querySelector("input").checked = card.dataset.id === state.vehicleType;
    }
    byId("vehicleEmpty").hidden = visible > 0;
}

function renderVehicleDetails(state) {
    const profile = stateStore.getVehicleProfile(state);
    renderVehicleList(state);
    byId("selectedVehicleName").textContent = profile.label;
    byId("selectedPayloadField").hidden = !profile.custom;
    const capacityValid = !profile.custom || packKgInput.validity.valid;
    byId("selectedPayload").textContent = profile.custom ? `${profile.payloadKg.toLocaleString()} kg` : "";
    byId("selectedSpeed").textContent = `${profile.speedKph.toLocaleString()} km/h`;
    byId("selectedFuel").textContent = `${profile.fuelLPer100Km.toLocaleString()} L/100 km`;
    byId("derivedPacks").textContent = capacityValid ? profile.capacityPacks.toLocaleString() : "—";
    byId("derivedFleet").textContent = capacityValid ? state.fleetCapacity.toLocaleString() : "—";
    const waves = state.fleetCapacity > 0 ? Math.ceil(state.availablePacks / state.fleetCapacity) : null;
    byId("derivedWaves").textContent = capacityValid && packsInput.validity.valid
        ? waves?.toLocaleString() ?? "—" : "—";
    document.querySelectorAll(".vehicle-category").forEach(button => {
        const active = button.dataset.category === viewCategory;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
    });
    const lastVehicle = state.vehicles.length <= 1;
    byId("editSelectedVehicle").disabled = busy;
    byId("deleteSelectedVehicle").disabled = busy || lastVehicle;
    byId("deleteSelectedVehicle").dataset.tip = lastVehicle ? "At least one vehicle is required" : "Delete vehicle";
    byId("addVehicle").disabled = busy || state.vehicles.length >= stateStore.vehicleLimits.maxVehicles;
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

byId("vehicleModels").addEventListener("change", event => {
    if (event.target.name !== "vehicleType") return;
    viewCategory = event.target.closest(".vehicle-card").dataset.category;
    for (const check of fieldChecks) if (check.input === packKgInput) showFieldError(check, false);
    syncDraft();
});

document.querySelectorAll(".vehicle-category").forEach(button => button.addEventListener("click", () => {
    if (button.getAttribute("aria-pressed") === "true") return;
    viewCategory = button.dataset.category;
    const first = byId("vehicleModels").querySelector(`.vehicle-card[data-category="${viewCategory}"] input`);
    if (first) first.click();
    else syncDraft();
}));

decrease.addEventListener("click", () => {
    vehicleCount--;
    syncDraft();
});

increase.addEventListener("click", () => {
    vehicleCount++;
    syncDraft();
});

/* Vehicle actions: 3-dot menu, add / edit dialog, confirm-delete dialog */
const vehicleDialog = byId("vehicleDialog");
const vehicleForm = byId("vehicleForm");
const deleteDialog = byId("deleteVehicleDialog");
const dialogFields = {
    name: byId("vehicleName"),
    payloadKg: byId("vehiclePayload"),
    speedKph: byId("vehicleSpeed"),
    fuelLPer100Km: byId("vehicleFuel"),
};
const kindInputs = [...vehicleForm.querySelectorAll('input[name="vehicleKind"]')];
let editingId = null;
let originalVehicle = null;
let deletingId = null;
let dialogOpener = null;

function closeMenu(restoreFocus = false) {
    if (!openMenu) return;
    const {button, menu, card} = openMenu;
    openMenu = null;
    menu.hidden = true;
    card.classList.remove("menu-open");
    button.setAttribute("aria-expanded", "false");
    if (restoreFocus) button.focus();
}

function toggleMenu(button) {
    const card = button.closest(".vehicle-card");
    const wasOpen = openMenu?.button === button;
    closeMenu();
    if (wasOpen) return;
    const menu = card.querySelector(".vehicle-menu");
    menu.hidden = false;
    card.classList.add("menu-open");
    button.setAttribute("aria-expanded", "true");
    openMenu = {button, menu, card};
    menu.querySelector("button:not(:disabled)")?.focus();
}

function showVehicleStatus(message) {
    setStatus(message);
}

function focusSelectedVehicle() {
    byId("vehicleModels").querySelector(".vehicle-card:not([hidden]) input:checked")?.focus();
}

// Re-render the card list from the store, then let the normal draft sync refresh everything else.
function refreshVehicles() {
    renderVehicleList(stateStore.getState());
    syncDraft();
}

function setDialogError(key, message) {
    const input = dialogFields[key];
    byId(`${input.id}Error`).textContent = message;
    if (message) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
}

function dialogPackNote() {
    const {packKg} = stateStore.getState();
    const payload = dialogFields.payloadKg.valueAsNumber;
    const note = byId("vehiclePackNote");
    note.textContent = Number.isFinite(payload) && payload >= 0.1 && payload <= 100000
        ? `At ${packKg} kg per pack this vehicle carries ${stateStore.packsForPayload(payload, packKg).toLocaleString()} packs per trip.`
        : `Payload is converted to whole packs using the pack mass (${packKg} kg).`;
}

function openVehicleDialog(id, opener) {
    const state = stateStore.getState();
    editingId = id ?? null;
    vehicleDialog.returnValue = "";
    dialogOpener = opener ?? null;
    let values;
    let category;
    if (editingId) {
        const profile = stateStore.getVehicleProfile({...state, vehicleType: editingId});
        category = profile.category;
        // Built-in vehicles list their capacity in packs; show it as a payload so every vehicle edits the same way.
        const payloadKg = profile.custom ? profile.payloadKg : Number((profile.capacityPacks * state.packKg).toFixed(1));
        values = {name: profile.label, payloadKg, speedKph: profile.speedKph, fuelLPer100Km: profile.fuelLPer100Km};
    } else {
        category = viewCategory;
        values = {name: "", ...stateStore.getCategoryDefaults(category)};
    }
    originalVehicle = editingId ? {...values, category} : null;
    const builtIn = editingId && !stateStore.getVehicleProfile({...state, vehicleType: editingId}).custom;
    byId("vehicleModelNote").hidden = !builtIn;
    byId("vehicleDialogTitle").textContent = editingId ? "Edit vehicle" : "Add vehicle";
    for (const [key, input] of Object.entries(dialogFields)) {
        input.value = values[key];
        setDialogError(key, "");
    }
    for (const input of kindInputs) {
        input.checked = input.value === category;
        input.disabled = Boolean(editingId);
    }
    dialogPackNote();
    vehicleDialog.showModal();
    dialogFields.name.focus();
    window.lucide?.createIcons?.();
}

function validateVehicleDialog() {
    const {packKg} = stateStore.getState();
    const fields = dialogFields;
    const range = (input, min, max) => Number.isFinite(input.valueAsNumber)
        && input.valueAsNumber >= min && input.valueAsNumber <= max;
    const problems = {};
    if (!fields.name.value.trim()) problems.name = "Enter a vehicle name.";
    if (!range(fields.payloadKg, 0.1, 100000)) problems.payloadKg = "Enter a usable payload from 0.1 to 100,000 kg.";
    else if (fields.payloadKg.valueAsNumber < packKg) {
        problems.payloadKg = `Enter a usable payload of at least one pack (${packKg} kg).`;
    }
    if (!range(fields.speedKph, 1, 150)) problems.speedKph = "Enter a speed from 1 to 150 km/h.";
    if (!range(fields.fuelLPer100Km, 0.1, 100)) problems.fuelLPer100Km = "Enter fuel use from 0.1 to 100 L/100 km.";
    for (const key of Object.keys(fields)) setDialogError(key, problems[key] ?? "");
    const first = Object.keys(fields).find(key => problems[key]);
    if (first) fields[first].focus();
    return !first;
}

function openDeleteDialog(id, opener) {
    const state = stateStore.getState();
    if (state.vehicles.length <= 1) return;
    deletingId = id;
    deleteDialog.returnValue = "";
    dialogOpener = opener ?? null;
    const profile = stateStore.getVehicleProfile({...state, vehicleType: id});
    byId("deleteVehicleTitle").textContent = `Delete “${profile.label}”?`;
    byId("deleteVehicleDescription").textContent = "It will be removed from the vehicle list. This can’t be undone. To restore the original vehicles, use Reset all in Settings.";
    const note = byId("deleteVehicleNote");
    note.hidden = id !== state.vehicleType;
    note.textContent = id === state.vehicleType ? "This is the selected vehicle. Another vehicle will be selected instead." : "";
    deleteDialog.showModal();
    byId("cancelDeleteVehicle").focus();
}

function restoreOpenerFocus() {
    if (dialogOpener?.isConnected && !dialogOpener.disabled) dialogOpener.focus();
    dialogOpener = null;
}

byId("vehicleModels").addEventListener("click", event => {
    const toggle = event.target.closest(".vehicle-menu-btn");
    if (toggle) {
        toggleMenu(toggle);
        return;
    }
    const item = event.target.closest(".vehicle-menu-item");
    if (!item) return;
    const card = item.closest(".vehicle-card");
    const opener = card.querySelector(".vehicle-menu-btn");
    closeMenu();
    if (item.dataset.action === "edit") openVehicleDialog(card.dataset.id, opener);
    else openDeleteDialog(card.dataset.id, opener);
});

byId("vehicleModels").addEventListener("keydown", event => {
    if (!openMenu) return;
    const items = [...openMenu.menu.querySelectorAll("button:not(:disabled)")];
    const index = items.indexOf(document.activeElement);
    if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        items[(index + step + items.length) % items.length]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        items[event.key === "Home" ? 0 : items.length - 1]?.focus();
    } else if (event.key === "Tab") {
        closeMenu();
    }
});

document.addEventListener("click", event => {
    if (openMenu && !event.target.closest(".vehicle-card")) closeMenu();
});

byId("addVehicle").addEventListener("click", event => openVehicleDialog(null, event.currentTarget));
byId("editSelectedVehicle").addEventListener("click", event =>
    openVehicleDialog(stateStore.getState().vehicleType, event.currentTarget));
byId("deleteSelectedVehicle").addEventListener("click", event =>
    openDeleteDialog(stateStore.getState().vehicleType, event.currentTarget));

dialogFields.payloadKg.addEventListener("input", dialogPackNote);
for (const [key, input] of Object.entries(dialogFields)) {
    input.addEventListener("input", () => { if (input.hasAttribute("aria-invalid")) setDialogError(key, ""); });
}
byId("vehicleCancel").addEventListener("click", () => vehicleDialog.close());
byId("vehicleDialogClose").addEventListener("click", () => vehicleDialog.close());
vehicleDialog.addEventListener("close", () => { if (vehicleDialog.returnValue !== "saved") restoreOpenerFocus(); });

vehicleForm.addEventListener("submit", event => {
    event.preventDefault();
    if (!validateVehicleDialog()) return;
    if (originalVehicle && Object.entries(dialogFields).every(([key, field]) =>
        originalVehicle[key] === (key === "name" ? field.value.trim() : field.valueAsNumber))) {
        vehicleDialog.close();
        return;
    }
    const adding = editingId === null;
    let vehicle;
    try {
        vehicle = stateStore.saveVehicle({
            id: editingId ?? undefined,
            label: dialogFields.name.value,
            category: kindInputs.find(input => input.checked).value,
            payloadKg: dialogFields.payloadKg.valueAsNumber,
            speedKph: dialogFields.speedKph.valueAsNumber,
            fuelLPer100Km: dialogFields.fuelLPer100Km.valueAsNumber,
        }, {select: adding});
    } catch (error) {
        dialogPackNote();
        byId("vehiclePackNote").textContent = error.message;
        return;
    }
    viewCategory = stateStore.getVehicleProfile().category;
    vehicleDialog.close("saved");
    refreshVehicles();
    if (!stateStore.isPersisted()) {
        setStatus("Vehicle changes could not be saved in browser storage.", true);
        return;
    }
    showVehicleStatus(adding ? `Added “${vehicle.label}” and selected it.` : `Saved changes to “${vehicle.label}”.`);
    byId("vehicleModels").querySelector(`.vehicle-card[data-id="${vehicle.id}"] input`)?.focus();
});

byId("cancelDeleteVehicle").addEventListener("click", () => deleteDialog.close());
deleteDialog.addEventListener("close", () => { if (deleteDialog.returnValue !== "deleted") restoreOpenerFocus(); });
byId("confirmDeleteVehicle").addEventListener("click", () => {
    const name = stateStore.getVehicleProfile({...stateStore.getState(), vehicleType: deletingId}).label;
    if (!stateStore.deleteVehicle(deletingId)) {
        deleteDialog.close();
        showVehicleStatus("At least one vehicle must remain in the list.");
        return;
    }
    deleteDialog.close("deleted");
    viewCategory = stateStore.getVehicleProfile().category;
    refreshVehicles();
    showVehicleStatus(`Deleted “${name}”.`);
    focusSelectedVehicle();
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
    for (const control of form.querySelectorAll("input, textarea, .vehicle-category, .vehicle-menu-btn, .vehicle-add, .vehicle-action, #saveSetup, #runSimulation")) {
        control.disabled = value;
    }
    runButton.querySelector("span").textContent = value ? "Running…" : "Run Preview";
    runButton.dataset.tip = value ? "Running…" : "Run Preview";
    decrease.disabled = value || vehicleCount === 1;
    increase.disabled = value || vehicleCount === 10;
    if (!value) renderVehicleDetails(stateStore.getState());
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
viewCategory = stateStore.getVehicleProfile().category;
renderVehicleList(stateStore.getState());
applyDraft(stateStore.getState());
const initialState = saveDraft();
renderSummary(initialState);
renderVehicleDetails(initialState);
showStep(0, false);
initializeMap();
