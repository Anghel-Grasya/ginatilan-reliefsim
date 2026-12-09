import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';

export async function reviewGIS({call, evaluate, waitFor, pause, baseUrl, out, referenceOnly = false}) {
  const setup = '/Frontend/simulationSetup/simulation.html';
  const gis = '/Frontend/GIS/gis.html';
  const live = '/Frontend/Live%20Simulation/live-simulation.html';
  const go = path => call('Page.navigate', {url: new URL(path, baseUrl).href});
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const read = id => evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`);
  const stored = () => evaluate('window.ReliefSimSimulationState.getState().gisSelection');
  const pathFor = node => evaluate(`window.ReliefSimGISIntegration.routePaths()['synthetic-node-${node}']`);
  const post = (path, data) => fetch(new URL(path, baseUrl), {
    method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(data),
  });
  async function shot(filename) {
    const {data} = await call('Page.captureScreenshot', {format: 'png'});
    writeFileSync(new URL(filename, out), Buffer.from(data, 'base64'));
  }
  if (referenceOnly) {
    await go(gis);
    await waitFor("!document.getElementById('loadReferenceSites')?.disabled");
    await evaluate("document.querySelector('.reference-sites').open = true");
    await click('#loadReferenceSites');
    await waitFor("document.querySelectorAll('#referenceList li').length === 4");
    assert.match(await read('referenceStatus'), /2022 inventory: 21 records, 20 with coordinates/);
    assert.equal(await evaluate("document.querySelectorAll('#sceneLabels button.facility-label').length"), 4);
    await click("#sceneLabels button.facility-label:not([hidden])");
    assert.match(await evaluate('document.activeElement.id'), /^reference-/);
    assert.deepEqual((await stored()).destinations, []);
    return {reference: 'Synthetic fixture', coordinateRecords: 20, selectableReferenceMarkers: 4, sandboxReceivers: 0};
  }

  const world = await (await fetch(new URL('/api/world', baseUrl))).json();
  const {start, end} = world.demo;
  const {route: open} = await (await post('/api/route', {start, end, blocked: []})).json();
  const second = open.nodes[Math.floor(open.nodes.length / 2)];
  const adjacent = Array.from({length: world.nodes.length}, () => []);
  world.edges.forEach(([a, b]) => { adjacent[a].push(b); adjacent[b].push(a); });
  const connected = new Set([start]);
  for (const node of connected) {
    for (const next of adjacent[node]) connected.add(next);
  }
  const disconnected = world.nodes.findIndex((_, node) => !connected.has(node));
  assert.ok(disconnected >= 0);
  const bad = await post('/api/route', {start, end: -1, blocked: []});
  assert.equal(bad.status, 400);

  await go(setup);
  await waitFor("document.readyState === 'complete' && document.getElementById('mapLegend')?.hidden === false");
  await evaluate(`(() => {
    for (const [id, value] of [['scenarioName', 'Multi-receiver Chrome check'], ['availablePacks', '300']]) {
      const field = document.getElementById(id);
      field.value = value;
      field.dispatchEvent(new Event('input', {bubbles:true}));
    }
    document.querySelector('[name="roadCondition"][value="Under Clearing"]').click();
  })()`);
  await click('[data-step="3"]');
  await waitFor("!document.getElementById('reviewSetup').hidden");
  await click('.actions a');
  await waitFor("location.pathname.endsWith('/GIS/gis.html') && !document.getElementById('gisFit')?.disabled");
  assert.match(await read('scenarioSummary'), /Multi-receiver Chrome check.*300 in stock/);
  assert.equal(await read('gisRoadCount'), '161');
  assert.equal(await read('gisComponentCount'), '6');
  assert.equal(await read('gisClosureCount'), '0');

  async function mouse(type, [x, y], button, more = {}) {
    await call('Input.dispatchMouseEvent', {type, x, y, button, ...more});
  }
  async function tap(position) {
    await mouse('mousePressed', position, 'left', {clickCount: 1});
    await mouse('mouseReleased', position, 'left', {clickCount: 1});
  }
  const point = node => evaluate(`window.ReliefSimGISIntegration.roadNodeScreen(${node})`);
  const midpoint = async (a, b) => {
    const [first, last] = await Promise.all([point(a), point(b)]);
    return first.map((value, i) => (value + last[i]) / 2);
  };
  const center = () => evaluate(`(() => {
    const r = document.querySelector('#map canvas').getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  })()`);
  async function focus(a, b = a) {
    await click('#gisFit');
    await pause(120);
    const [x, y] = await center();
    const [roadX, roadY] = await midpoint(a, b);
    await mouse('mousePressed', [x, y], 'right', {clickCount: 1});
    await mouse('mouseMoved', [2 * x - roadX, 2 * y - roadY], 'none', {buttons: 2});
    await mouse('mouseReleased', [2 * x - roadX, 2 * y - roadY], 'right', {clickCount: 1});
    await pause(650);
    await evaluate("for (let i=0;i<8;i++) document.getElementById('gisZoomIn').click()");
    await pause(140);
  }

  const control = id => evaluate(`(() => {
    const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  })()`);
  const span = async () => {
    const [[x, y], [u, v]] = await Promise.all([point(start), point(end)]);
    return Math.hypot(x - u, y - v);
  };
  const before = await span();
  const fittedStart = await point(start);
  const fittedEnd = await point(end);
  await tap(await control('gisZoomIn'));
  await pause(160);
  const plus = await span();
  assert.ok(Math.abs(plus / before - 1.35) < .01, JSON.stringify({before, plus}));
  await tap(await control('gisZoomOut'));
  await pause(160);
  const minus = await span();
  assert.ok(Math.abs(minus - before) < .8, JSON.stringify({before, minus}));

  const at = await center();
  const scrollBefore = await evaluate('scrollY');
  await mouse('mouseWheel', at, 'none', {deltaX: 0, deltaY: -220});
  await pause(240);
  const wheelIn = await span();
  assert.ok(wheelIn > before * 1.04, JSON.stringify({before, wheelIn}));
  await mouse('mouseWheel', at, 'none', {deltaX: 0, deltaY: 220});
  await pause(240);
  const wheelOut = await span();
  assert.ok(wheelOut < wheelIn * .96, JSON.stringify({wheelIn, wheelOut}));
  assert.equal(await evaluate('scrollY'), scrollBefore);

  const priorPan = await point(start);
  const target = [at[0] + 46, at[1] + 28];
  await mouse('mousePressed', at, 'left', {clickCount: 1});
  await mouse('mouseMoved', target, 'none', {buttons: 1});
  await mouse('mouseReleased', target, 'left', {clickCount: 1});
  await pause(650);
  const panned = await point(start);
  const panPixels = Math.hypot(panned[0] - priorPan[0], panned[1] - priorPan[1]);
  assert.ok(panPixels > 30, JSON.stringify({panPixels}));
  assert.ok(Math.abs(await span() - wheelOut) < .8);
  assert.equal((await stored()).start, null);
  await tap(await control('gisFit'));
  await pause(160);
  const reset = await span();
  assert.ok(Math.abs(reset - before) < .8);
  for (const [node, fitted] of [[start, fittedStart], [end, fittedEnd]]) {
    const position = await point(node);
    assert.ok(Math.hypot(position[0] - fitted[0], position[1] - fitted[1]) < .8);
  }

  const blank = await evaluate(`(() => {
    const r = document.querySelector('#map canvas').getBoundingClientRect();
    return [r.left + 5, r.top + 5];
  })()`);
  await tap(blank);
  assert.match(await read('mapStatus'), /No mapped road/);
  assert.equal((await stored()).start, null);
  await focus(start);
  await tap(await point(start));
  assert.equal((await stored()).start, start);
  await click("[data-map-mode='end']");
  for (const node of [end, second, disconnected]) {
    await focus(node);
    await tap(await point(node));
    const draft = await stored();
    assert.ok(draft.destinations.some(site => site.node === node), JSON.stringify({node, draft}));
  }
  await waitFor("document.getElementById('selectedRoute').textContent.includes('2 reachable · 1 unreachable')");
  assert.equal((await pathFor(end)).distance_m, open.distance_m);
  assert.equal(await pathFor(disconnected), undefined);
  await focus(end);
  const receiver = "[id='sceneLabels'] button.facility-label";
  await click(receiver + ":not([hidden])");
  assert.equal(await evaluate("document.activeElement.id"), `receiver-${end}`);

  const edge = 4654;
  const [a, b] = world.edges[edge];
  await focus(a, b);
  await click("[data-map-mode='block']");
  await tap(await midpoint(a, b));
  await waitFor(`window.ReliefSimSimulationState.getState().gisSelection.blocked.includes(${edge})`);
  await waitFor("!document.getElementById('runGISPlan').disabled");
  const detour = await pathFor(end);
  assert.ok(detour.distance_m > open.distance_m);
  const expectedDetour = await (await post('/api/route', {start, end, blocked: [edge]})).json();
  assert.deepEqual(detour.nodes, expectedDetour.route.nodes);
  await click('#gisFit');
  await pause(200);
  await shot('gis-multi-receiver.png');

  await click("a[href='../simulationSetup/simulation.html']:not(.sidebar a)");
  await waitFor("document.getElementById('mapStatus')?.textContent.includes('2 selected routes available')");
  await click('[data-step="3"]');
  await waitFor("!document.getElementById('reviewSetup').hidden");
  assert.equal(await read('summaryReceiver'), '3 selected in GIS');
  assert.equal(await read('previewDemand'), '300 packs');
  assert.equal(await read('summaryClosures'), '1');
  await shot('wizard-review-three-receivers.png');
  await click('#runSimulation');
  await waitFor(`location.pathname === '${live}' && document.getElementById('playbackStatus')?.dataset.mode === 'ready'`);
  const result = await evaluate('window.ReliefSimSimulationState.getPreviewRun().result');
  assert.deepEqual(result.destinations.map(({node}) => node), [end, second, disconnected]);
  assert.deepEqual(result.blocked, [edge]);
  assert.deepEqual(result.playback.routes[`synthetic-node-${end}`].nodes, detour.nodes);
  assert.equal(result.delivered, 200);
  assert.equal(result.unmet, 100);
  assert.equal(result.destinations[2].reachable, false);
  await click('#playStart');
  await waitFor("document.getElementById('playbackEvents').textContent.includes('Loading started')");
  await waitFor("document.getElementById('vehicleRows').textContent.includes('Outbound')");
  await shot('gis-live-dispatch.png');
  await click('.sidebar a[href="../results.html"]');
  await waitFor("location.pathname.endsWith('/results.html') && !document.getElementById('resultContent')?.hidden");
  const results = await read('centerTable');
  assert.match(results, /Planning receiver 3/);
  assert.match(results, /Unreachable/i);
  await shot('gis-python-results.png');

  await go(gis);
  await waitFor("!document.getElementById('runGISPlan')?.disabled");
  assert.match(await read('receiverList'), /200|100 delivered/);
  const closures = world.edges.flatMap(([u, v], index) => u === start || v === start ? [index] : []);
  await evaluate(`window.ReliefSimSimulationState.updateScenario({gisSelection: {
    ...window.ReliefSimSimulationState.getState().gisSelection, blocked: ${JSON.stringify(closures)}
  }})`);
  await call('Page.reload', {ignoreCache: true});
  await waitFor("document.getElementById('selectedRoute')?.textContent.includes('0 reachable · 3 unreachable')");
  await click('#runGISPlan');
  await waitFor(`location.pathname === '${live}' && document.getElementById('playbackStatus')?.dataset.mode === 'ready'`);
  const isolated = await evaluate('window.ReliefSimSimulationState.getPreviewRun().result');
  assert.deepEqual([isolated.delivered, isolated.unmet, isolated.unreachable_demand, isolated.trips], [0, 300, 300, 0]);
  await go(gis);
  await waitFor("!document.getElementById('gisFit')?.disabled");
  await click('#clearClosures');
  await waitFor("document.getElementById('selectedRoute').textContent.includes('2 reachable · 1 unreachable')");
  await call('Emulation.setDeviceMetricsOverride', {width: 390, height: 844, deviceScaleFactor: 1, mobile: true});
  await waitFor("innerWidth === 390 && document.getElementById('sidebar').getBoundingClientRect().right <= 1");
  assert.equal(await evaluate('document.documentElement.scrollWidth'), 390);
  await click('.menu-toggle');
  await waitFor("document.body.classList.contains('nav-open')");
  await click('.nav-backdrop');
  await waitFor("document.getElementById('sidebar').getBoundingClientRect().right <= 1");
  await evaluate('window.scrollTo(0, 0)');
  await shot('gis-mobile.png');

  return {camera: {fitPixels: before, zoomInPixels: plus, zoomOutPixels: minus, wheelInPixels: wheelIn,
    wheelOutPixels: wheelOut, panPixels, resetPixels: reset},
    openKm: open.distance_m / 1000, detourKm: detour.distance_m / 1000,
    deliveries: result.destinations.map(({node, delivered, unmet, reachable}) => ({node, delivered, unmet, reachable})),
    isolated: {trips: isolated.trips, unmet: isolated.unmet}, invalidCoordinate: 'Rejected', mobileWidth: 390};
}
