const stateStore = window.ReliefSimSimulationState;
const status = document.getElementById("settingsStatus");
const number = value => Number(value || 0).toLocaleString();

function renderSettings() {
    const state = stateStore.getState();
    const values = {
        scenarioName: state.scenarioName || "Unnamed scenario",
        roadCondition: state.roadCondition,
        fleet: `${state.vehicleCount} × ${state.vehicleType} · ${number(state.fleetCapacity)} packs capacity`,
        availablePacks: number(state.availablePacks),
        strategy: state.strategy,
        runCount: number(stateStore.getPreviewRuns().length),
    };
    for (const [key, value] of Object.entries(values)) {
        document.querySelector(`[data-setting="${key}"]`).textContent = value;
    }
}

document.getElementById("resetSetup").addEventListener("click", () => {
    if (!window.confirm("Reset the saved scenario setup to its default values? Completed runs will not be removed.")) return;
    try {
        stateStore.resetScenario();
        renderSettings();
        status.textContent = "Scenario setup reset to defaults.";
    } catch (error) {
        status.textContent = `Could not reset the setup. ${error.message}`;
    }
});

document.getElementById("clearRuns").addEventListener("click", () => {
    if (!window.confirm("Clear all completed preview runs from this browser tab?")) return;
    try {
        stateStore.clearPreviewRuns();
        renderSettings();
        status.textContent = "Completed preview runs cleared from this tab.";
    } catch (error) {
        status.textContent = `Could not clear the completed runs. ${error.message}`;
    }
});

renderSettings();
