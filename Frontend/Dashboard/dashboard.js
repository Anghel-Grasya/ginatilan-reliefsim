import {loadWorld} from "../../web/api.js";
import {createRoutePreview} from "../simulationSetup/route-preview.js";

const stateStore = window.ReliefSimSimulationState;
const number = value => Number(value || 0).toLocaleString();
const cells = row => row.map(value => {
    const cell = document.createElement("td");
    cell.textContent = value;
    return cell;
});

document.querySelector(".new-simulation").addEventListener("click", () => {
    window.location.href = "../simulationSetup/simulation.html";
});
document.querySelector(".continue-setup").addEventListener("click", () => {
    window.location.href = "../simulationSetup/simulation.html";
});

function renderRuns() {
    const runs = stateStore.getPreviewRuns();
    const latest = runs[0];
    document.querySelector('[data-dashboard-field="runCount"]').textContent = number(runs.length);
    document.querySelector('[data-dashboard-field="runSummary"]').textContent =
        runs.length ? `${number(runs.length)} completed in this tab` : "No completed runs in this tab";
    document.querySelector('[data-dashboard-field="receivingCount"]').textContent =
        latest?.result?.destinations ? number(latest.result.destinations.length) : "—";
    document.querySelector('[data-dashboard-field="receivingSummary"]').textContent =
        latest?.result?.destinations ? "From latest completed run" : "Complete a run to see results";

    const body = document.getElementById("recentSimulations");
    body.replaceChildren();
    if (!runs.length) {
        const row = document.createElement("tr");
        const message = document.createElement("td");
        message.colSpan = 3;
        message.textContent = "No completed simulations yet. Run a preview to see actual results here.";
        row.append(message);
        body.append(row);
        return;
    }

    runs.slice(0, 4).forEach(run => {
        const row = document.createElement("tr");
        const result = run.result || {};
        const strategy = result.strategy === "nearest" ? "Closest-first"
            : result.strategy === "priority" ? "Highest-need-first" : result.strategy || "—";
        row.append(...cells([run.scenario?.name || "Untitled scenario", strategy, "Completed"]));
        body.append(row);
    });
}

async function renderMap() {
    const status = document.getElementById("dashboardMapStatus");
    try {
        const world = await loadWorld();
        const {start, end, blocked} = stateStore.getGISSelection(world);
        createRoutePreview(world, {start, end, blocked});
        status.textContent = `${number(world.metadata.road_features)} GIS road features · illustrative map preview`;
    } catch (error) {
        status.textContent = `The map preview could not be loaded. ${error.message}`;
    }
}

renderRuns();
renderMap();
stateStore.subscribe(() => renderRuns());