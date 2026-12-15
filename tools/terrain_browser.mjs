import assert from 'node:assert/strict';

const setup = '/Frontend/simulationSetup/simulation.html';
const gis = '/Frontend/GIS/gis.html';
const live = '/Frontend/Live%20Simulation/live-simulation.html';

export async function reviewTerrainModel({call, evaluate, waitFor, baseUrl}) {
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const read = id => evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`);
  const state = () => evaluate('ReliefSimSimulationState.getState()');
  const ready = (path, condition) => waitFor(`location.pathname === ${JSON.stringify(path)}
    && document.readyState === 'complete' && (${condition})`, 60000);
  const openSetup = async () => {
    await call('Page.navigate', {url: new URL(setup, baseUrl).href});
    await ready(setup, "document.getElementById('mapLegend')?.hidden === false");
    await click('[data-step="2"]');
  };
  const openGIS = async () => {
    await click('[data-step="3"]');
    await click('.actions a');
    await ready(gis, "document.getElementById('gisFit')?.disabled === false");
  };
  const runGIS = async () => {
    await waitFor("document.getElementById('runGISPlan')?.disabled === false");
    await click('#runGISPlan');
    await ready(live, "document.getElementById('playbackStatus')?.dataset.mode === 'ready'");
    return evaluate('ReliefSimSimulationState.getPreviewRun().result');
  };

  await openSetup();
  assert.equal(await evaluate("document.getElementById('travelModel').value"), 'terrain');
  // Select the flat baseline explicitly now that Setup defaults to terrain.
  await evaluate(`(() => {
    const select = document.getElementById('travelModel');
    select.value = 'flat';
    select.dispatchEvent(new Event('input', {bubbles: true}));
  })()`);
  assert.equal((await state()).terrainModel, false);
  await openGIS();
  await waitFor("document.getElementById('loadGisExample')?.disabled === false");
  await click('#loadGisExample');
  await waitFor("document.getElementById('runGISPlan')?.disabled === false");

  // Seed a mapped node in a disconnected graph component into the browser draft.
  const disconnected = await evaluate(`(async () => {
    const world = await (await fetch('/api/world')).json();
    const {gisSelection} = ReliefSimSimulationState.getState();
    const adjacent = world.nodes.map(() => []);
    for (const [a, b] of world.edges) {
      adjacent[a].push(b);
      adjacent[b].push(a);
    }
    const connected = new Set([gisSelection.start]);
    for (const node of connected) for (const next of adjacent[node]) connected.add(next);
    const isolated = world.nodes.findIndex((_, node) => !connected.has(node));
    if (isolated < 0) throw new Error('Expected a disconnected node in the bundled road graph');
    ReliefSimSimulationState.updateScenario({gisSelection: {
      ...gisSelection, destinations: [...gisSelection.destinations,
        {node: isolated, name: 'Disconnected test receiver', demand: 45}],
    }});
    return isolated;
  })()`);
  await call('Page.reload');
  await ready(gis, `document.querySelector('#receiver-${disconnected} .unreachable-route')`);
  const draft = await state();
  const baseline = await runGIS();
  assert.equal(baseline.travel, undefined);
  assert.deepEqual([baseline.delivered, baseline.unmet], [100, 45]);
  assert.ok(await evaluate("document.getElementById('travelEstimate').hidden"));

  await openSetup();
  await evaluate(`(() => {
    const select = document.getElementById('travelModel');
    select.value = 'terrain';
    select.dispatchEvent(new Event('input', {bubbles: true}));
  })()`);
  assert.equal((await state()).terrainModel, true);
  await openGIS();
  assert.match(await read('gisTravelAssumption'), /Terrain-aware/);
  const terrain = await runGIS();

  const expected = await fetch(new URL('/api/simulate', baseUrl), {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({
      scenario_id: 'gis-planning', graph_sha256: draft.gisSelection.graphId, facility_source: 'synthetic',
      start: draft.gisSelection.start, blocked: draft.gisSelection.blocked,
      destinations: draft.gisSelection.destinations.map(site => ({...site, id: `synthetic-node-${site.node}`})),
      stock: draft.availablePacks, fleet: draft.vehicleCount, vehicle: 'truck', strategy: 'nearest',
      include_playback: true, terrain_model: true,
    }),
  });
  assert.equal(expected.status, 200);
  assert.deepEqual(terrain, await expected.json());
  assert.deepEqual([terrain.delivered, terrain.unmet, terrain.unreachable_demand], [100, 45, 45]);
  const routeKey = `synthetic-node-${draft.gisSelection.end}`;
  const route = terrain.playback.routes[routeKey];
  assert.deepEqual(route.nodes, baseline.playback.routes[routeKey].nodes);
  assert.ok(terrain.delivery_completed_min > baseline.delivery_completed_min);
  assert.equal(terrain.playback.routes[`synthetic-node-${disconnected}`], undefined);
  assert.equal(await read('eta'), `${route.outbound_cumulative_min.at(-1).toFixed(1)} min`);
  const scene = () => evaluate("ReliefSimLiveView()");
  await waitFor("window.ReliefSimLiveView?.().frames > 0");
  const initial = await scene();
  assert.equal(initial.view, 'overview');
  assert.ok(initial.terrain && initial.imagery);
  assert.equal(initial.vehicles[0].wheels, 4);
  for (const [button, view] of [['viewFollow', 'follow'], ['viewOrbit', 'vehicleOrbit'],
    ['viewTop', 'top'], ['resetCamera', 'overview']]) {
    await click('#' + button);
    await waitFor(`ReliefSimLiveView().view === '${view}' && !ReliefSimLiveView().moving`);
    assert.ok((await scene()).vehicles[0].screen.every(n => Math.abs(n) <= 1));
  }
  assert.ok((await scene()).camera.every((n, i) => Math.abs(n - initial.camera[i]) < 0.1));
  const litres = `${terrain.travel.fuel_l.toFixed(2)} L`;
  const speed = `${terrain.travel.average_speed_kph.toFixed(1)} km/h`;
  assert.equal(await read('travelEstimate'), `Terrain-aware estimate · ${speed} average · ${litres} for the full run`);
  assert.match(await read('unreachableDestinations'), /Disconnected test receiver · 45 packs unmet/);

  await evaluate(`(() => {
    const select = document.getElementById('playSpeed');
    select.value = '10';
    select.dispatchEvent(new Event('change'));
  })()`);
  await click('#playStart');
  await waitFor("document.getElementById('vehicleRows').textContent.includes('Outbound')");
  await waitFor("document.getElementById('playbackStatus')?.dataset.mode === 'finished'", 90000);
  assert.equal(await read('simClock'), `${terrain.playback.duration_min.toFixed(2)} min`);
  assert.equal(await read('liveDelivered'), '100');
  assert.equal(await read('liveDemand'), '45');
  assert.equal(await read('liveFuelUsed'), litres);
  await click('#playReset');
  assert.equal(await read('liveFuelUsed'), '0.00 L');
  assert.equal(await read('liveFuelRemaining'),
    terrain.vehicles.reduce((sum, vehicle) => sum + vehicle.tank_litres, 0).toFixed(2) + ' L');

  await click('.sidebar a[href="/Frontend/results.html"]');
  await ready('/Frontend/results.html', "document.getElementById('travelMetrics')?.hidden === false");
  const values = await evaluate("[...document.querySelectorAll('#travelStats .value')].map(node => node.textContent)");
  assert.deepEqual(values, [`${terrain.travel.distance_km.toFixed(2)} km`,
    `${terrain.travel.driving_min.toFixed(2)} min`, speed, litres]);
  assert.match(await read('centerTable'), /Disconnected test receiver \(unreachable\)/);
  await click('.actions a[href="comparison.html"]');
  await ready('/Frontend/comparison.html', "document.getElementById('comparisonContent')?.hidden === false");
  const comparison = await read('perf');
  assert.ok(comparison.includes('Flat baseline') && comparison.includes('Terrain-aware') && comparison.includes(litres));
  return {
    flatDeliveryMin: baseline.delivery_completed_min, terrainDeliveryMin: terrain.delivery_completed_min,
    packsDelivered: terrain.delivered, packsUnreachable: terrain.unreachable_demand,
    outboundFuelL: terrain.travel.outbound_fuel_l, emptyReturnFuelL: terrain.travel.return_fuel_l,
    averageSpeedKph: terrain.travel.average_speed_kph, playbackCompleteMin: terrain.playback.duration_min,
  };
}
