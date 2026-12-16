import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {projection} from '../web/geo.mjs';

export async function reviewPlayback({call, evaluate, waitFor, pause, profile, baseUrl, singleOnly}) {
  const click = id => evaluate(`document.getElementById(${JSON.stringify(id)}).click()`);
  const set = (id, value) => evaluate(`(() => {
    const element = document.getElementById(${JSON.stringify(id)});
    element.value = ${JSON.stringify(String(value))};
    element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', {bubbles:true}));
  })()`);
  const status = mode => waitFor(`document.getElementById('playbackStatus').dataset.mode === '${mode}'`);
  const clock = () => evaluate("document.getElementById('simClock').textContent");
  const vehicles = () => evaluate('window.ReliefSimDiagnostics().vehicles');
  const read = id => evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`);

  await call('Page.navigate', {url: new URL('/?view=terrain', baseUrl).href});
  await waitFor('!!window.ReliefSimState');
  assert.match(await read('sceneStatus'), /Offline terrain ready/);
  await click('loadDemo');
  await waitFor("document.getElementById('routeStatus').textContent.includes('780 vertices')");
  await set('fleet', 1);
  await set('stock', 100);
  await set('demand', 100);
  await click('runPython');
  await waitFor("!document.getElementById('runPython').disabled");
  assert.equal(await read('playbackStatus'), 'Ready to play', await read('pythonStatus'));
  assert.equal(await read('pyMakespan'), '41.28 min');
  assert.equal(await read('liveDelivered'), '0');
  const parked = (await vehicles())[0];
  assert.ok(parked.position[1] >= parked.roadSurface && parked.position[1] - parked.roadSurface < 3,
    'Parked truck must sit close to the draped road');
  const beforeFollow = await evaluate('window.ReliefSimDiagnostics().view');
  await click('viewFollow');
  assert.equal(await read('viewFollow'), 'Stop following');
  await click('viewFollow');
  assert.equal(await evaluate('window.ReliefSimDiagnostics().view'), beforeFollow);
  assert.equal(await evaluate('window.ReliefSimDiagnostics().followed'), null);
  await click('viewFollow');
  assert.equal(await evaluate('window.ReliefSimDiagnostics().followed'), 1);
  await waitFor(`document.querySelector('.vehicle-label.is-followed .vehicle-phase')`);
  await set('playSpeed', 2);
  const initialLoad = await evaluate(`(() => {
    document.getElementById('playStart').click();
    return document.getElementById('liveLoading').textContent;
  })()`);
  assert.equal(initialLoad, '100');
  assert.match(await read('mapEvent'), /Loading started/);
  assert.match(await evaluate("document.querySelector('.vehicle-phase').textContent"), /Loading · 100 packs/);
  assert.equal(await evaluate('window.ReliefSimDiagnostics().sites'), 2);
  const loadingScreenshot = await call('Page.captureScreenshot', {format: 'png'});
  const loadingScreenshotPath = join(profile, 'loading.png');
  writeFileSync(loadingScreenshotPath, Buffer.from(loadingScreenshot.data, 'base64'));

  await waitFor(`document.getElementById('vehicleRows').textContent.includes('Outbound')
    && parseFloat(document.getElementById('simClock').textContent) > 4.5`);
  const sampleFrames = () => evaluate('({frames: window.ReliefSimDiagnostics().frames, time: performance.now()})');
  const before = await sampleFrames();
  await pause(750);
  const after = await sampleFrames();
  const playbackFps = Math.round((after.frames - before.frames) * 1000 / (after.time - before.time));
  assert.ok(after.frames > before.frames, 'The browser must keep drawing during playback');
  await click('playPause');
  await status('paused');
  const pausedClock = await clock();
  const moving = (await vehicles())[0];
  assert.notDeepEqual(moving.position, parked.position);
  assert.ok(moving.position[1] >= moving.roadSurface && moving.position[1] - moving.roadSurface < 3,
    'Moving truck must sit close to the draped road');
  assert.ok(Number.isFinite(moving.pitch));
  assert.equal(moving.status, 'Outbound');
  assert.notEqual(moving.wheelRoll, parked.wheelRoll);
  const world = await (await fetch(new URL('/api/world', baseUrl))).json();
  const routed = await (await fetch(new URL('/api/route', baseUrl), {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(world.demo),
  })).json();
  const project = projection(world.metadata.origin);
  const route = routed.route.nodes.map(node => project.toLocal(world.nodes[node]));
  const [localX, , localZ] = moving.position;
  assert.ok(route.slice(1).some(([x, , z], i) => {
    const [previousX, , previousZ] = route[i];
    const deltaX = x - previousX, deltaZ = z - previousZ;
    const fraction = ((localX - previousX) * deltaX + (localZ - previousZ) * deltaZ) / (deltaX ** 2 + deltaZ ** 2);
    return fraction >= 0 && fraction <= 1 &&
      Math.hypot(localX - previousX - fraction * deltaX, localZ - previousZ - fraction * deltaZ) < 1e-6;
  }), 'Moving truck must be on an actual edge of the Python route');
  assert.equal(await read('liveCargo'), '100');
  await pause(400);
  assert.equal(await clock(), pausedClock);
  assert.deepEqual((await vehicles())[0], moving);
  const screenshot = await call('Page.captureScreenshot', {format: 'png'});
  const screenshotPath = join(profile, 'single-truck.png');
  writeFileSync(screenshotPath, Buffer.from(screenshot.data, 'base64'));
  await set('playSpeed', 10);
  await click('playPause');
  await waitFor(`(() => {
    if (window.ReliefSimDiagnostics().vehicles[0].status !== 'Unloading') return false;
    document.getElementById('playPause').click();
    return document.getElementById('playbackStatus').dataset.mode === 'paused';
  })()`);
  assert.match(await read('mapEvent'), /Arrived and began unloading/);
  assert.equal(await read('liveDelivered'), '0');
  assert.match(await evaluate("document.querySelector('.vehicle-phase').textContent"), /Unloading · 100 packs/);
  await click('playPause');
  await status('finished');
  assert.match(await read('playbackEvents'),
    /75\.57 min · V1 · Available.*41\.28 min · V1 · Unloading and delivery complete.*38\.28 min · V1 · Arrived and began unloading/);
  const final = {clock: await clock(), delivered: await read('liveDelivered'),
    supply: await read('liveSupply'), demand: await read('liveDemand'),
    returnedTrips: await read('liveTrips'), vehicle: await read('vehicleRows')};
  assert.deepEqual(final, {clock: '75.57 min', delivered: '100', supply: '0', demand: '0', returnedTrips: '1',
    vehicle: 'V1 · TruckAvailable · 0 packs on board'});
  const returned = (await vehicles())[0];
  const horizontal = ({position: [x, , z]}) => [x, z];
  assert.deepEqual(horizontal(returned), horizontal(parked), 'Return must end on the original Python node');
  assert.ok(returned.position[1] >= returned.roadSurface && returned.position[1] - returned.roadSurface < 3,
    'Returning truck must sit close to the draped road at its final heading');
  await click('playReset');
  await status('ready');
  assert.equal(await clock(), '0.00 min');
  assert.equal(await read('liveDelivered'), '0');
  assert.equal(await read('liveSupply'), '100');
  assert.equal(await read('mapEvent'), '');
  const evidence = {singleTruck: final, pausedClock, terrainSample: moving, playbackFps, screenshotPath, loadingScreenshotPath};
  if (singleOnly) return evidence;

  await set('fleet', 2);
  await set('stock', 200);
  await set('demand', 200);
  await click('runPython');
  await status('ready');
  await click('playStart');
  await waitFor("document.getElementById('vehicleRows').textContent.match(/Outbound/g)?.length === 2");
  assert.equal((await vehicles()).length, 2);
  assert.equal(await read('liveCargo'), '200');
  assert.equal(await evaluate("new Set([...document.querySelectorAll('.vehicle-label')].map(el=>el.style.color)).size"), 2);
  await set('followVehicle', 2);
  await click('viewFollow');
  assert.equal(await evaluate('window.ReliefSimDiagnostics().followed'), 2);
  for (const [button, mode] of [['viewOrbit', 'orbit'], ['viewIso', 'iso'], ['viewTop', 'top']]) {
    await click(button);
    assert.equal(await evaluate('window.ReliefSimDiagnostics().view'), mode);
  }
  await status('finished');
  assert.equal(await read('liveTrips'), '2');
  assert.equal(await read('liveDelivered'), '200');
  evidence.concurrent = {returnedTrips: await read('liveTrips'), delivered: await read('liveDelivered')};

  const point = async (a, b, fraction = 0.5) => {
    const [[x, y], [nextX, nextY]] = await evaluate(`window.ReliefSimDiagnostics([${a},${b}]).roadNodeScreen`);
    return {x: x + fraction * (nextX - x), y: y + fraction * (nextY - y)};
  };
  const mouse = (type, coordinates, button, extra = {}) => call('Input.dispatchMouseEvent', {
    type, ...coordinates, button, ...extra,
  });
  const mapClick = async (a, b, fraction) => {
    const position = await point(a, b, fraction);
    await mouse('mouseMoved', position, 'none');
    await mouse('mousePressed', position, 'left', {clickCount: 1});
    await mouse('mouseReleased', position, 'left', {clickCount: 1});
  };
  const focusEdge = async (a, b) => {
    await click('viewTop');
    await waitFor('!window.ReliefSimDiagnostics().cameraMoving');
    const center = await evaluate(`(() => {
      const rect = document.getElementById('map').getBoundingClientRect();
      return {x:rect.left+rect.width/2,y:rect.top+rect.height/2};
    })()`);
    const at = await point(a, b);
    const translated = {x: center.x + center.x - at.x, y: center.y + center.y - at.y};
    await mouse('mouseMoved', center, 'none');
    await mouse('mousePressed', center, 'right', {clickCount: 1});
    await mouse('mouseMoved', translated, 'none', {buttons: 2});
    await mouse('mouseReleased', translated, 'right', {clickCount: 1});
    await pause(900);
    await evaluate("for (let i=0;i<13;i++) document.getElementById('zoomIn').click()");
    await pause(250);
  };

  await evaluate("document.querySelector('[data-mode=block]').click()");
  await focusEdge(4632, 4633);
  await mapClick(4632, 4633);
  assert.deepEqual(await evaluate('window.ReliefSimState().blocks'), [4654]);
  await waitFor("document.getElementById('routeStatus').textContent.includes('787 vertices')");
  await click('runPython');
  await status('ready');
  assert.equal(await read('pyMakespan'), '43.46 min');
  assert.match(await read('comparisonScenario'), /Warehouse 3215 · receiver 2924/);
  assert.match(await read('comparisonRows'), /4654.*Open/);
  assert.equal(await evaluate('window.ReliefSimDiagnostics().closures'), 1);
  assert.equal(await evaluate('window.ReliefSimDiagnostics().highlightedRoute'), true);
  const closureScreenshot = await call('Page.captureScreenshot', {format: 'png'});
  const closureScreenshotPath = join(profile, 'closure-detour.png');
  writeFileSync(closureScreenshotPath, Buffer.from(closureScreenshot.data, 'base64'));
  evidence.detour = {distance: await read('distance'), finalDelivery: await read('pyMakespan'), closureScreenshotPath};

  await focusEdge(2923, 2925);
  await mapClick(2923, 2924, 0.45);
  await mapClick(2924, 2925, 0.55);
  assert.deepEqual(await evaluate('window.ReliefSimState().blocks.sort((a,b)=>a-b)'), [2907, 2908, 4654]);
  await waitFor("document.getElementById('routeStatus').textContent.includes('unreachable')");
  await click('runPython');
  await status('ready');
  assert.match(await read('unreachableDestinations'), /node 2924 · 200 packs unmet/i);
  await click('playStart');
  await status('finished');
  assert.equal(await read('liveDelivered'), '0');
  assert.equal(await read('liveSupply'), '200');
  assert.equal(await read('liveDemand'), '200');
  assert.equal(await read('liveTrips'), '0');
  assert.equal(await evaluate('window.ReliefSimDiagnostics().highlightedRoute'), false);
  assert.match(await evaluate("[...document.querySelectorAll('.facility-label')].at(-1)?.textContent"), /unreachable/i);
  evidence.unreachable = {receiver: await read('unreachableDestinations'), returnedTrips: await read('liveTrips')};

  await click('reset');
  const selectRoadNode = async (mode, [a, b], node) => {
    await evaluate(`document.querySelector('[data-mode=${mode}]').click()`);
    const before = await evaluate('window.ReliefSimState().revision');
    await mapClick(a, b, a === node ? 0.2 : 0.8);
    const selected = await evaluate('window.ReliefSimState()');
    assert.equal(selected[mode], node);
    assert.equal(selected.revision, before + 1);
  };
  await selectRoadNode('end', [2924, 2925], 2924);
  const warehouseEdge = world.edges[3198].slice(0, 2);
  await focusEdge(...warehouseEdge);
  await selectRoadNode('start', warehouseEdge, 3215);
  evidence.selectedByMapClick = {start: 3215, end: 2924};

  await call('Page.navigate', {url: new URL('/?view=flat', baseUrl).href});
  await waitFor("document.getElementById('sceneStatus').textContent.includes('GIS ready · flat ground')");
  await click('loadDemo');
  await click('runPython');
  await status('ready');
  assert.equal(await read('pyDeliveries'), '500 packs / 5 trips');
  evidence.flat = await read('sceneStatus');

  await call('Page.navigate', {url: new URL('/index.html', baseUrl).href});
  await waitFor('!!window.ReliefSimState');
  await click('runMapDemo');
  await status('running');
  assert.equal(await evaluate('window.ReliefSimDiagnostics().followed'), 1);
  assert.match(await read('mapEvent'), /Loading started/);
  await click('playReset');
  await status('ready');
  evidence.oneClickDemo = true;

  await call('Network.setBlockedURLs', {urls: ['https://*', '*assets/gis/terrain.json']});
  await call('Page.navigate', {url: new URL('/?view=terrain', baseUrl).href});
  await waitFor("document.getElementById('sceneStatus').textContent.includes('assets unavailable')");
  evidence.fallback = await read('sceneStatus');
  return evidence;
}
