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
    await waitFor("document.getElementById('loadReferenceSites')?.disabled === false");
    await evaluate("document.querySelector('.reference-sites').open = true");
    await click('#loadReferenceSites');
    await waitFor("document.querySelectorAll('#referenceList li').length === 4");
    assert.match(await read('referenceStatus'), /2022 inventory: 21 records, 20 with coordinates/);
    assert.equal(await evaluate("document.querySelectorAll('#sceneLabels button.facility-label').length"), 4);
    await click("#sceneLabels button.facility-label:not([hidden])");
    assert.equal(await evaluate('document.activeElement.id'), 'reference-0');
    assert.match(await read('gisItemDetails'), /2022 LGU reference/);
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

  await go('/');
  await waitFor("document.querySelector('.sidebar a[href*=\"simulationSetup\"]')");
  const systemLinks = await evaluate(`[...document.querySelectorAll('.sidebar a')]
    .filter(link => /About the Project|Settings/.test(link.textContent))
    .map(link => ({label: link.textContent.trim(), href: link.getAttribute('href')}))`);
  assert.deepEqual(systemLinks.map(({label}) => label), ['About the Project', 'Settings']);
  assert.equal(systemLinks[0].href, '/Frontend/about.html');
  await go(systemLinks[0].href);
  await waitFor("document.querySelector('h1')?.textContent.includes('About')");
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
  await waitFor("location.pathname.endsWith('/GIS/gis.html') && document.getElementById('gisFit')?.disabled === false");
  assert.equal(await read('gisScenarioName'), 'Multi-receiver Chrome check');
  assert.equal(await read('gisScenarioCondition'), 'Under Clearing');
  assert.equal(await read('gisScenarioSupply'), '300 packs in stock');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('[data-gis-view]')].map(button => button.textContent)"),
    ['2D Road Map', '2D Satellite']);
  assert.equal(await evaluate("Boolean(document.querySelector('#gisTerrainView, #gisTerrainCamera, #gisIso, #gisTop, #gisSide, iframe, #playStart, #playbackEvents'))"), false);
  assert.equal(await evaluate("document.getElementById('gisPlanningActions').hidden"), false);
  assert.equal(await read('gisRoadCount'), '161');
  assert.equal(await read('gisComponentCount'), '6');
  assert.equal(await read('gisClosureCount'), '0');

  async function mouse(type, [x, y], button, more = {}) {
    await call('Input.dispatchMouseEvent', {type, x, y, button, ...more});
  }
  async function tap(position, button = 'left') {
    await mouse('mousePressed', position, button, {clickCount: 1});
    await mouse('mouseReleased', position, button, {clickCount: 1});
  }
  async function markerPoint(selector) {
    return evaluate(`(() => {
      const marker = document.querySelector(${JSON.stringify(selector)});
      const box = marker.getBoundingClientRect();
      const point = [box.x + box.width / 2, box.y + box.height / 2];
      if (!marker.contains(document.elementFromPoint(...point))) throw new Error('Marker is covered: ' + marker.textContent);
      return point;
    })()`);
  }
  const point = node => evaluate(`window.ReliefSimGISIntegration.roadNodeScreen(${node})`);
  const midpoint = async (a, b) => {
    const [first, last] = await Promise.all([point(a), point(b)]);
    return first.map((value, i) => (value + last[i]) / 2);
  };
  const center = () => evaluate(`(() => {
    const r = document.querySelector('#map .gis-view:not([hidden]) canvas').getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  })()`);
  const settleRoad = (a, b) => waitFor(`new Promise(resolve => {
    const screen = node => window.ReliefSimGISIntegration.roadNodeScreen(node);
    const before = [...screen(${a}), ...screen(${b})];
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => {
      const after = [...screen(${a}), ...screen(${b})];
      resolve(after.every((value, index) => Math.abs(value - before[index]) < 0.05));
    })));
  })`);
  async function focus(a, b = a) {
    await click('#gisFit');
    await settleRoad(a, b);
    const [x, y] = await center();
    const [roadX, roadY] = await midpoint(a, b);
    const [dragStart, dragEnd] = await evaluate(`(() => {
      const canvas = document.querySelector('#map canvas');
      const r = canvas.getBoundingClientRect();
      const dx = ${x} - ${roadX}, dy = ${y} - ${roadY};
      for (const fx of [.15, .3, .45, .6, .75, .9]) for (const fy of [.15, .35, .55, .75, .9]) {
        const start = [r.left + r.width * fx, r.top + r.height * fy];
        const end = [start[0] + dx, start[1] + dy];
        if (end[0] <= r.left || end[0] >= r.right || end[1] <= r.top || end[1] >= r.bottom) continue;
        if (document.elementFromPoint(...start) === canvas && document.elementFromPoint(...end) === canvas) {
          return [start, end];
        }
      }
      throw new Error('No unobstructed map pan path');
    })()`);
    await mouse('mousePressed', dragStart, 'right', {clickCount: 1});
    await mouse('mouseMoved', dragEnd, 'none', {buttons: 2});
    await mouse('mouseReleased', dragEnd, 'right', {clickCount: 1});
    await settleRoad(a, b);
    await evaluate("for (let i=0;i<8;i++) document.getElementById('gisZoomIn').click()");
    await settleRoad(a, b);
  }

  const control = id => evaluate(`(() => {
    const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  })()`);
  const span = async () => {
    const [[x, y], [u, v]] = await Promise.all([point(start), point(end)]);
    return Math.hypot(x - u, y - v);
  };
  await click('#gisFit');
  await settleRoad(start, end);
  const before = await span();
  const fittedStart = await point(start);
  const fittedEnd = await point(end);
  await tap(await control('gisZoomIn'));
  await settleRoad(start, end);
  const plus = await span();
  assert.ok(Math.abs(plus / before - 1.35) < .01, JSON.stringify({before, plus}));
  await tap(await control('gisZoomOut'));
  await settleRoad(start, end);
  const minus = await span();
  assert.ok(Math.abs(minus - before) < .8, JSON.stringify({before, minus}));

  const at = await center();
  const scrollBefore = await evaluate('scrollY');
  await mouse('mouseWheel', at, 'none', {deltaX: 0, deltaY: -220});
  await settleRoad(start, end);
  const wheelIn = await span();
  assert.ok(wheelIn > before * 1.04, JSON.stringify({before, wheelIn}));
  await mouse('mouseWheel', at, 'none', {deltaX: 0, deltaY: 220});
  await settleRoad(start, end);
  const wheelOut = await span();
  assert.ok(wheelOut < wheelIn * .96, JSON.stringify({wheelIn, wheelOut}));
  assert.equal(await evaluate('scrollY'), scrollBefore);

  const priorPan = await point(start);
  const target = [at[0] + 46, at[1] + 28];
  await mouse('mousePressed', at, 'left', {clickCount: 1});
  await mouse('mouseMoved', target, 'none', {buttons: 1});
  await mouse('mouseReleased', target, 'left', {clickCount: 1});
  await settleRoad(start, end);
  const panned = await point(start);
  const panPixels = Math.hypot(panned[0] - priorPan[0], panned[1] - priorPan[1]);
  assert.ok(panPixels > 30, JSON.stringify({panPixels}));
  assert.ok(Math.abs(await span() - wheelOut) < .8);
  assert.equal((await stored()).start, null);
  await tap(await control('gisFit'));
  await settleRoad(start, end);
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
  await click("[data-map-mode='start']");
  await focus(start);
  const depotPoint = await point(start);
  await mouse('mousePressed', depotPoint, 'left', {clickCount: 1});
  await mouse('mouseMoved', [depotPoint[0] + 40, depotPoint[1]], 'none', {buttons: 1});
  await mouse('mouseMoved', depotPoint, 'none', {buttons: 1});
  await mouse('mouseReleased', depotPoint, 'left', {clickCount: 1});
  assert.equal((await stored()).start, null, 'A drag that returns to its starting point is still a camera gesture');
  await focus(start);
  await tap(await point(start));
  assert.equal((await stored()).start, start, JSON.stringify({
    selection: await stored(), point: await point(start), status: await read('mapStatus'),
  }));
  assert.equal(await evaluate(`document.querySelector('#depot-${start} button')`), null);
  assert.deepEqual((await stored()).depotCandidates.map(({node}) => node), [start]);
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
  assert.doesNotMatch(await read('receiverList'), /delivered|remaining/);
  await focus(end);
  const receiver = "#sceneLabels button[aria-label='Planning receiver 1']";
  await tap(await markerPoint(receiver));
  assert.equal(await evaluate("document.activeElement.id"), `receiver-${end}`);
  assert.equal(await read('gisItemHeading'), 'Planning receiver 1');
  assert.match(await read('gisItemDetails'), /Assumed packs100/);
  assert.match(await read('gisItemDetails'), /14\.28 km/);
  assert.ok(await evaluate(`(() => {
    const panel = document.getElementById('gisItemPanel').getBoundingClientRect();
    const map = document.getElementById('map').getBoundingClientRect();
    return panel.left >= map.left && panel.right <= map.right && panel.top >= map.top && panel.bottom <= map.bottom;
  })()`));
  await click('#gisItemAction');
  assert.equal(await evaluate("document.activeElement.id"), `receiver-${end}`);
  await focus(start);
  await tap(await markerPoint("#sceneLabels button[data-short-name='W']"), 'right');
  assert.match(await read('mapPopover'), /Planning depot 1.*Active depot/);
  await call('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', windowsVirtualKeyCode: 27});
  await call('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Escape', windowsVirtualKeyCode: 27});

  const change = (selector, value, event = 'input') => evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event(${JSON.stringify(event)}, {bubbles:true}));
  })()`);
  const demand = node => `#receiver-${node} input[type=number]`;
  await change(demand(second), '');
  assert.equal(await evaluate("document.getElementById('runGISPlan').disabled"), true);
  await click('#recalculateRoutes');
  await waitFor(`window.ReliefSimGISIntegration.routePaths()['synthetic-node-${end}']?.distance_m === ${open.distance_m}`);
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(demand(second))}).value`), '');
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(demand(second))}).getAttribute('aria-invalid')`), 'true');
  assert.equal(await evaluate("document.getElementById('runGISPlan').disabled"), true);
  await change(demand(second), '1.5');
  assert.equal(await evaluate("document.getElementById('runGISPlan').disabled"), true);
  await change(demand(second), '100000');
  assert.match(await read('demandTotal'), /100,000 packs or less/);
  await change(demand(second), '70');
  assert.equal(await read('gisDemandCount'), '270');
  await click(`#receiver-${disconnected} button`);
  await waitFor("document.getElementById('selectedRoute').textContent.includes('2 reachable · 0 unreachable')");
  await focus(disconnected);
  await tap(await point(disconnected));
  await waitFor("document.getElementById('selectedRoute').textContent.includes('2 reachable · 1 unreachable')");
  await change(demand(disconnected), '45');
  await change(`#receiver-${second} input[type=text]`, 'Upland planning stop', 'change');
  assert.equal(await read('gisDemandCount'), '215');
  assert.equal(await read('gisReceiverCount'), '3');

  // Check marker detail selection and right-click contextual information.
  const beforeInspect = await stored();
  const inspectSite = async selector => {
    await tap(await markerPoint(selector));
    assert.ok(await evaluate(`(() => {
      const box = document.getElementById('gisItemPanel').getBoundingClientRect();
      return box.height > 0 && box.top >= 0 && box.bottom <= innerHeight + 1;
    })()`));
  };
  await focus(start);
  await inspectSite("#sceneLabels button[data-short-name='W']");
  assert.equal(await read('gisItemHeading'), 'Planning depot 1');
  assert.match(await read('gisItemDetails'), /Active dispatch depot.*Assumed stock300 packs/);
  await focus(start);
  const [depotX, depotY] = await point(start);
  assert.equal(await evaluate(`document.elementFromPoint(${depotX}, ${depotY + 2})?.tagName`), 'CANVAS');
  await tap([depotX, depotY + 2], 'right');
  assert.match(await read('mapPopover'), /Planning depot 1.*Active depot/);
  await call('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', windowsVirtualKeyCode: 27});
  await call('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Escape', windowsVirtualKeyCode: 27});
  await focus(second);
  await tap(await markerPoint("#sceneLabels button[data-short-name='R2']"), 'right');
  assert.match(await read('mapPopover'), /Upland planning stop/);
  assert.match(await read('mapPopover'), /Hypothetical planning receiver.*Road node.*Assumed packs/);
  await call('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', windowsVirtualKeyCode: 27});
  await call('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Escape', windowsVirtualKeyCode: 27});
  await focus(disconnected);
  await inspectSite("#sceneLabels button[data-short-name='R3']");
  assert.equal(await read('gisItemHeading'), 'Planning receiver 3');
  assert.match(await read('gisItemDetails'), /Assumed packs45RouteUnreachable/);
  await focus(end);
  await inspectSite("#sceneLabels button[data-short-name='R1']");
  assert.equal(await read('gisItemHeading'), 'Planning receiver 1');
  assert.match(await read('gisItemDetails'), /Assumed packs100RouteReachable.*14\.28 km/);
  await change(demand(end), '119');
  assert.match(await read('gisItemDetails'), /Assumed packs119RouteReachable/);
  await change(demand(end), '100');
  assert.deepEqual(await stored(), beforeInspect);
  assert.equal(await read('gisDemandCount'), '215');
  assert.match(await read('selectedRoute'), /2 reachable · 1 unreachable/);

  const backup = open.nodes[Math.floor(open.nodes.length / 4)];
  await click("[data-map-mode='start']");
  await focus(backup);
  await tap(await point(backup));
  assert.equal((await stored()).start, start);
  assert.equal((await pathFor(end)).distance_m, open.distance_m);
  assert.match(await read('mapStatus'), /Alternative saved/);
  assert.deepEqual((await stored()).depotCandidates.map(({node}) => node), [start, backup]);
  await click(`#depot-${backup} button[aria-label^="Set "]`);
  assert.equal((await stored()).start, backup);
  await waitFor(`window.ReliefSimGISIntegration.routePaths()['synthetic-node-${end}']?.nodes[0] === ${backup}`);
  const backupPath = await pathFor(end);
  const expectedBackup = await (await post('/api/route', {start: backup, end, blocked: []})).json();
  assert.deepEqual(backupPath.nodes, expectedBackup.route.nodes);
  assert.notEqual(backupPath.distance_m, open.distance_m);
  assert.equal((await stored()).depotCandidates.length, 2);
  await change('#gisContext', 'depot', 'change');
  await evaluate("document.querySelector('[data-context=\"depot\"]').open = false");
  await evaluate("document.getElementById('gisDepotsSummary').focus()");
  const space = {key: ' ', code: 'Space', windowsVirtualKeyCode: 32};
  await call('Input.dispatchKeyEvent', {type: 'keyDown', text: ' ', ...space});
  await call('Input.dispatchKeyEvent', {type: 'keyUp', ...space});
  await waitFor("document.getElementById('gisDepotsSummary').parentElement.open");
  assert.equal(await evaluate("document.querySelectorAll('#depotList details[open]').length"), 0);
  await change(`#depot-${start} input[type=text]`, 'Coastal planning depot', 'change');
  await click(`#depot-${start} button[aria-label^="Set "]`);
  await waitFor(`window.ReliefSimGISIntegration.routePaths()['synthetic-node-${end}']?.nodes[0] === ${start}`);

  const edge = 4654;
  const [a, b] = world.edges[edge];
  await focus(a, b);
  await tap(await midpoint(a, b), 'right');
  assert.match(await read('mapPopover'), /Road link 4654/);
  assert.match(await read('mapPopover'), /Status · Open/);
  await call('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', windowsVirtualKeyCode: 27});
  await call('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Escape', windowsVirtualKeyCode: 27});
  assert.deepEqual((await stored()).blocked, []);
  await click("[data-map-mode='block']");
  await tap(await midpoint(a, b));
  await waitFor(`window.ReliefSimSimulationState.getState().gisSelection.blocked.includes(${edge})`);
  await waitFor("!document.getElementById('runGISPlan').disabled");
  const detour = await pathFor(end);
  assert.ok(detour.distance_m > open.distance_m);
  const expectedDetour = await (await post('/api/route', {start, end, blocked: [edge]})).json();
  assert.deepEqual(detour.nodes, expectedDetour.route.nodes);
  assert.equal(await read('gisClosureCount'), '1');
  assert.match(await read('closureList'), /Link 4654/);
  await click('#closureList button');
  await waitFor(`window.ReliefSimGISIntegration.routePaths()['synthetic-node-${end}']?.distance_m === ${open.distance_m}`);
  await focus(a, b);
  await tap(await midpoint(a, b));
  await waitFor(`window.ReliefSimGISIntegration.routePaths()['synthetic-node-${end}']?.distance_m === ${detour.distance_m}`);
  await change('#scenarioCondition', 'Normal', 'change');
  assert.deepEqual((await stored()).blocked, [edge]);
  assert.match(await read('gisClosuresSummary'), /Road closures/);
  await click('#gisFit');
  await pause(200);
  const viewport = (width, height, mobile = false) =>
    call('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile});
  async function checkDesktopLayout(width, height) {
    await viewport(width, height);
    await evaluate('window.scrollTo(0, 0)');
    await waitFor(`innerWidth === ${width}`);
    const layout = await evaluate(`(() => {
      const map = document.getElementById('map').getBoundingClientRect();
      const panel = document.getElementById('gisRoutePanel').getBoundingClientRect();
      const run = document.getElementById('runGISPlan').getBoundingClientRect();
      return {right: run.right, left: run.left, bottom: run.bottom, mapRight: map.right,
        panelLeft: panel.left, panelRight: panel.right, panelTop: panel.top, panelBottom: panel.bottom,
        mapBottom: map.bottom, width: map.width, scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth};
    })()`);
    assert.ok(layout.left >= layout.panelLeft && layout.right <= layout.panelRight
      && layout.bottom <= layout.panelBottom && layout.panelRight <= layout.mapRight, JSON.stringify(layout));
    assert.ok(layout.width > 450 && layout.mapBottom <= height && layout.scrollWidth === layout.clientWidth, JSON.stringify(layout));
  }

  assert.equal(await read('gisScenarioCondition'), 'Normal');
  assert.equal(await evaluate(`document.querySelector('#receiver-${disconnected} .receiver-route').classList.contains('unreachable-route')`), true);
  assert.match(await read(`receiver-${disconnected}`), /Unreachable with current closures/);
  await checkDesktopLayout(1366, 768);
  await shot('gis-2d-1366.png');
  const planned = await stored();
  const plannedScenario = await evaluate('window.ReliefSimSimulationState.getState()');
  const state = () => evaluate('window.ReliefSimGISIntegration.viewState()');
  const originalPoint = await point(start);
  const flatPose = await state();
  await click('#gisSatelliteView');
  await waitFor("window.ReliefSimGISIntegration.viewState()?.view === 'satellite'");
  const satellite = await state();
  assert.equal(satellite.projection, 'OrthographicCamera');
  assert.equal(satellite.imagery, true);
  assert.equal(satellite.elevationRange, 0);
  assert.ok(Math.hypot(...satellite.position.map((value, axis) => value - flatPose.position[axis])) < 0.2);
  const satellitePoint = await point(start);
  assert.ok(Math.hypot(...satellitePoint.map((value, axis) => value - originalPoint[axis])) < 0.2);
  assert.equal(await evaluate("document.getElementById('gisPlanningActions').hidden"), false);
  assert.deepEqual(await stored(), planned);
  assert.deepEqual((await pathFor(end)).nodes, detour.nodes);
  await pause(250);
  await shot('gis-2d-satellite.png');
  await focus(a, b);
  await tap(await midpoint(a, b));
  await waitFor(`window.ReliefSimGISIntegration.routePaths()['synthetic-node-${end}']?.distance_m === ${open.distance_m}`);
  await tap(await midpoint(a, b));
  await waitFor(`window.ReliefSimGISIntegration.routePaths()['synthetic-node-${end}']?.distance_m === ${detour.distance_m}`);
  await click('#gisFit');
  await click('#gisRoadView');
  assert.deepEqual(await stored(), planned);
  assert.equal((await state()).view, 'roads');
  assert.equal((await state()).projection, 'OrthographicCamera');
  await checkDesktopLayout(1280, 720);
  assert.equal(await evaluate("document.querySelectorAll('#map canvas').length"), 1);
  // 2D uses local OSM footprints to select facilities, with no 3D models or playback code.
  assert.equal(await evaluate("performance.getEntriesByType('resource').filter(r=>r.name.endsWith('/buildings.geojson')).length"), 1);
  assert.equal(await evaluate("performance.getEntriesByType('resource').some(({name}) => /python-ui\.js|GLTFLoader|\.glb$/.test(name))"), false);
  await shot('gis-2d-1280.png');
  assert.deepEqual(await evaluate('window.ReliefSimSimulationState.getState()'), plannedScenario);
  assert.deepEqual((await pathFor(end)).nodes, detour.nodes);
  await click(`#depot-${backup} button[aria-label^="Remove "]`);
  assert.deepEqual((await stored()).depotCandidates.map(({node}) => node), [start]);
  assert.equal((await stored()).start, start);
  assert.deepEqual((await pathFor(end)).nodes, detour.nodes);

  await click("a[href='../simulationSetup/simulation.html']:not(.sidebar a)");
  await waitFor("document.getElementById('mapStatus')?.textContent.includes('2 selected routes available')");
  await click('[data-step="3"]');
  await waitFor("!document.getElementById('reviewSetup').hidden");
  assert.equal(await read('summaryReceiver'), '3 selected in GIS');
  assert.equal(await read('previewDemand'), '215 packs');
  assert.equal(await read('summaryWarehouse'), 'Coastal planning depot');
  assert.equal(await read('summaryClosures'), '1');
  await waitFor("document.getElementById('planAccess').textContent === '2 reachable · 1 unreachable'");
  assert.equal(await read('planShortfall'), '0 packs');
  assert.match(await read('planRoutes'), /Upland planning stop.*70 packs.*Reachable/);
  assert.match(await read('planRoutes'), /Planning receiver 3.*45 packs.*Unreachable/);
  const openDistance = await evaluate(`(${open.distance_m}).toLocaleString()`);
  assert.equal(await evaluate("document.querySelector('#planRoutes dd').textContent"), `Reachable · ${openDistance} m`);
  await shot('wizard-review-three-receivers.png');
  await go(gis);
  await waitFor("document.getElementById('runGISPlan')?.disabled === false");
  assert.equal(await read('warehouseLocation'), 'Coastal planning depot');
  await click('#runGISPlan');
  await waitFor(`location.pathname === '${live}' && document.getElementById('playbackStatus')?.dataset.mode === 'ready'`);
  const result = await evaluate('window.ReliefSimSimulationState.getPreviewRun().result');
  assert.deepEqual(result.destinations.map(({node}) => node), [end, second, disconnected]);
  assert.deepEqual(result.blocked, [edge]);
  assert.deepEqual(result.playback.routes[`synthetic-node-${end}`].nodes, detour.nodes);
  assert.deepEqual(result.destinations.map(({demand}) => demand), [100, 70, 45]);
  assert.equal(result.start, start);
  assert.equal(result.vehicle, plannedScenario.vehicleType.toLowerCase());
  assert.equal(result.fleet, plannedScenario.vehicleCount);
  assert.equal(result.stock, plannedScenario.availablePacks);
  assert.equal(result.strategy, 'nearest');
  assert.equal(result.delivered, 170);
  assert.match(await read('runScenario'), /Coastal planning depot/);
  assert.match(await read('sceneLabels'), /Upland planning stop/);
  const visualAssets = await evaluate(`performance.getEntriesByType('resource')
    .filter(entry => entry.responseStatus === 200).map(entry => new URL(entry.name).pathname)`);
  assert.ok(visualAssets.includes('/assets/gis/srtm.json'));
  assert.ok(visualAssets.includes('/assets/gis/sentinel-2-2021.png'));
  assert.match(await read('mapCredit'), /NASA SRTM/);
  assert.equal(result.unmet, 45);
  assert.equal(result.destinations[2].reachable, false);
  await click('#playStart');
  await waitFor("document.getElementById('playbackEvents').textContent.includes('Loading started')");
  await waitFor("document.getElementById('vehicleRows').textContent.includes('Outbound')");
  assert.equal(await evaluate("document.querySelectorAll('#miniMap g').length"), 4);
  assert.ok(await evaluate('document.querySelector(\'#miniMap [stroke="#ff536e"]\').getAttribute("d").length > 0'));
  await shot('gis-live-dispatch.png');
  await click('#playPause');
  assert.equal(await evaluate("document.getElementById('playbackStatus').dataset.mode"), 'paused');
  await click('#playReset');
  assert.equal(await read('simClock'), '0.00 min');
  assert.equal(await read('liveSupply'), '300');
  assert.equal(await read('liveDelivered'), '0');

  await evaluate("document.getElementById('expandPlayback').scrollIntoView({block:'center'})");
  await tap(await control('expandPlayback'));
  await waitFor("!!document.querySelector('#expandedPlayback[open] .replay canvas')");
  assert.equal(await read('expandPlayback'), 'Close expanded view');
  assert.ok(await evaluate("document.querySelector('#expandedPlayback canvas').clientWidth > innerWidth * 0.9"));
  await call('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27});
  await call('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27});
  await waitFor("!!document.querySelector('#liveRun .replay canvas')");
  assert.equal(await read('simClock'), '0.00 min');

  await viewport(390, 844, true);
  await waitFor('innerWidth === 390');
  assert.equal(await evaluate('document.documentElement.scrollWidth'), 390);
  assert.ok(await evaluate("document.getElementById('map').clientWidth > 250 && !!document.getElementById('playReset').getClientRects().length"));
  await click('#expandPlayback');
  await waitFor("!!document.querySelector('#expandedPlayback[open] .replay canvas')");
  await click('#expandPlayback');
  await waitFor("!!document.querySelector('#liveRun .replay canvas')");
  await viewport(1280, 720);
  await click('.sidebar a[href="/Frontend/results.html"]');
  await waitFor("location.pathname.endsWith('/results.html') && document.getElementById('resultContent')?.hidden === false");
  const results = await read('centerTable');
  assert.match(results, /Planning receiver 3/);
  assert.match(results, /Upland planning stop/);
  assert.match(results, /Unreachable/i);
  await shot('gis-python-results.png');
  // The timeline chart is now in its own tab in Results.
  await click('#tab-timeline');
  await viewport(390, 844, true);
  await waitFor('innerWidth === 390');
  assert.equal(await evaluate('document.documentElement.scrollWidth'), 390);
  assert.ok(await evaluate(`(() => {
    const box = document.querySelector('#chart svg').getBoundingClientRect();
    return box.width > 0 && box.left >= 0 && box.right <= innerWidth;
  })()`));
  await click('[data-event-filter="delivery"]');
  assert.ok(await evaluate("document.querySelector('[data-event-filter=delivery]').getAttribute('aria-pressed') === 'true'"));
  await viewport(1280, 720);

  await go(gis);
  await waitFor("document.getElementById('runGISPlan')?.disabled === false");
  assert.match(await read('receiverList'), /70 delivered/);
  const closures = world.edges.flatMap(([u, v], index) => u === start || v === start ? [index] : []);
  await evaluate(`window.ReliefSimSimulationState.updateScenario({gisSelection: {
    ...window.ReliefSimSimulationState.getState().gisSelection, blocked: ${JSON.stringify(closures)}
  }})`);
  await call('Page.reload');
  await waitFor("document.getElementById('selectedRoute')?.textContent.includes('0 reachable · 3 unreachable')");
  await click('#runGISPlan');
  await waitFor(`location.pathname === '${live}' && document.getElementById('playbackStatus')?.dataset.mode === 'ready'`);
  const isolated = await evaluate('window.ReliefSimSimulationState.getPreviewRun().result');
  assert.deepEqual([isolated.delivered, isolated.unmet, isolated.unreachable_demand, isolated.trips], [0, 215, 215, 0]);
  await click('.sidebar a[href="/Frontend/comparison.html"]');
  await waitFor("document.getElementById('comparisonContent')?.hidden === false");
  assert.match(await read('perf'), /170/);
  assert.match(await read('centers'), /Upland planning stop/);
  await shot('gis-python-comparison.png');
  await viewport(390, 844, true);
  await waitFor('innerWidth === 390');
  assert.equal(await evaluate('document.documentElement.scrollWidth'), 390);
  assert.ok(await evaluate(`(() => {
    const box = document.querySelector('#chart svg').getBoundingClientRect();
    return box.width > 0 && box.left >= 0 && box.right <= innerWidth;
  })()`));
  await change('#selA', '1', 'change');
  assert.ok(await evaluate("document.getElementById('selA').value !== document.getElementById('selB').value"));
  await viewport(1280, 720);
  await go(gis);
  await waitFor("document.getElementById('gisFit')?.disabled === false");
  await click('#clearClosures');
  await waitFor("document.getElementById('selectedRoute').textContent.includes('2 reachable · 1 unreachable')");
  await viewport(820, 1000);
  await waitFor("innerWidth === 820 && document.getElementById('sidebar').getBoundingClientRect().right <= 1");
  await evaluate('window.scrollTo(0, 0)');
  assert.equal(await evaluate('document.documentElement.scrollWidth === document.documentElement.clientWidth'), true);
  assert.equal(await evaluate(`(() => {
    const panel = document.getElementById('gisRoutePanel').getBoundingClientRect();
    const map = document.getElementById('map').getBoundingClientRect();
    return panel.top >= map.top && panel.bottom <= map.bottom && panel.left >= map.left && panel.right <= map.right;
  })()`), true);
  await shot('gis-tablet.png');
  await viewport(390, 844, true);
  await waitFor("innerWidth === 390 && document.getElementById('sidebar').getBoundingClientRect().right <= 1");
  assert.equal(await evaluate('document.documentElement.scrollWidth'), 390);
  await click('.menu-toggle');
  await waitFor("document.body.classList.contains('nav-open')");
  await click('.nav-backdrop');
  await waitFor("document.getElementById('sidebar').getBoundingClientRect().right <= 1");
  await evaluate('window.scrollTo(0, 0)');
  await shot('gis-mobile.png');
  await focus(end);
  await tap(await markerPoint(receiver));
  await waitFor("document.getElementById('gisItemHeading').textContent === 'Planning receiver 1'");
  assert.equal(await evaluate("document.getElementById('gisItemPanel').hidden"), false);
  await click('#gisRouteSummary');
  assert.equal(await evaluate("document.getElementById('gisRoutePanel').tagName"), 'SECTION');
  assert.equal(await evaluate("document.getElementById('runGISPlan').getClientRects().length > 0"), true);
  await evaluate("document.getElementById('gisRouteSummary').focus()");
  assert.equal(await evaluate('document.activeElement.id'), 'gisRouteSummary');
  await shot('gis-mobile-summary.png');
  await evaluate('document.activeElement.blur(); window.scrollTo(0, 0)');
  const mobileSelection = await stored();
  await evaluate(`(() => {
    const fetchAsset = window.fetch;
    window.fetch = (input, ...options) => String(input).endsWith('/assets/gis/imagery.json')
      ? Promise.reject(new Error('Satellite imagery unavailable in browser test'))
      : fetchAsset(input, ...options);
    window.restoreTestFetch = () => { window.fetch = fetchAsset; };
  })()`);
  await click('#gisSatelliteView');
  await waitFor("document.getElementById('mapStatus').textContent.includes('Satellite imagery is unavailable')");
  assert.equal((await state()).view, 'roads');
  assert.equal(await evaluate("document.getElementById('runGISPlan').disabled"), false);
  assert.deepEqual(await stored(), mobileSelection);
  await evaluate('window.restoreTestFetch()');
  await click('#gisSatelliteView');
  await waitFor("window.ReliefSimGISIntegration.viewState()?.view === 'satellite' && window.ReliefSimGISIntegration.viewState().imagery");
  await evaluate('window.scrollTo(0, 0)');
  await waitFor('scrollY < 1');
  await shot('gis-mobile-satellite.png');

  return {camera: {fitPixels: before, zoomInPixels: plus, zoomOutPixels: minus, wheelInPixels: wheelIn,
    wheelOutPixels: wheelOut, panPixels, resetPixels: reset},
    satellite: {projection: satellite.projection, imagery: satellite.imagery, editable: true},
    imageryFallback: 'Road map stays usable; satellite retries successfully',
    desktopWidths: [1366, 1280], openKm: open.distance_m / 1000, backupKm: backupPath.distance_m / 1000,
    detourKm: detour.distance_m / 1000,
    deliveries: result.destinations.map(({node, delivered, unmet, reachable}) => ({node, delivered, unmet, reachable})),
    isolated: {trips: isolated.trips, unmet: isolated.unmet}, invalidCoordinate: 'Rejected',
    details: {desktop: 'Floating route panel', mobile: 'Bottom overlay panel', rightClick: 'Depot and receiver markers and roads',
      liveDemandUpdate: true, invalidDemandSurvivesRecalculate: true},
    livePlayback: {reset: true, expandedPlayback: true, mobileWidth: 390}, mobileWidth: 390, systemLinks};
}
