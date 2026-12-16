import {simulateFromPython} from '../web/api.js';

const strategies = {'Closest-first': 'nearest', 'Highest-need-first': 'priority'};
const conditions = {Normal: 'Open', Interrupted: 'Interrupted', 'Under Clearing': 'Under Clearing'};
export const VEHICLE_SPEED_KPH = {
    truck: 25, elf_van: 40, l300: 45, elf_dropside: 40, six_wheeler: 35,
    hilux: 50, innova: 50, vios: 50, car: 35, motorcycle: 30,
};
export const travelModelLabel = terrain => terrain ? "Terrain-aware speed and fuel" : "Flat baseline";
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
    const profile = window.ReliefSimSimulationState.getVehicleProfile(state);
    const customProfile = profile.custom ? {
        label: profile.label,
        payload_kg: profile.payloadKg,
        base_speed_kph: profile.speedKph,
        fuel_l_per_100km: profile.fuelLPer100Km,
        category: profile.category,
    } : null;
    return {
        scenario_id: 'gis-planning',
        graph_sha256: graphId,
        facility_source: 'synthetic',
        start, blocked: [...blocked].sort((a, b) => a - b),
        destinations: destinations.map((site, i) =>
            ({id: `synthetic-node-${site.node}`, node: site.node, demand: site.demand, name: receiverName(i, site)})),
        stock: state.availablePacks,
        pack_kg: state.packKg ?? 10,
        // Edited and user-added vehicles go to the planner as a custom profile of their category.
        vehicle: profile.custom ? `custom_${profile.category}` : state.vehicleType.toLowerCase(),
        ...(customProfile ? {vehicle_profile: customProfile} : {}),
        fleet: Math.min(state.vehicleCount, 10),
        strategy: strategies[state.strategy],
        include_playback: true,
        ...(state.terrainModel ? {terrain_model: true} : {}),
    };
}

function matchesRequest(result, request) {
    const profile = request.vehicle_profile;
    const resultProfile = result?.vehicle_profiles?.[request.vehicle];
    const profileMatches = !profile || (
        resultProfile?.label === profile.label
        && resultProfile?.payload_kg === profile.payload_kg
        && resultProfile?.category === profile.category
        && resultProfile?.base_speed_kph === profile.base_speed_kph
        && resultProfile?.fuel_l_per_100km === profile.fuel_l_per_100km
    );
    return profileMatches && result?.graph_sha256 === request.graph_sha256 && result.start === request.start
        && result.stock === request.stock && result.vehicle === request.vehicle
        && (result.pack_kg ?? 10) === request.pack_kg
        && result.fleet === request.fleet && result.strategy === request.strategy
        && (result.travel?.model === 'terrain-v1') === (request.terrain_model === true)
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
            depotName: activeDepotName(selection),
            // Snapshot only explicit OSM choices. Later draft edits must not relocate a saved run.
            facilityWays: Object.fromEntries([...selection.depotCandidates, ...selection.destinations]
                .filter(site => site.wayId).map(site => [site.node, site.wayId]))},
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
