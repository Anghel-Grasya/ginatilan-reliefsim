import {loadWorld} from "../../web/api.js";
import {loadLandscape} from "../../web/landscape.js";
import {GISScene} from "../../web/scene.js";
import {setupPlayback} from "../../python-ui.js";

const byId = id => document.getElementById(id);
const status = byId("sceneStatus");
const liveRun = byId("liveRun");
const speeds = {truck: 25, car: 35, motorcycle: 30};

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
        const mapStyleButtons = [...document.querySelectorAll("[data-scene-map-mode]")];
        const liveMapLayers = {showRoads: true, showScenery: true, showVehicles: true};
        let mapMode = "streetmap";
        const setMapMode = mode => {
            scene.setMapMode(mode, liveMapLayers);
            if (scene.mapMode !== mode) return;
            mapMode = mode;
            mapStyleButtons.forEach(button => {
                button.setAttribute("aria-pressed", String(button.dataset.sceneMapMode === mode));
            });
        };
        const satelliteButton = mapStyleButtons.find(button => button.dataset.sceneMapMode === "satellite");
        if (satelliteButton && !terrain?.texture) {
            satelliteButton.disabled = true;
            satelliteButton.title = "Satellite imagery is unavailable.";
        }
        mapStyleButtons.forEach(button => {
            button.addEventListener("click", () => setMapMode(button.dataset.sceneMapMode));
        });
        setMapMode(mapMode);
        scene.showBlocks(result.blocked);
        scene.showSites([
            {node: result.start, name: "Warehouse · illustrative", color: "#8fbcff"},
            ...result.destinations.map(site => ({
                node: site.node,
                name: site.reachable ? site.name : `${site.name} · unreachable`,
                color: site.reachable ? "#ffd278" : "#ff7d92",
            })),
        ]);
        const playback = setupPlayback({scene, world, selectSimulationView: () => setMapMode(mapMode)});
        playback.showRun(result, speeds[result.vehicle]);
        const strategy = result.strategy === "nearest" ? "Closest-first" : "Highest-need-first";
        byId("runScenario").textContent = `${scenario.name} · ${scenario.condition} · ${strategy} · ${result.fleet} × ${result.vehicle}`;
        byId("runDescription").textContent = scenario.description;
        byId("runDescription").hidden = !scenario.description.trim();
        byId("closures").textContent = result.blocked.length.toLocaleString();
        status.textContent = result.trips
            ? "Python timeline ready. Start playback to replay this hypothetical run."
            : "Python timeline ready. No delivery trips were dispatched.";
    } catch (error) {
        liveRun.hidden = true;
        status.textContent = `Could not load the preview. ${error.message}`;
    }
}

initializePlayback();