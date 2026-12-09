import {simulateFromPython} from '../web/api.js';

const strategies = {'Closest-first': 'nearest', 'Highest-need-first': 'priority'};
const conditions = {Normal: 'Open', Interrupted: 'Interrupted', 'Under Clearing': 'Under Clearing'};
export const receiverName = index => `Planning receiver ${index + 1}`;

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
        destinations: destinations.map(({node, demand}, i) =>
            ({id: `synthetic-node-${node}`, node, demand, name: receiverName(i)})),
        stock: state.availablePacks,
        vehicle: state.vehicleType.toLowerCase(),
        fleet: Math.min(state.vehicleCount, 10),
        strategy: strategies[state.strategy],
        include_playback: true,
    };
}

function matchesRequest(result, request) {
    return result?.graph_sha256 === request.graph_sha256 && result.start === request.start
        && result.stock === request.stock && result.vehicle === request.vehicle
        && result.fleet === request.fleet && result.strategy === request.strategy
        && Array.isArray(result.blocked) && result.blocked.length === request.blocked.length
        && request.blocked.every((edge, i) => result.blocked[i] === edge)
        && Array.isArray(result.destinations) && result.destinations.length === request.destinations.length
        && request.destinations.every(({id, node, demand}, i) => {
            const site = result.destinations[i];
            return site.id === id && site.node === node && site.demand === demand;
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

// A zero-stock Python run produces shortest paths and reachability without dispatching a vehicle.
export function previewRoutes(selection, state) {
    return submit({...requestFor(selection, state), stock: 0});
}

export async function runGISPlan(selection, state) {
    return {
        scenario: {name: state.scenarioName.trim() || 'GIS planning scenario',
            description: state.scenarioDescription, condition: conditions[state.roadCondition]},
        result: await submit(requestFor(selection, state)),
    };
}

export function matchesPlan(run, selection, state) {
    if (!run) return false;
    try {
        return matchesRequest(run.result, requestFor(selection, state));
    } catch {
        return false;
    }
}
