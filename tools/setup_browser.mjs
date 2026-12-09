import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';

export async function reviewSetup({call, evaluate, waitFor, baseUrl, out}) {
  const read = id => evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`);
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const value = id => evaluate(`document.getElementById(${JSON.stringify(id)}).value`);
  const set = (id, input) => evaluate(`(() => {
    const field = document.getElementById(${JSON.stringify(id)});
    field.value = ${JSON.stringify(input)};
    field.dispatchEvent(new Event('input', {bubbles: true}));
  })()`);
  const allWidths = [];
  const dashboardPath = '/Frontend/Dashboard/dashboard.html';
  const setupPath = '/Frontend/simulationSetup/simulation.html';
  const livePath = '/Frontend/Live%20Simulation/live-simulation.html';
  const setupReady = "!document.getElementById('mapLegend')?.hidden && !!document.querySelector('#sidebar svg')";
  const activeStep = () => evaluate("document.querySelector('[aria-current=step]').dataset.step");
  const assertStep = async (step, heading) => {
    assert.equal(await activeStep(), String(step));
    assert.equal(await evaluate('document.activeElement.id'), heading);
  };

  async function viewport(width, height, mobile = false) {
    await call('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile});
    await waitFor(`window.innerWidth === ${width}`);
    const dimensions = await evaluate(`({width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth,
      mapWidth: document.getElementById('routeMap').clientWidth,
      mapHeight: document.getElementById('routeMap').clientHeight})`);
    assert.equal(dimensions.width, dimensions.scrollWidth);
    assert.ok(dimensions.mapWidth >= 215 && dimensions.mapHeight >= 190);
    allWidths.push({width, height});
  }

  async function screenshot(filename, fullPage = false) {
    await evaluate('window.scrollTo(0, 0)');
    let clip;
    if (fullPage) {
      const {cssContentSize: {width, height}} = await call('Page.getLayoutMetrics');
      clip = {x: 0, y: 0, width, height, scale: 1};
    }
    const {data} = await call('Page.captureScreenshot', {format: 'png', captureBeyondViewport: fullPage, clip});
    writeFileSync(new URL(filename, out), Buffer.from(data, 'base64'));
  }

  await call('Page.navigate', {url: new URL('/', baseUrl).href});
  await waitFor(`location.pathname === '${dashboardPath}' && document.readyState === 'complete'`);
  const dashboard = await evaluate(`({
    background: getComputedStyle(document.body).backgroundColor,
    accent: getComputedStyle(document.querySelector('.sidebar .active')).backgroundColor,
    hero: getComputedStyle(document.querySelector('.hero')).backgroundImage,
    icons: document.querySelectorAll('.sidebar svg').length,
    scriptsReady: !!window.ReliefSimSimulationState,
  })`);
  assert.equal(dashboard.background, 'rgb(6, 21, 29)');
  assert.equal(dashboard.accent, 'rgb(20, 201, 174)');
  assert.match(dashboard.hero, /^linear-gradient/);
  assert.ok(dashboard.icons > 0 && dashboard.scriptsReady);
  await screenshot('dashboard-hotfix.png');
  await click('.hero .secondary');
  await waitFor("document.querySelector('.scenario-modal .close-modal')");
  await click('.scenario-modal .close-modal');

  await click('.sidebar a[href="../results.html"]');
  await waitFor("location.pathname === '/Frontend/results.html' && document.querySelector('#sidebar .nav a')");
  await click('.actions a[href="comparison.html"]');
  await waitFor("location.pathname === '/Frontend/comparison.html' && document.querySelector('#sidebar .nav a')");
  await click('#sidebar a[href="simulationSetup/simulation.html"]');
  await waitFor(`location.pathname === '${setupPath}' && (${setupReady})`);
  assert.match(await read('mapStatus'), /road features.*Choose warehouse and receiving points/);
  assert.equal(await read('summaryWarehouse'), 'Choose in GIS');
  await click('#runSimulation');
  assert.match(await read('setupStatus'), /Choose distinct warehouse and receiving points/);
  await set('scenarioName', ' ');
  await click('#runSimulation');
  assert.equal(await activeStep(), '0');
  assert.equal(await evaluate('document.activeElement.id'), 'scenarioName');
  await set('scenarioName', 'Ginatilan road interruption');
  await set('scenarioDescription', 'Hypothetical relief routing with one selected road closure.');
  await click("[name=roadCondition][value='Under Clearing']");
  await set('availablePacks', '-1');
  await click('#runSimulation');
  assert.equal(await activeStep(), '1');
  assert.equal(await evaluate('document.activeElement.id'), 'availablePacks');
  assert.equal(await read('summaryPacks'), 'Enter 0–100,000');
  await set('availablePacks', '0');
  assert.equal(await read('summaryPacks'), '0');
  await set('availablePacks', '56');
  assert.equal(await read('summaryPacks'), '56');
  await click('[name=vehicleType][value=Motorcycle]');
  assert.match(await read('summaryFleet'), /2 × Motorcycle · 10 packs each/);
  await click('[name=vehicleType][value=Car]');
  assert.match(await read('summaryFleet'), /2 × Car · 30 packs each/);
  await click('#increaseFleet');
  assert.match(await read('summaryFleet'), /3 × Car/);
  await click('#decreaseFleet');
  assert.match(await read('summaryFleet'), /2 × Car/);
  await click("[name=strategy][value='Highest-need-first']");
  assert.equal(await read('summaryStrategy'), 'Highest-need-first');
  assert.equal(await read('summaryCondition'), 'Under Clearing');

  const headings = ['detailsHeading', 'resourcesHeading', 'strategyHeading', 'reviewHeading'];
  for (const [index, heading] of headings.entries()) {
    await click(`[data-step="${index}"]`);
    await assertStep(index, heading);
  }
  await click('#previousStep');
  await assertStep(2, 'strategyHeading');
  await click('#nextStep');
  await assertStep(3, 'reviewHeading');
  assert.equal(await value('scenarioName'), 'Ginatilan road interruption');
  await click('#saveSetup');
  assert.equal(await read('setupStatus'), 'Setup saved in this browser.');

  await viewport(1366, 768);
  await click('.actions a');
  await waitFor("!!document.querySelector('[data-map-mode]:enabled')");
  assert.match(await read('scenarioSummary'), /2 Cars.*30 packs each.*56 packs.*Highest-need-first/);

  // Project sample nodes with the same GISScene, then click those points on the actual GIS page.
  const locations = await evaluate(`(async () => {
    const [{GISScene}, {loadWorld}] = await Promise.all([import('/web/scene.js'), import('/web/api.js')]);
    const world = await loadWorld();
    const target = document.querySelector('#map canvas');
    const rect = target.getBoundingClientRect();
    const frame = Object.assign(document.createElement('div'), {
      style: \`position:fixed; inset:auto; left:\${rect.left}px; top:\${rect.top}px;
        width:\${rect.width}px; height:\${rect.height}px; visibility:hidden; pointer-events:none\`,
    });
    const canvas = Object.assign(document.createElement('canvas'), {style:'display:block;width:100%;height:100%'});
    const labels = document.createElement('div');
    frame.append(canvas, labels);
    document.body.append(frame);
    const replica = new GISScene(canvas, labels, world, () => {});
    replica.camera.updateMatrixWorld();
    const nodes = [world.demo.start, world.demo.end, world.edges[4654][0]];
    const screen = nodes.map(node => replica.roadNodeScreen(node));
    replica.observe.disconnect();
    requestAnimationFrame(() => {replica.renderer.dispose(); frame.remove();});
    return screen;
  })()`);
  async function mapClick([x, y]) {
    await call('Input.dispatchMouseEvent', {type: 'mousePressed', x, y, button: 'left', clickCount: 1});
    await call('Input.dispatchMouseEvent', {type: 'mouseReleased', x, y, button: 'left', clickCount: 1});
  }
  await mapClick(locations[0]);
  await waitFor("window.ReliefSimSimulationState.getState().gisSelection.start !== null");
  await click("[data-map-mode='end']");
  await mapClick(locations[1]);
  await waitFor("window.ReliefSimSimulationState.getState().gisSelection.end !== null");
  await click("[data-map-mode='block']");
  await mapClick(locations[2]);
  await waitFor("window.ReliefSimSimulationState.getState().gisSelection.blocked.length === 1");
  const expected = await evaluate('window.ReliefSimSimulationState.getState().gisSelection');
  await click("a[href='../simulationSetup/simulation.html']:not(.sidebar a)");
  await waitFor(`location.pathname === '${setupPath}' && (${setupReady})`);
  await waitFor("document.getElementById('mapStatus').textContent.includes('selected route')");
  assert.equal(await read('summaryWarehouse'), `Node ${expected.start}`);
  assert.equal(await read('summaryReceiver'), `Node ${expected.end}`);
  assert.equal(await read('summaryClosures'), '1');
  assert.equal(await value('scenarioDescription'), 'Hypothetical relief routing with one selected road closure.');
  assert.equal(await value('availablePacks'), '56');
  await waitFor("!document.getElementById('mapCredit').hidden");

  for (const [width, height] of [[1920, 1080], [1280, 720], [768, 1024], [430, 932], [375, 812]]) {
    const mobile = width <= 430;
    await viewport(width, height, mobile);
    if (width === 1920) await screenshot('simulation-setup-desktop.png');
    if (width === 375) {
      await click('[data-step="3"]');
      await assertStep(3, 'reviewHeading');
      await click('[data-step="0"]');
      await assertStep(0, 'detailsHeading');
      await screenshot('simulation-setup-mobile.png', true);
    }
  }
  await viewport(1366, 768);
  await call('Network.setBlockedURLs', {urls: ['https://*', new URL('/api/simulate', baseUrl).href]});
  await click('#runSimulation');
  await waitFor("document.getElementById('setupStatus').textContent.startsWith('Preview failed.')");
  assert.equal(await evaluate('location.pathname'), setupPath);
  await call('Network.setBlockedURLs', {urls: ['https://*']});

  const runs = [];
  for (const [strategy, label] of [['priority', 'Highest-need-first'], ['nearest', 'Closest-first']]) {
    await click(`[name=strategy][value="${label}"]`);
    await click('#runSimulation');
    await waitFor(`location.pathname === '${livePath}' && document.getElementById('playbackStatus')?.dataset.mode === 'ready'`, 90000);
    const run = await evaluate('window.ReliefSimSimulationState.getPreviewRun()');
    const python = await fetch(new URL('/api/simulate', baseUrl), {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({start: expected.start, end: expected.end, blocked: expected.blocked,
        stock: 56, fleet: 2, vehicle: 'car', strategy, include_playback: true}),
    });
    assert.equal(python.status, 200);
    assert.deepEqual(run.result, await python.json());
    assert.match(await read('runScenario'), new RegExp(label));
    assert.equal(await read('liveSupply'), '56');
    assert.equal(await evaluate("document.querySelectorAll('#vehicleRows li').length"), 2);
    await click('#playStart');
    await waitFor("document.getElementById('playbackEvents').children.length > 0");
    assert.match(await read('playbackEvents'), /Loading started/);
    if (strategy === 'priority') {
      await waitFor("document.getElementById('vehicleRows').textContent.includes('Outbound')");
      assert.match(await read('playbackEvents'), /Departed/);
      assert.ok(await evaluate("document.getElementById('map').width > 0 && !!document.querySelector('#sceneLabels .vehicle-label')"));
      await screenshot('live-simulation-hotfix.png');
    }
    await click('#playPause');
    assert.equal(await evaluate("document.getElementById('playbackStatus').dataset.mode"), 'paused');
    runs.push({strategy, delivered: run.result.delivered, events: run.result.playback.events.length});
    await click('.setup-link');
    await waitFor(`location.pathname === '${setupPath}' && (${setupReady})`);
  }

  const links = await evaluate("Promise.all([...document.querySelectorAll('.sidebar a')].map(async a => [(await fetch(a.href)).status, a.pathname]))");
  assert.ok(links.every(([status]) => status === 200), JSON.stringify(links));
  return {dashboard, viewports: allWidths, gis: expected, runs, links};
}
