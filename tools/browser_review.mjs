// Local browser evidence with installed Chrome and Node; no npm dependencies.
// Usage: node tools/browser_review.mjs [Chrome executable]
// Start the existing Python server on port 8000 first.
import {spawn} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve, sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {reviewPlayback} from './playback_browser.mjs';
import {reviewReference} from './lgu_browser.mjs';
import {reviewSetup} from './setup_browser.mjs';
import {reviewOrientation} from './orientation_browser.mjs';
import {reviewGIS} from './gis_browser.mjs';
import {reviewUI} from './ui_browser.mjs';
import {reviewTerrainModel} from './terrain_browser.mjs';
import {reviewVehicleCatalog} from './vehicle_catalog_browser.mjs';

const out = process.env.RELIEFSIM_REVIEW_OUT
  ? pathToFileURL(resolve(process.env.RELIEFSIM_REVIEW_OUT) + sep)
  : new URL('../docs/evidence/', import.meta.url);
const setupMode = process.argv.includes('--setup');
const vehicleMode = process.argv.includes('--vehicle-catalog');
const uiMode = process.argv.includes('--ui');
const terrainMode = process.argv.includes('--terrain-model');
const gisReferenceMode = process.argv.includes('--gis-reference');
const gisMode = process.argv.includes('--gis') || gisReferenceMode;
const playbackMode = process.argv.find(arg => ['--playback', '--playback-single'].includes(arg));
const referenceMode = process.argv.includes('--lgu');
const baseUrl = new URL(process.env.RELIEFSIM_REVIEW_URL || 'http://127.0.0.1:8000');
if (!playbackMode && !referenceMode) mkdirSync(out, {recursive: true});
const profile = mkdtempSync(join(tmpdir(), 'reliefsim-chrome-'));
const executable = process.argv.slice(2).find(arg => !arg.startsWith('--'));
const chrome = spawn(executable || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--window-size=1600,1200', 'about:blank',
], {windowsHide: true, stdio: 'ignore'});
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let socket;
try {
  let target;
  for (let i = 0; i < 80; i++) {
    try {
      const [port] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/);
      target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
    } catch {}
    if (target) break;
    await pause(250);
  }
  if (!target) throw new Error('Chrome debugging endpoint unavailable');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  const pending = new Map(), errors = [];
  socket.onmessage = event => {
    const value = JSON.parse(event.data);
    if (value.id) {
      const p = pending.get(value.id);
      pending.delete(value.id);
      if (value.error) p.reject(new Error(JSON.stringify(value.error)));
      else p.resolve(value.result);
    } else if (errors.length < 10) {
      if ((setupMode || gisMode || uiMode || terrainMode || vehicleMode || process.argv.includes('--twin') || process.argv.includes('--facilities')) && value.method === 'Network.responseReceived' && value.params.response.status >= 400)
        errors.push([value.params.response.status, value.params.response.url]);
      if (value.method === 'Runtime.exceptionThrown') errors.push(value.params.exceptionDetails);
      if (value.method === 'Runtime.consoleAPICalled' && value.params.type === 'error') {
        errors.push(value.params.args.map(arg => arg.value ?? arg.description));
      }
    }
  };
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const request = ++id; pending.set(request, {resolve, reject});
    socket.send(JSON.stringify({id: request, method, params}));
  });
  const evaluate = async expression => {
    const value = await call('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true});
    if (value.exceptionDetails) throw new Error(JSON.stringify(value.exceptionDetails));
    return value.result.value;
  };
  const waitFor = async (expression, timeout = 30000) => {
    const deadline = Date.now() + timeout;
    do {
      if (await evaluate(expression)) return;
      await pause(100);
    } while (Date.now() < deadline);
    const context = await evaluate(`({url: location.href, ready: document.readyState,
      navigation: document.body?.classList.contains('nav-enhanced'),
      map: document.getElementById('mapStatus')?.textContent,
      scene: document.getElementById('sceneStatus')?.textContent,
      setup: document.getElementById('setupStatus')?.textContent,
      playback: document.getElementById('playbackStatus')?.textContent})`);
    throw new Error(`Timed out: ${expression}\n${JSON.stringify({context, errors})}`);
  };
  await call('Runtime.enable');
  await call('Performance.enable');
  await call('Network.enable');
  if (!uiMode && !terrainMode && !setupMode && !gisMode && !vehicleMode) {
    await call('Network.setCacheDisabled', {cacheDisabled: true});
  }
  await call('Network.setBlockedURLs', {urls: ['https://*']});
  await call('Emulation.setDeviceMetricsOverride', {width: 1600, height: 1200, deviceScaleFactor: 1, mobile: false});
  if (process.argv.includes('--twin')) {
    const {reviewTwin} = await import('./twin_browser.mjs');
    await reviewTwin({call, evaluate, waitFor, pause, baseUrl, out});
    if (errors.length) throw new Error(JSON.stringify(errors));
  } else if (process.argv.includes('--dem')) {
    const {reviewDEM} = await import('./dem_browser.mjs');
    await reviewDEM({call, evaluate, waitFor, pause, baseUrl, out, socket});
    if (errors.length) throw new Error(JSON.stringify(errors));
  } else if (process.argv.includes('--facilities')) {
    const {reviewFacilities} = await import('./facilities_browser.mjs');
    await reviewFacilities({call, evaluate, waitFor, pause, baseUrl, out});
    if (errors.length) throw new Error(JSON.stringify(errors));
  } else if (process.argv.includes('--navigation')) {
    const {reviewNavigation} = await import('./navigation_browser.mjs');
    await reviewNavigation({call, evaluate, waitFor, pause, baseUrl, out});
    if (errors.length) throw new Error(JSON.stringify(errors));
  } else if (process.argv.includes('--orientation')) {
    await reviewOrientation({call, evaluate, waitFor, pause, baseUrl, out});
    if (errors.length) throw new Error(JSON.stringify(errors));
  } else if (vehicleMode) {
    const result = await reviewVehicleCatalog({call, evaluate, waitFor, baseUrl, out});
    if (errors.length) throw new Error(JSON.stringify(errors));
    console.log(JSON.stringify(result, null, 2));
  } else if (terrainMode) {
    const result = await reviewTerrainModel({call, evaluate, waitFor, baseUrl});
    if (errors.length) throw new Error(JSON.stringify(errors));
    console.log(JSON.stringify(result, null, 2));
  } else if (uiMode) {
    const result = await reviewUI({call, evaluate, waitFor, baseUrl, out});
    if (errors.length) throw new Error(JSON.stringify(errors));
    console.log(JSON.stringify(result, null, 2));
  } else if (gisMode) {
    const result = await reviewGIS({call, evaluate, waitFor, pause, baseUrl, out, referenceOnly: gisReferenceMode});
    console.log(JSON.stringify(result, null, 2));
    if (errors.length) throw new Error(JSON.stringify(errors));
  } else if (setupMode) {
    const result = await reviewSetup({call, evaluate, waitFor, baseUrl, out});
    console.log(JSON.stringify(result, null, 2));
    if (errors.length) throw new Error(JSON.stringify(errors));
  } else if (referenceMode) {
    const result = await reviewReference({call, evaluate, waitFor, pause, profile, baseUrl});
    console.log(JSON.stringify(result, null, 2));
    if (errors.length) throw new Error(JSON.stringify(errors));
  } else if (playbackMode) {
    const result = await reviewPlayback({call, evaluate, waitFor, pause, profile, baseUrl,
      singleOnly: playbackMode === '--playback-single'});
    console.log(JSON.stringify(result, null, 2));
    if (errors.length) throw new Error(JSON.stringify(errors));
  } else {
  const evidence = {browser: await call('Browser.getVersion'), views: [], errors};
  for (const mode of ['flat', 'terrain']) {
    await call('Network.emulateNetworkConditions', {offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1});
    await call('Page.navigate', {url: new URL(mode === 'terrain' ? '/index.html' : '/index.html?view=flat', baseUrl).href});
    await waitFor('!!window.ReliefSimState');
    await evaluate('document.getElementById("loadDemo").click()');
    await waitFor('document.getElementById("routeStatus").textContent.includes("780 vertices")');
    await evaluate('document.getElementById("runPython").click()');
    await waitFor('!document.getElementById("runPython").disabled');
    await pause(700);
    const view = await evaluate(`({mode:${JSON.stringify(mode)}, status:document.getElementById('sceneStatus').textContent,
      route:document.getElementById('routeStatus').textContent, simulation:document.getElementById('pythonStatus').textContent,
      delivered:document.getElementById('pyDeliveries').textContent,
      state:window.ReliefSimState(), metrics:window.ReliefSimDiagnostics(),
      externalRequests:performance.getEntriesByType('resource').filter(r=>!r.name.startsWith(location.origin)).map(r=>r.name)})`);
    view.browserMetrics = (await call('Performance.getMetrics')).metrics.filter(m =>
      ['JSHeapUsedSize', 'JSHeapTotalSize', 'TaskDuration'].includes(m.name));
    const screenshot = await call('Page.captureScreenshot', {format: 'png', captureBeyondViewport: false});
    writeFileSync(new URL(`${mode}.png`, out), Buffer.from(screenshot.data, 'base64'));
    if (mode === 'terrain') {
      const readMap = () => evaluate(`window.ReliefSimDiagnostics([${view.state.start}, ${view.state.end}])`);
      const beforeSwitch = await readMap();
      await evaluate('document.getElementById("mapSatellite").click()');
      await waitFor(`window.ReliefSimDiagnostics().mapMode === "satellite"`);
      await pause(150);
      const satellite = await readMap();
      if (satellite.roadsVisible || satellite.sceneryVisible || satellite.vehiclesVisible
          || JSON.stringify(satellite.roadNodeScreen) !== JSON.stringify(beforeSwitch.roadNodeScreen)) {
        throw new Error('Satellite view changed layer alignment or left simulation overlays visible');
      }
      const satelliteImage = await call('Page.captureScreenshot', {format: 'png', captureBeyondViewport: false});
      writeFileSync(new URL('satellite.png', out), Buffer.from(satelliteImage.data, 'base64'));
      await evaluate('document.getElementById("mapRoads").click()');
      await waitFor(`window.ReliefSimDiagnostics().mapMode === "roads" && !window.ReliefSimDiagnostics().cameraMoving`);
      const roads = await readMap();
      if (roads.view !== 'top' || !roads.roadsVisible || roads.sceneryVisible || roads.vehiclesVisible
          || !roads.highlightedRoute) throw new Error('Road network view did not preserve the Python route');
      const roadImage = await call('Page.captureScreenshot', {format: 'png', captureBeyondViewport: false});
      writeFileSync(new URL('road-network.png', out), Buffer.from(roadImage.data, 'base64'));
      await evaluate('document.getElementById("mapSimulation").click()');
      await waitFor(`window.ReliefSimDiagnostics().mapMode === "simulation" && !window.ReliefSimDiagnostics().cameraMoving`);
      const simulation = await readMap();
      if (!simulation.sceneryVisible || !simulation.vehiclesVisible || simulation.sites !== 2
          || simulation.vehicles.length !== beforeSwitch.vehicles.length) {
        throw new Error('Switching layers lost the simulation objects');
      }
      view.mapModes = {satelliteCalls: satellite.calls, roadNetworkCalls: roads.calls,
        alignedRoadNodes: beforeSwitch.roadNodeScreen.length, sitesInSimulation: simulation.sites};
      await evaluate('document.getElementById("viewBuildings").click()');
      await waitFor(`window.ReliefSimDiagnostics().view === "town" && !window.ReliefSimDiagnostics().cameraMoving`);
      const closeup = await call('Page.captureScreenshot', {format: 'png', captureBeyondViewport: false});
      writeFileSync(new URL('buildings.png', out), Buffer.from(closeup.data, 'base64'));
    }
    // Top-down and isometric views must both preserve the active run.
    await evaluate('document.getElementById("viewTop").click()');
    await waitFor('window.ReliefSimDiagnostics().view === "top"');
    await evaluate('document.getElementById("viewIso").click()');
    await waitFor('window.ReliefSimDiagnostics().view === "iso" && !window.ReliefSimDiagnostics().cameraMoving');
    // Use actual projected graph nodes in both views for the pointer smoke test.
    await evaluate('document.querySelector("[data-mode=block]").click()');
    const nodes = [view.state.start, view.state.end];
    const points = await evaluate(`window.ReliefSimDiagnostics(${JSON.stringify(nodes)}).roadNodeScreen`);
    let picked = null;
    for (const [x, y] of points) {
      await call('Input.dispatchMouseEvent', {type: 'mouseMoved', x, y});
      await call('Input.dispatchMouseEvent', {type: 'mousePressed', x, y, button: 'left', clickCount: 1});
      await call('Input.dispatchMouseEvent', {type: 'mouseReleased', x, y, button: 'left', clickCount: 1});
      picked = await evaluate('window.ReliefSimState().blocks[0] ?? null');
      if (picked !== null) break;
    }
    if (!Number.isInteger(picked) || picked < 0 || picked >= 5636) throw new Error('Road picking failed');
    view.pickedPythonEdge = picked;
    await evaluate('document.getElementById("reset").click()');
    await waitFor('document.getElementById("routeStatus").textContent.includes("780 vertices")');
    // Verify idle rendering stops once damping has settled.
    const before = await evaluate('window.ReliefSimDiagnostics().frames');
    await pause(500);
    view.idleFrames = (await evaluate('window.ReliefSimDiagnostics().frames')) - before;
    await call('Network.emulateNetworkConditions', {offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0});
    await evaluate('document.getElementById("zoomIn").click()');
    await pause(200);
    view.offlineCamera = await evaluate('window.ReliefSimDiagnostics().frames') > before;
    evidence.views.push(view);
  }
  await call('Network.emulateNetworkConditions', {offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1});
  await call('Network.setBlockedURLs', {urls: ['https://*', '*assets/gis/sentinel-2-2021.png']});
  await call('Page.navigate', {url: new URL('/index.html', baseUrl).href});
  await waitFor('!!window.ReliefSimState && document.getElementById("sceneStatus").textContent.includes("shaded terrain")');
  evidence.missingImageryFallback = await evaluate('window.ReliefSimDiagnostics()');
  if (!evidence.missingImageryFallback.terrain || evidence.missingImageryFallback.imagery
      || !evidence.missingImageryFallback.footprints) throw new Error('Imagery failure removed the terrain or buildings');
  await call('Network.setBlockedURLs', {urls: ['https://*', '*assets/gis/terrain.json']});
  await call('Page.navigate', {url: new URL('/index.html', baseUrl).href});
  await waitFor('!!window.ReliefSimState && document.getElementById("sceneStatus").textContent.includes("assets unavailable")');
  evidence.missingTerrainFallback = await evaluate('document.getElementById("sceneStatus").textContent');
  writeFileSync(new URL('browser-review.json', out), JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify(evidence, null, 2));
  const [flat, terrain] = evidence.views;
  if (errors.length || evidence.views.some(v => v.externalRequests.length || v.idleFrames !== 0
      || !v.offlineCamera || !v.delivered.includes('500 packs')) || flat.metrics.terrain
      || !terrain.metrics.terrain || !terrain.metrics.imagery || terrain.metrics.footprints !== 286
      || terrain.metrics.trees < 100 || terrain.metrics.trees > 2548) process.exitCode = 1;
  }
} finally {
  socket?.close();
  chrome.kill();
}
