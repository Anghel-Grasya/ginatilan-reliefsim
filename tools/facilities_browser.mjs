import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';

export async function reviewFacilities({call, evaluate, waitFor, pause, baseUrl, out}) {
  const open = path => call('Page.navigate', {url: new URL('/Frontend/' + path, baseUrl).href});
  const click = query => evaluate(`document.querySelector(${JSON.stringify(query)}).click()`);
  const read = id => evaluate(`document.getElementById('${id}').textContent`);
  const set = (id, value, event = 'change') => evaluate(`(() => {
    const el = document.getElementById('${id}');
    el.value = ${JSON.stringify(value)};
    el.dispatchEvent(new Event('${event}', {bubbles: true}));
  })()`);
  const viewport = (width, height) => call('Emulation.setDeviceMetricsOverride',
    {width, height, deviceScaleFactor: 1, mobile: width < 600});
  const shot = async name => {
    await waitFor('window.ReliefSimLiveView?.().frames && !ReliefSimLiveView().moving');
    await pause(420);
    const {data} = await call('Page.captureScreenshot', {format: 'png'});
    writeFileSync(new URL(name + '.png', out), Buffer.from(data, 'base64'));
  };
  const plan = 'ReliefSimSimulationState.getState().gisSelection';
  const run = 'ReliefSimSimulationState.getPreviewRun().result';
  const gisReady = "document.getElementById('gisFit')?.disabled === false";
  const launch = async () => {
    await waitFor("document.getElementById('runGISPlan')?.disabled === false");
    await click('#runGISPlan');
    await waitFor('window.ReliefSimLiveView?.().frames > 0', 60000);
    return evaluate(run);
  };
  await viewport(1536, 960);
  await open('simulationSetup/simulation.html');
  await waitFor("document.getElementById('mapLegend')?.hidden === false");
  await set('scenarioName', 'Ginatilan distribution exercise', 'input');
  await click('[data-step="2"]');
  await set('availablePacks', 300, 'input');
  const fleet = await evaluate('ReliefSimSimulationState.getState().vehicleCount');
  for (let i = 0; i < Math.abs(fleet - 2); i++) await click(fleet < 2 ? '#increaseFleet' : '#decreaseFleet');
  await click('[data-step="3"]');
  await click('.actions a');
  await waitFor(gisReady);
  // Validate the actual 2D mesh elevation. Correct Python paths alone do not
  // detect pavement hidden underneath the municipal fill.
  const {result: prototype} = await call('Runtime.evaluate', {
    expression: "import('/web/scene.js').then(m => m.GISScene.prototype)", awaitPromise: true,
  });
  const {objects} = await call('Runtime.queryObjects', {prototypeObjectId: prototype.objectId});
  const check = await call('Runtime.callFunctionOn', {
    objectId: objects.objectId, returnByValue: true,
    functionDeclaration: function () {
      const scene = this.find(item => item.flatMapDetails);
      const fill = Math.max(...scene.flatMapDetails.children.map(mesh => mesh.position.y));
      return scene.roadLayer.visible && scene.roadLayer.children.every(mesh => {
        mesh.geometry.computeBoundingBox();
        return mesh.geometry.boundingBox.min.y > fill;
      });
    }.toString(),
  });
  assert.equal(check.result.value, true);
  await click('[data-map-mode="facility"][aria-pressed="true"]');
  const school = await evaluate("document.querySelector('#gisPlace optgroup[label^=\"School\"] option').value");
  await set('gisPlace', school);
  assert.match(await read('placeDetail'), /School building.*Planning candidate/);
  assert.equal(await evaluate('document.getElementById("facilityPlan").hidden'), false);
  await click('#gisFocus');
  await pause(650);
  const gis = await call('Page.captureScreenshot', {format:'jpeg',quality:92});
  writeFileSync(new URL('school-choice.jpg', out), Buffer.from(gis.data,'base64'));
  await set('gisPlace', 958711903);
  assert.match(await read('placeDetail'), /Inspection only/);
  assert.ok(await evaluate('document.getElementById("facilityPlan").hidden'));
  await set('gisPlace', 958713846);
  assert.match(await read('placeDetail'), /node 4374/);
  await click('#gisFocus');
  await pause(550);
  const {data} = await call('Page.captureScreenshot', {format: 'png'});
  writeFileSync(new URL('gis.png', out), Buffer.from(data, 'base64'));
  await click('#addDepot');
  for (const way of [1105810646,1106487239]) {
    await set('gisPlace', way);
    await set('facilityDemand', 100, 'input');
    await click('#facilityPlan button[type=submit]');
  }
  const saved = await evaluate(plan);
  assert.deepEqual([saved.start,...saved.destinations.map(d => d.node)], [4374,4764,1341]);
  await call('Page.reload');
  await waitFor(gisReady);
  assert.deepEqual(await evaluate(plan), saved);
  const result = await launch();
  assert.deepEqual([result.delivered,result.unmet,result.fleet], [200,0,2]);
  const view = () => evaluate('ReliefSimLiveView()');
  const sites = (await view()).sites;
  assert.deepEqual(sites.map(s => s.node), [4374,4764,1341]);
  assert.ok(Math.abs(sites[0].point[1] - 9.5701197) < 1e-8);
  assert.ok(Math.abs(sites[1].point[0] - 123.31649615) < 1e-8);
  await shot('overview');
  await click('#focusDepot');
  assert.match(await read('featurePlan'), /Node 4374.*300 packs/);
  assert.match(await read('featureSource'), /Mapped depot.*958713846/);
  assert.match(await read('featurePlan'), /31\.0 m/);
  await shot('depot');
  await click('#returnFeature');
  await waitFor("ReliefSimLiveView().view === 'overview' && !ReliefSimLiveView().moving");
  await set('focusSite', 1341);
  await click('#focusReceiver');
  assert.match(await read('featurePlan'), /100 packs requested.*Reachable/);
  await shot('receiver');
  assert.match(await read('featureSource'), /Mapped receiver.*1106487239/);
  await click('#viewFollow');
  await click('#playStart');
  await waitFor("ReliefSimLiveView().vehicles.some(v => v.status === 'Loading')");
  await waitFor("ReliefSimLiveView().vehicles[0].status === 'Outbound'");
  await pause(1300);
  await click('#playPause');
  await shot('follow');
  const v1Fuel = await read('vehicleFuel');
  await set('followVehicle', 2);
  await waitFor('ReliefSimLiveView().followed === 2 && !ReliefSimLiveView().moving');
  assert.ok((await view()).vehicles.every(v => v.position[1] >= v.road && v.position[1]-v.road < 3));
  assert.match(await read('locatedVehicle'), /V2/);
  assert.equal((await view()).selected,2);
  assert.deepEqual((await view()).sites,sites);
  assert.match(await evaluate('document.querySelector("#vehicleRows [aria-current=true]").textContent'),/^V2/);
  assert.match(await evaluate('document.querySelector(".vehicle-label.show-phase").textContent'),/^V2/);
  const fuel = await read('vehicleFuel');
  await set('followVehicle', 1);
  assert.equal(await read('vehicleFuel'),v1Fuel);
  await set('followVehicle', 2);
  assert.equal(await read('vehicleFuel'),fuel);
  assert.ok(parseFloat(await read('navDriven')) > 0);
  await click('#focusReceiver');
  await shot('mission');
  await viewport(390,844);
  await click('#returnFeature');
  await waitFor('ReliefSimLiveView().followed === 2 && !ReliefSimLiveView().moving');
  await shot('mobile');
  assert.equal(await evaluate('document.documentElement.scrollWidth'),390);
  assert.deepEqual(await evaluate(run),result);
  await viewport(1366,768);
  await set('playSpeed',10);
  await click('#playPause');
  await waitFor("ReliefSimLiveView().vehicles.some(v => v.status === 'Unloading')");
  await waitFor("ReliefSimLiveView().vehicles.some(v => v.status === 'Returning')");
  await waitFor("document.getElementById('playbackStatus').dataset.mode === 'finished'",60000);
  assert.equal(await read('liveDelivered'),'200');
  assert.equal(await read('liveDemand'),'0');
  assert.equal(Number(await read('liveTrips')),result.trips);
  await click('#summaryPanel a');
  await waitFor("document.getElementById('centerTable')?.textContent.includes('Malatbo')");
  assert.deepEqual(await evaluate(run),result);
  console.log('Setup, GIS, mapped stops, Python, Live V1/V2 and Results passed', sites);
  await viewport(1536,960);
  const example = async (demand, blocked, start = 3215) => {
    await evaluate(`ReliefSimSimulationState.updateScenario({vehicleCount:1,availablePacks:${demand},
      terrainModel:true,vehicleType:'truck',gisSelection:{graphId:${JSON.stringify(saved.graphId)},
      start:${start}, destinations:[{node:2924,demand:${demand}}],blocked:${JSON.stringify(blocked)}}})`);
    await open('GIS/gis.html');
    await waitFor(gisReady);
    return launch();
  };
  const detour = await example(100,[4654]);
  assert.equal(detour.destinations[0].distance_m,15190.72);
  await shot('closure');
  await example(100,[],3592);
  await click('#focusDepot');
  await shot('planning');
  assert.match(await read('featurePlan'), /Illustrative warehouse/);
  const infeasible = await example(2000,[]);
  assert.equal(infeasible.travel.fuel_feasible,false);
  assert.match(await read('fuelFeasibilityWarning'), /NOT FUEL-FEASIBLE/);
  assert.ok(await evaluate('document.getElementById("fuelFeasibilityWarning").offsetHeight > 0'));
  console.log('Detour and fuel warning passed');
  // Build a new plan from the picker. An unnamed school needs to resolve
  // to the same way and access point after the Python round trip.
  await evaluate('ReliefSimSimulationState.updateScenario({gisSelection:null, availablePacks:100})');
  await open('GIS/gis.html');
  await waitFor(gisReady);
  await set('gisPlace', 958713846);
  await click('#addDepot');
  await set('gisPlace', school);
  await set('facilityDemand', 50, 'input');
  await click('#facilityPlan button[type=submit]');
  const receiver = await evaluate(plan + '.destinations[0]');
  assert.equal(receiver.wayId, Number(school));
  const trial = await launch();
  assert.equal(trial.destinations[0].node,receiver.node);
  await click('#focusReceiver');
  assert.match(await read('featureSource'), new RegExp('Mapped receiver.*' + school));
  await shot('mapped-school');
  console.log('School receiver', receiver);
}
