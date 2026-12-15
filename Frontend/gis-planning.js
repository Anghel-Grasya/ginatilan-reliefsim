import {simulateFromPython} from '../web/api.js';

const strategies = {'Closest-first': 'nearest', 'Highest-need-first': 'priority'};
const conditions = {Normal: 'Open', Interrupted: 'Interrupted', 'Under Clearing': 'Under Clearing'};
export const VEHICLE_SPEED_KPH = {
    truck: 25, elf_van: 40, l300: 45, elf_dropside: 40, six_wheeler: 35,
    hilux: 50, innova: 50, vios: 50, car: 35, motorcycle: 30,
};
export const VEHICLE_LABELS = {
    truck: "Legacy generic truck", elf_van: "Isuzu Elf Closed Van", l300: "Mitsubishi L300 FB",
    elf_dropside: "Isuzu Elf Dropside", six_wheeler: "Isuzu 6-Wheeler Cargo Truck",
    hilux: "Toyota Hilux Pickup", innova: "Toyota Innova", vios: "Toyota Vios",
};
export const VEHICLE_KEYS = {
    "Isuzu Elf Closed Van": "elf_van", "Mitsubishi L300 FB": "l300",
    "Isuzu Elf Dropside": "elf_dropside", "Isuzu 6-Wheeler Cargo Truck": "six_wheeler",
    "Toyota Hilux Pickup": "hilux", "Toyota Innova": "innova", "Toyota Vios": "vios",
};
export const receiverName = (index, site) => site?.name || `Planning receiver ${index + 1}`;
export const candidateName = (index, site) => site?.name || `Planning depot ${index + 1}`;

export function activeDepotName(selection) {
    const candidates = selection.depotCandidates ?? [];
    const index = candidates.findIndex(site => site.node === selection.start);
    return index < 0 ? "Illustrative warehouse" : candidateName(index, candidates[index]);
}

function requestFor(selection, state) {
    const {graphId, start, destinations, blocked} = selection;
    if (start === null || destinations.length === 0 || destinations.some(site => site.node === start)) {
        throw new Error('Choose distinct warehouse and receiving points in GIS Road Network.');
    }
    if (destinations.reduce((total, site) => total + site.demand, 0) > 100000) {
        throw new Error('Total assumed demand must be 100,000 packs or less.');
    }
    return {
        scenario_id: 'gis-planning',
        graph_sha256: graphId,
        facility_source: 'synthetic',
        start, blocked: [...blocked].sort((a, b) => a - b),
        destinations: destinations.map((site, i) =>
            ({id: `synthetic-node-${site.node}`, node: site.node, demand: site.demand, name: receiverName(i, site)})),
        stock: state.availablePacks,
        pack_weight_kg: state.packWeightKg,
        vehicle: VEHICLE_KEYS[state.vehicleType] || state.vehicleType.toLowerCase(),
        fleet: Math.min(state.vehicleCount, 10),
        strategy: strategies[state.strategy],
        include_playback: true,
    };
}

function matchesRequest(result, request) {
    return result?.graph_sha256 === request.graph_sha256 && result.start === request.start
        && result.stock === request.stock && result.pack_weight_kg === request.pack_weight_kg
        && result.vehicle === request.vehicle
        && result.fleet === request.fleet && result.strategy === request.strategy
        && Array.isArray(result.blocked) && result.blocked.length === request.blocked.length
        && request.blocked.every((edge, i) => result.blocked[i] === edge)
        && Array.isArray(result.destinations) && result.destinations.length === request.destinations.length
        && request.destinations.every(({id, node, demand, name}, i) => {
            const site = result.destinations[i];
            return site.id === id && site.node === node && site.demand === demand && site.name === name;
        });
}

async function submit(request) {
    const result = await simulateFromPython(request);
    const timeline = result.playback;
    if (!matchesRequest(result, request) || timeline?.version !== 1
        || !Number.isFinite(timeline.duration_min) || timeline.duration_min < 0
        || !Array.isArray(timeline.events) || !timeline.routes
        || !Array.isArray(timeline.vehicles) || timeline.vehicles.length !== request.fleet) {
        throw new Error('Python returned an incomplete timeline or a different GIS plan.');
    }
    return result;
}

// Python computes shortest paths for each selected node before dispatch begins.
export function previewRoutes(selection, state) {
    const destinations = selection.destinations.map(site => ({...site, demand: 0}));
    return submit({...requestFor({...selection, destinations}, state), stock: 0});
}

export async function runGISPlan(selection, state) {
    return {
        scenario: {name: state.scenarioName.trim() || 'GIS planning scenario',
            description: state.scenarioDescription, condition: conditions[state.roadCondition],
            depotName: activeDepotName(selection)},
        result: await submit(requestFor(selection, state)),
    };
}

export function matchesPlan(run, selection, state) {
    if (!run) return false;
    try {
        return matchesRequest(run.result, requestFor(selection, state))
            && (!run.scenario?.depotName || run.scenario.depotName === activeDepotName(selection));
    } catch {
        return false;
    }
}
