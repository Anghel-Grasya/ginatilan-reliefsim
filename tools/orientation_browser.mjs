import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

export async function reviewOrientation({call, evaluate, waitFor, pause, baseUrl, out}) {
  const before = process.argv.includes('--before');
  const click = selector => evaluate(`document.querySelector('${selector}').click()`);
  const viewport = async (width = 1440, height = 900) => {
    await call('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: width < 600});
    await waitFor(`innerWidth === ${width}`);
    await pause(400);
    assert.equal(await evaluate('document.documentElement.scrollWidth'), width);
  };
  const shot = async name => {
    await pause(450);
    const {data} = await call('Page.captureScreenshot', {format: 'png'});
    writeFileSync(new URL((before ? 'before-' : '') + name + '.png', out), Buffer.from(data, 'base64'));
  };
  await viewport();
  await call('Page.navigate', {url: new URL('/Frontend/simulationSetup/simulation.html', baseUrl).href});
  await waitFor("document.getElementById('mapLegend')?.hidden === false");
  await evaluate(`ReliefSimSimulationState.updateScenario({scenarioName:'Upland delivery',vehicleCount:2,availablePacks:300})`);
  await click('[data-step="3"]');
  await click('.actions a');
  await waitFor("document.getElementById('gisFit')?.disabled === false");
  await click('#loadGisExample');
  await waitFor("!document.getElementById('runGISPlan').disabled");
  const read = id => evaluate(`document.getElementById('${id}').textContent`);
  const change = (id, value) => evaluate(`(() => {
    const select = document.getElementById('${id}');
    select.value = '${value}';
    select.dispatchEvent(new Event('change'));
  })()`);
  if (!before) {
    const plan = await evaluate('JSON.stringify(ReliefSimSimulationState.getState().gisSelection)');
    await click('#gisBoundaries');
    await shot('gis');
    assert.equal(await evaluate("document.querySelectorAll('.area-label').length"), 14);
    await change('gisPlace', 958713846);
    await click('#gisFocus');
    await waitFor("ReliefSimGISIntegration.viewState().zoom === 16");
    await click('#gisSatelliteView');
    await waitFor("ReliefSimGISIntegration.viewState().imagery");
    await click('.landmark-label:not([hidden])');
    assert.match(await read('placeDetail'), /OSM way/);
    await shot('landmark');
    await click('#gisFit');
    await click('#gisRoadView');
    await evaluate("document.getElementById('placesPanel').open = false");
    assert.equal(await evaluate('JSON.stringify(ReliefSimSimulationState.getState().gisSelection)'), plan);
    await click('#gisRoutePanel .panel-fold');
  } else await shot('gis');
  await viewport(390,844);
  await shot('gis-mobile');
  await viewport();
  await click('#runGISPlan');
  await waitFor('window.ReliefSimLiveView && ReliefSimLiveView().frames > 0', 60000);
  const hash = createHash('sha256').update(await evaluate('JSON.stringify(ReliefSimSimulationState.getPreviewRun().result)')).digest('hex');
  console.log('Python response', hash, await evaluate('ReliefSimLiveView()'));
  await shot('overview');
  if (!before) await inspectLandscape(call);
  if (!before) {
    assert.equal(await read('areaName'), 'Brgy. Palanas');
    assert.equal(await evaluate('document.querySelectorAll(".simulation-area canvas").length'), 1);
    const frames = await evaluate('ReliefSimLiveView().frames');
    await pause(700);
    assert.equal(await evaluate('ReliefSimLiveView().frames'), frames);
    console.log('Idle frames 0');
    await viewport(1366, 768);
    await shot('laptop');
  }
  await viewport(390,844);
  await shot('overview-mobile');
  if (!before) {
    await click('#locationPanel summary');
    await shot('location-mobile');
    await click('#miniPanel summary');
    await shot('mini-mobile');
  }
  await viewport();
  await click('#viewFollow');
  await click('#playStart');
  await waitFor("ReliefSimLiveView().vehicles[0].status === 'Outbound'");
  await pause(1800);
  await click('#playPause');
  await shot('follow');
  if (!before) {
    const start = await read('coordinates');
    const dot = () => evaluate("document.querySelector('#miniMap > circle').getAttribute('transform')");
    const initialDot = await dot();
    await change('playSpeed', 5);
    await click('#playPause');
    await waitFor("document.getElementById('areaName').textContent !== 'Brgy. Palanas'");
    await click('#playPause');
    console.log('Crossing', await read('areaName'), await read('coordinates'));
    assert.notEqual(await read('coordinates'), start);
    assert.notEqual(await dot(), initialDot);
    assert.match(await read('legStatus'), /Outbound.*Connected example receiver/);
    await shot('crossing');
    await viewport(390, 844);
    await shot('follow-mobile');
    await viewport();
    await change('followVehicle', 2);
    assert.equal(await read('areaName'), 'Brgy. Palanas');
    assert.equal(await evaluate('ReliefSimLiveView().followed'), 2);
    const spare = await evaluate("ReliefSimLiveView().vehicles.find(v => v.id === 2)");
    assert.equal(spare.status, 'Available');
    assert.equal(parseFloat(await read('navDriven')), 0);
    assert.equal(parseFloat(await read('navSpeed')), 0);
    assert.equal(await evaluate("ReliefSimSimulationState.getPreviewRun().result.playback.events.some(e => e.vehicle===2 && e.type==='DEPART')"), false);
    await change('followVehicle', 1);
    await call('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
    for (const button of ['focusReceiver','focusDepot','locateVehicle']) {
      await click('#' + button);
      assert.equal(await evaluate('ReliefSimLiveView().moving'), false);
      assert.equal(await evaluate('ReliefSimLiveView().view'), 'free');
    }
    await shot('located');
    await click('#layersPanel summary');
    await change('landmarkFocus', 958713846);
    await waitFor("document.querySelector('.landmark-label.place-selected:not([hidden])')");
    assert.equal(await evaluate("document.querySelector('.place-selected').textContent"), 'Bulwagang Pambayan ng Ginatilan');
    await shot('town');
    await click('#viewOverview');
    await change('playSpeed', 10);
    await click('#playPause');
    await waitFor("document.getElementById('legStatus').textContent.includes('Returning')");
    assert.match(await read('legStatus'), /Returning.*Connected example depot/);
    await waitFor("document.getElementById('playbackStatus').dataset.mode === 'finished'");
    assert.equal(await read('areaName'), 'Brgy. Palanas');
    assert.equal(await read('liveDelivered'), '100');
    await click('#playReset');
    assert.match(await read('coordinates'), /9.55271.*123.31686/);
  }
  await click('.sidebar a[href="/Frontend/results.html"]');
  await waitFor("document.getElementById('resultContent')?.hidden === false");
  assert.match(await evaluate("document.getElementById('centerTable').textContent"), /Connected example receiver/);
}

// Inspect the actual Live scene through Chrome without a production debug hook.
export async function inspectLandscape(call) {
  const {result} = await call('Runtime.evaluate', {
    expression: "import('/web/scene.js').then(m => m.GISScene.prototype)", awaitPromise: true,
  });
  const {objects} = await call('Runtime.queryObjects', {prototypeObjectId: result.objectId});
  const check = await call('Runtime.callFunctionOn', {
    objectId: objects.objectId, returnByValue: true,
    functionDeclaration: function () {
      const scene = this.find(item => item.treeSites);
      const {treeSites, buildingBounds, points, world} = scene;
      let conflicts = 0, maxError = 0;
      for (const [x, , z] of treeSites) {
        for (const {min, max} of buildingBounds) {
          if (x > min.x - 7 && x < max.x + 7 && z > min.z - 7 && z < max.z + 7) conflicts++;
        }
        for (const [a, b] of world.edges) {
          const [u, , v] = points[a], dx = points[b][0] - u, dz = points[b][2] - v;
          const t = Math.min(1, Math.max(0, ((x-u)*dx + (z-v)*dz) / (dx*dx + dz*dz || 1)));
          if ((x-u-dx*t)**2 + (z-v-dz*t)**2 < 18**2) conflicts++;
        }
      }
      const degree = points.map(() => 0);
      for (const [a,b] of world.edges) { degree[a]++; degree[b]++; }
      const junctions = points.filter((_, i) => degree[i] >= 3);
      const uncovered = new Set(junctions);
      for (const mesh of scene.roadLayer.children.filter(m => m.name)) {
        const p = mesh.geometry.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const error = Math.abs(p.getY(i) - scene.roadSurface(p.getX(i), p.getZ(i)));
          maxError = Math.max(maxError, error);
        }
        for (let i = 0; i < p.count && uncovered.size; i += 3) {
          const a = p.getX(i), b = p.getZ(i);
          const u = p.getX(i+1) - a, v = p.getZ(i+1) - b;
          const s = p.getX(i+2) - a, t = p.getZ(i+2) - b;
          const det = u*t - v*s;
          if (Math.abs(det) < 1e-6) continue;
          for (const point of uncovered) {
            const x = point[0]-a, z = point[2]-b;
            const m = (x*t-z*s)/det, n = (z*u-x*v)/det;
            if (m >= -1e-4 && n >= -1e-4 && m+n <= 1.0001) uncovered.delete(point);
          }
        }
      }
      // Probe the full footprint perimeter more densely than the builder's 4 m spacing.
      let minEmbed = Infinity, samples = 0;
      for (const [index, ring] of scene.buildingFootprints.entries()) {
        for (let i = 1; i < ring.length; i++) {
          const [x,,z] = ring[i-1], dx = ring[i][0] - x, dz = ring[i][2] - z;
          const n = Math.max(1, Math.ceil(Math.hypot(dx, dz)));
          for (let k = 0; k < n; k++) {
            const ground = scene.sampleLocal(x + k * dx / n, z + k * dz / n);
            minEmbed = Math.min(minEmbed, ground - buildingBounds[index].min.y);
            samples++;
          }
        }
      }
      const {width, height, dx, dz} = scene.grid;
      return {width, height, dx, dz, minEmbed, samples, triangles: scene.terrainMesh.geometry.index.count / 3,
        trees: treeSites.length, buildings: buildingBounds.length, conflicts, maxError,
        junctions: junctions.length, uncovered: uncovered.size};
    }.toString(),
  });
  if (check.exceptionDetails) throw new Error(check.exceptionDetails.exception.description);
  const metrics = check.result.value;
  console.log('Landscape', metrics);
  assert.equal(metrics.buildings, 286);
  assert.ok(metrics.trees > 100 && metrics.junctions > 0 && metrics.maxError < .001);
  assert.equal(metrics.uncovered, 0);
  assert.equal(metrics.conflicts, 0);
  assert.ok(metrics.samples > 0 && metrics.minEmbed >= 0);
  assert.equal(metrics.triangles, 2 * (metrics.width - 1) * (metrics.height - 1));
  return metrics;
}
