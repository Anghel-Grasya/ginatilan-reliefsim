import {loadWorld} from "../../web/api.js";
import {loadLandscape} from "../../web/landscape.js";
import {GISScene} from "../../web/scene.js";
import {setupPlayback} from "../../python-ui.js";
import {VEHICLE_SPEED_KPH} from "../gis-planning.js";

const byId = id => document.getElementById(id);
const status = byId("sceneStatus");
const liveRun = byId("liveRun");

async function initializePlayback() {
    try {
        const run = window.ReliefSimSimulationState.getPreviewRun();
        if (!run) {
            status.textContent = "Run a preview from Simulation Setup to load a Python timeline in this tab.";
            return;
        }
        const {scenario, result} = run;
        status.textContent = "Loading the map and Python timeline…";
        const world = await loadWorld();
        if (result.graph_sha256 !== world.metadata.sha256["ginatilan_roads_clipped.geojson"]) {
            throw new Error("The road graph changed. Run the preview again from Simulation Setup.");
        }
        const terrain = await loadLandscape(world, message => { status.textContent = message; });
        liveRun.hidden = false;
        const scene = new GISScene(byId("map"), byId("sceneLabels"), world, () => {}, terrain);
        scene.showBlocks(result.blocked);
        const depot = scenario.depotName || "Warehouse";
        scene.showSites([
            {node: result.start, name: `${depot} · active · illustrative`, shortName: "W", color: "#8fbcff"},
            ...result.destinations.map(site => ({
                node: site.node,
                name: site.reachable ? site.name : `${site.name} · unreachable`,
                color: site.reachable ? "#ffd278" : "#ff7d92",
            })),
        ]);
        const playback = setupPlayback({scene, world, selectSimulationView: () => scene.setMapMode("simulation")});
        const vehicleProfile = result.vehicle_profiles?.[result.vehicle];
        playback.showRun(result, vehicleProfile?.base_speed_kph ?? VEHICLE_SPEED_KPH[result.vehicle]);
        const strategy = result.strategy === "nearest" ? "Closest-first" : "Highest-need-first";
        byId("runVehicleName").textContent = `${scenario.name} · ${scenario.condition} · ${strategy} · ` +
            `${result.fleet} × ${vehicleProfile?.label ?? result.vehicle} · Active depot: ${depot}`;
        const icon = byId("runVehicleIcon");
        icon.setAttribute("data-lucide", {
            truck: "truck", elf_van: "truck", elf_dropside: "truck", l300: "truck",
            six_wheeler: "truck", hilux: "car", innova: "car", vios: "car", car: "car",
            motorcycle: "bike", custom_truck: "truck", custom_car: "car",
            custom_motorcycle: "bike",
        }[result.vehicle] ?? "truck");
        window.lucide?.createIcons?.();
        byId("runDescription").textContent = scenario.description;
        byId("runDescription").hidden = !scenario.description.trim();
        byId("closures").textContent = result.blocked.length.toLocaleString();
        const fuelWarning = byId("fuelFeasibilityWarning");
        if (result.travel?.fuel_feasible === false) {
            fuelWarning.textContent = "NOT FUEL-FEASIBLE — this model run exceeds vehicle tank capacity. " +
                "Its delivery totals are not a valid completed real-world delivery.";
            fuelWarning.hidden = false;
        }
        if (result.travel) {
            const {average_speed_kph, fuel_l} = result.travel;
            const speed = average_speed_kph === null ? "no driving" : `${average_speed_kph.toFixed(1)} km/h average`;
            const estimate = byId("travelEstimate");
            estimate.textContent = `Terrain-aware estimate · ${speed} · ${fuel_l.toFixed(2)} L for the full run`;
            estimate.hidden = false;
        }
        status.textContent = result.trips
            ? "Python timeline ready. Start playback to replay this hypothetical run."
            : "Python timeline ready. No delivery trips were dispatched.";
    } catch (error) {
        liveRun.hidden = true;
        status.textContent = `Could not load the preview. ${error.message}`;
    }
}

const expand = byId("expandPlayback");
const expanded = byId("expandedPlayback");
const replay = expand.closest(".replay");
const nextPanel = replay.nextElementSibling;
if (typeof expanded.showModal === "function") {
    expand.hidden = false;
    expand.onclick = () => {
        if (expanded.open) {
            expanded.close();
            return;
        }
        expanded.append(replay);
        expanded.showModal();
        expand.textContent = "Close expanded view";
        expand.focus();
    };
    expanded.addEventListener("close", () => {
        liveRun.insertBefore(replay, nextPanel);
        expand.textContent = "Expand playback";
        expand.focus();
    });
}

initializePlayback();
