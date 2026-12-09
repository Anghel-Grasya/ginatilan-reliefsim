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
  const panels = ['scenarioDetails', 'reliefResources', 'deliveryStrategy', 'reviewSetup'];
  const headings = ['detailsHeading', 'resourcesHeading', 'strategyHeading', 'reviewHeading'];
  const wizardShots = ['scenario-details', 'resources-and-vehicles', 'delivery-strategy', 'review-and-start'];
  const activeStep = () => evaluate("document.querySelector('[aria-current=step]').dataset.step");
  const progress = () => evaluate("[...document.querySelectorAll('[data-step]')].map(button => button.dataset.status)");
  const missingClosures = 'No roads blocked yet. Select road closures in GIS Road Network.';
  const assertStep = async (step, focused = true) => {
    assert.equal(await activeStep(), String(step));
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.wizard-step')].filter(panel => panel.getClientRects().length).map(panel => panel.id)"), [panels[step]]);
    if (focused) assert.equal(await evaluate('document.activeElement.id'), headings[step]);
  };
  const selectStep = async step => {
    await click(`[data-step="${step}"]`);
    await assertStep(step);
  };
  const reviewValue = key => evaluate(`document.querySelector('#reviewSetup [data-summary="${key}"]').textContent`);

  async function viewport(width, height, mobile = false) {
    await call('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile});
    await waitFor(`window.innerWidth === ${width}`);
    const dimensions = await evaluate(`({width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth,
      mapWidth: document.getElementById('routeMap').clientWidth,
      mapHeight: document.getElementById('routeMap').clientHeight})`);
    assert.equal(dimensions.width, dimensions.scrollWidth);
    assert.ok(dimensions.mapWidth >= 215 && dimensions.mapHeight >= 190);
    assert.ok(dimensions.mapHeight <= 272);
    assert.ok(await evaluate(`(() => {
      const wizard = document.querySelector('.wizard').getBoundingClientRect();
      const preview = document.querySelector('.preview').getBoundingClientRect();
      return ${width <= 800 ? 'preview.top >= wizard.bottom' : 'preview.left >= wizard.right'};
    })()`));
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
  await assertStep(0, false);
  assert.deepEqual(await progress(), ['active', 'upcoming', 'upcoming', 'upcoming']);
  assert.equal(await read('conditionHelp'), missingClosures);
  assert.ok(await evaluate("document.getElementById('previousStep').hidden && !document.getElementById('nextStep').hidden"));
  await selectStep(3);
  assert.deepEqual(await progress(), ['upcoming', 'upcoming', 'upcoming', 'active']);
  assert.equal(await read('reviewClosureHelp'), missingClosures);
  assert.ok(await evaluate("!document.getElementById('reviewClosureHelp').hidden"));
  assert.match(await evaluate("document.querySelector('.review-note').textContent"), /800 packs.*illustrative locations/);
  await click('#runSimulation');
  assert.match(await read('setupStatus'), /Choose distinct warehouse and receiving points/);
  await selectStep(0);
  await set('scenarioName', ' ');
  await click('#nextStep');
  await assertStep(0, false);
  assert.equal(await evaluate('document.activeElement.id'), 'scenarioName');
  assert.match(await read('scenarioNameError'), /Enter a scenario name/);
  await set('scenarioName', 'Ginatilan road interruption');
  await set('scenarioDescription', 'Hypothetical relief routing with one selected road closure.');
  await click("[name=roadCondition][value='Under Clearing']");
  assert.equal(await read('summaryCondition'), 'Under Clearing');
  assert.notEqual(await read('conditionHelp'), missingClosures);
  await call('Page.bringToFront');
  await evaluate("document.querySelector('[data-step=\"1\"]').focus()");
  assert.equal(await evaluate('document.activeElement.dataset.step'), '1');
  const enter = {key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13};
  await call('Input.dispatchKeyEvent', {type: 'keyDown', ...enter, text: '\r', unmodifiedText: '\r'});
  await call('Input.dispatchKeyEvent', {type: 'keyUp', ...enter});
  await waitFor("document.querySelector('[aria-current=step]').dataset.step === '1'");
  await assertStep(1);
  assert.deepEqual(await progress(), ['upcoming', 'active', 'upcoming', 'upcoming']);
  await click('#previousStep');
  await assertStep(0);
  await click('#nextStep');
  await assertStep(1);
  assert.deepEqual(await progress(), ['completed', 'active', 'upcoming', 'upcoming']);
  await set('availablePacks', '-1');
  await click('#nextStep');
  await assertStep(1, false);
  assert.equal(await evaluate('document.activeElement.id'), 'availablePacks');
  assert.match(await read('availablePacksError'), /whole number from 0 to 100,000/);
  assert.equal(await read('summaryPacks'), 'Enter 0–100,000');
  await selectStep(3);
  await click('#runSimulation');
  await assertStep(1, false);
  assert.equal(await value('availablePacks'), '-1');
  await set('availablePacks', '0');
  assert.equal(await read('summaryPacks'), '0 packs');
  await set('availablePacks', '56');
  assert.equal(await read('summaryPacks'), '56 packs');
  await click('[name=vehicleType][value=Motorcycle]');
  assert.match(await read('summaryFleet'), /2 × Motorcycle · 10 packs each/);
  assert.equal(await read('fleetCapacity'), '20 packs per dispatch wave');
  await click('[name=vehicleType][value=Car]');
  assert.match(await read('summaryFleet'), /2 × Car · 30 packs each/);
  await click('#increaseFleet');
  assert.match(await read('summaryFleet'), /3 × Car/);
  assert.equal(await read('fleetCapacity'), '90 packs per dispatch wave');
  await click('#decreaseFleet');
  assert.match(await read('summaryFleet'), /2 × Car/);
  const limits = await evaluate(`(() => {
    const add = document.getElementById('increaseFleet');
    const remove = document.getElementById('decreaseFleet');
    const quantity = document.getElementById('fleetQuantity');
    for (let i = 0; i < 10; i++) add.click();
    const upper = [quantity.value, add.disabled];
    for (let i = 0; i < 11; i++) remove.click();
    const lower = [quantity.value, remove.disabled];
    add.click();
    return {upper, lower, final: quantity.value};
  })()`);
  assert.deepEqual(limits, {upper: ['10', true], lower: ['1', true], final: '2'});
  await click('#nextStep');
  await assertStep(2);
  assert.match(await read('strategyHelp'), /who gets supplies first.*Python calculates the road routes/);
  await click("[name=strategy][value='Highest-need-first']");
  assert.equal(await read('summaryStrategy'), 'Highest-unmet-need-first');
  assert.equal(await read('summaryCondition'), 'Under Clearing');

  await click('#nextStep');
  await assertStep(3);
  assert.deepEqual(await progress(), ['completed', 'completed', 'completed', 'active']);
  await selectStep(1);
  await click('#increaseFleet');
  await selectStep(3);
  assert.deepEqual(await progress(), ['completed', 'upcoming', 'completed', 'active']);
  assert.equal(await reviewValue('fleet'), '3 × Car · 30 packs each');
  await selectStep(1);
  await click('#decreaseFleet');
  await click('#nextStep');
  await assertStep(2);
  await click('#nextStep');
  await assertStep(3);
  await click('#previousStep');
  await assertStep(2);
  assert.equal(await evaluate("document.querySelector('[name=strategy]:checked').value"), 'Highest-need-first');
  await click('#nextStep');
  await assertStep(3);
  assert.deepEqual(await Promise.all(['name', 'condition', 'packs', 'fleet', 'strategy'].map(reviewValue)), [
    'Ginatilan road interruption', 'Under Clearing', '56 packs', '2 × Car · 30 packs each', 'Highest-unmet-need-first',
  ]);
  assert.match(await read('saveSetupHelp'), /settings in this browser/);
  assert.match(await read('gisActionHelp'), /locations and road closures/);
  assert.match(await read('runPreviewHelp'), /Run Python/);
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
  assert.equal(await read('summaryWarehouse'), 'Selected in GIS');
  assert.equal(await read('summaryReceiver'), 'Selected in GIS');
  assert.equal(await evaluate("document.querySelector('.summary [data-node=warehouse]').textContent"), `Road node ${expected.start}`);
  assert.equal(await evaluate("document.querySelector('.summary [data-node=receiver]').textContent"), `Road node ${expected.end}`);
  assert.equal(await read('summaryClosures'), '1');
  assert.equal(await value('scenarioDescription'), 'Hypothetical relief routing with one selected road closure.');
  assert.equal(await value('availablePacks'), '56');
  await waitFor("!document.getElementById('mapCredit').hidden");
  assert.match(await read('mapCredit'), /ESA WorldCover.*CC BY 4.0/);
  assert.match(await read('mapSources'), /OpenStreetMap contributors.*geoBoundaries/);
  await click("[name=roadCondition][value='Interrupted']");
  assert.equal(await read('summaryCondition'), 'Interrupted');
  assert.notEqual(await read('conditionHelp'), missingClosures);

  await viewport(1440, 900);
  for (const [step, name] of wizardShots.entries()) {
    await selectStep(step);
    await screenshot(`wizard-step-${step + 1}-${name}.png`);
  }
  assert.deepEqual(await Promise.all(['warehouse', 'receiver', 'selectedClosures'].map(reviewValue)), [
    'Selected in GIS', 'Selected in GIS', `Link ${expected.blocked[0]}`,
  ]);
  assert.equal(await evaluate("document.querySelector('#reviewSetup [data-node=warehouse]').textContent"), `Road node ${expected.start}`);
  assert.equal(await evaluate("document.querySelector('#reviewSetup [data-node=receiver]').textContent"), `Road node ${expected.end}`);
  assert.ok(await evaluate("document.getElementById('reviewClosureHelp').hidden"));
  assert.ok(await evaluate("document.getElementById('reviewGISHelp').hidden"));

  for (const [width, height] of [[1920, 1080], [1280, 720], [768, 1024], [430, 932], [375, 812]]) {
    const mobile = width <= 430;
    await viewport(width, height, mobile);
    if (width === 1920) await screenshot('simulation-setup-desktop.png');
    if (width === 375) {
      for (const step of [1, 2, 3, 0]) await selectStep(step);
      await screenshot('simulation-setup-mobile.png', true);
    }
  }
  await viewport(1366, 768);
  await selectStep(3);
  await call('Network.setBlockedURLs', {urls: ['https://*', new URL('/api/simulate', baseUrl).href]});
  await click('#runSimulation');
  await waitFor("document.getElementById('setupStatus').textContent.startsWith('Preview failed.')");
  assert.equal(await evaluate('location.pathname'), setupPath);
  await call('Network.setBlockedURLs', {urls: ['https://*']});

  const runs = [];
  for (const [strategy, label] of [['priority', 'Highest-need-first'], ['nearest', 'Closest-first']]) {
    await selectStep(2);
    await click(`[name=strategy][value="${label}"]`);
    await click('#nextStep');
    await assertStep(3);
    await click('#runSimulation');
    await waitFor(`location.pathname === '${livePath}' && document.getElementById('playbackStatus')?.dataset.mode === 'ready'`, 90000);
    const run = await evaluate('window.ReliefSimSimulationState.getPreviewRun()');
    const python = await fetch(new URL('/api/simulate', baseUrl), {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({start: expected.start, end: expected.end, blocked: expected.blocked,
        stock: 56, demand: 800, fleet: 2, vehicle: 'car', strategy, include_playback: true}),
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
  return {dashboard, wizardSteps: panels, viewports: allWidths, gis: expected, runs, links};
}
