import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';

const setupPath = '/Frontend/simulationSetup/simulation.html';
const gisPath = '/Frontend/GIS/gis.html';
const livePath = '/Frontend/Live%20Simulation/live-simulation.html';
const resultsPath = '/Frontend/results.html';

export async function reviewVehicleCatalog({call, evaluate, waitFor, baseUrl, out}) {
  const read = id => evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`);
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const set = (selector, value) => evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event('input', {bubbles: true}));
  })()`);
  const ready = (path, condition) => waitFor(`location.pathname === ${JSON.stringify(path)}
    && document.readyState === 'complete' && (${condition})`, 60000);
  const viewport = async (width, height, mobile) => {
    await call('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile});
    await waitFor(`window.innerWidth === ${width}`);
    if (mobile) {
      await waitFor("document.getElementById('sidebar').inert && document.getElementById('sidebar').getBoundingClientRect().right <= 1");
    }
    assert.ok(await evaluate('document.documentElement.clientWidth === document.documentElement.scrollWidth'));
  };
  const shot = async filename => {
    const {data} = await call('Page.captureScreenshot', {format: 'png'});
    writeFileSync(new URL(filename, out), Buffer.from(data, 'base64'));
  };
  const select = (category, vehicle) => click(`.vehicle-category[data-category="${category}"]`)
    .then(() => click(`[name=vehicleType][value="${vehicle}"]`));
  const stored = () => evaluate('ReliefSimSimulationState.getState()');
  const setupReady = "document.getElementById('mapLegend')?.hidden === false";
  const openSetup = async () => {
    await call('Page.navigate', {url: new URL(setupPath, baseUrl).href});
    await ready(setupPath, setupReady);
    await click('[data-step="1"]');
  };
  const openGIS = async () => {
    await click('[data-step="3"]');
    await click('.actions a');
    await ready(gisPath, "document.getElementById('gisFit')?.disabled === false");
  };
  const runGIS = async () => {
    await waitFor("document.getElementById('runGISPlan')?.disabled === false");
    await click('#runGISPlan');
    await ready(livePath, "document.getElementById('playbackStatus')?.dataset.mode === 'ready'");
    return evaluate('ReliefSimSimulationState.getPreviewRun().result');
  };
  const specs = async (name, capacity) => {
    assert.equal(await read('selectedVehicleName'), name);
    assert.equal(await read('derivedPacks'), String(capacity));
  };

  await openSetup();
  await evaluate(`localStorage.setItem('ginatilan-reliefsim.simulation-state', JSON.stringify({
    schemaVersion: 2, scenarioName: 'Saved truck plan', vehicleType: 'Truck', vehicleCount: 2,
    capacityPerVehicle: 100, availablePacks: 100, packKg: 10, terrainModel: false, roadCondition: 'Normal'
  }))`);
  await openSetup();
  assert.equal((await stored()).scenarioName, 'Saved truck plan');
  await specs('Truck', 100);

  await select('truck', 'Elf_van');
  await specs('Isuzu Elf Closed Van', 140);
  await select('car', 'Vios');
  await specs('Toyota Vios', 20);
  await select('car', 'Custom_car');
  await set('#packKg', 0.3);
  await click('#editSelectedVehicle');
  await set('#vehiclePayload', 2.1);
  await click('#vehicleSave');
  await specs('Custom Car', 7);
  await select('motorcycle', 'Motorcycle');
  await specs('Motorcycle', 10);
  await select('motorcycle', 'Custom_motorcycle');
  await specs('Custom Motorcycle', 333);
  await select('truck', 'Elf_van');
  await set('#packKg', 10);
  await openGIS();
  await click('#loadGisExample');
  assert.match(await read('gisScenarioFleet'), /2 × Isuzu Elf Closed Van · 140 packs each/);
  const flat = await runGIS();
  const firstDepart = flat.playback.events.find(event => event.type === 'DEPART');
  const firstArrive = flat.playback.events.find(event => event.type === 'ARRIVE');
  const km = flat.destinations[0].distance_m / 1000;
  assert.deepEqual([flat.vehicle, flat.delivered, flat.trips], ['elf_van', 100, 1]);
  assert.ok(Math.abs(firstArrive.minute - firstDepart.minute - km / 40 * 60) < 1e-8);
  assert.ok(Math.abs(flat.delivery_completed_min - (7 + km / 40 * 60)) < 0.005);
  assert.equal(flat.travel, undefined);
  assert.equal(await read('fleet'), '2 × Isuzu Elf Closed Van');

  await openSetup();
  await select('truck', 'Truck');
  await click('#editSelectedVehicle');
  await click('#vehicleSave');
  assert.equal(await evaluate('ReliefSimSimulationState.getVehicleProfile().custom'), false);
  await set('#packKg', 12.5);
  await click('#editSelectedVehicle');
  await set('#vehicleName', '  ');
  await set('#vehiclePayload', 1);
  await set('#vehicleSpeed', 151);
  await set('#vehicleFuel', 0);
  await click('#vehicleSave');
  assert.equal(await evaluate('document.querySelectorAll("#vehicleDialog [aria-invalid=true]").length'), 4);
  assert.match(await read('vehiclePayloadError'), /at least one pack/);
  assert.equal(await evaluate('ReliefSimSimulationState.getVehicleProfile().custom'), false);
  await set('#vehicleName', 'Field Truck');
  await set('#vehiclePayload', 1030);
  await set('#vehicleSpeed', 32);
  await set('#vehicleFuel', 18);
  await click('#vehicleSave');
  assert.equal(await evaluate('document.getElementById("vehicleDialog").open'), false);
  await set('#availablePacks', 400);
  await specs('Field Truck', 82);
  assert.equal(await read('derivedFleet'), '164');
  assert.equal(await read('derivedWaves'), '3');
  await viewport(1440, 900, false);
  await evaluate("document.querySelector('.vehicle-picker').scrollIntoView({block: 'center'})");
  await shot('vehicle-catalog-desktop.png');
  await viewport(390, 844, true);
  await evaluate("document.querySelector('.vehicle-picker').scrollIntoView({block: 'center'})");
  assert.ok(await evaluate(`[...document.querySelectorAll('.vehicle-category, .vehicle-card:not([hidden]) label, #editSelectedVehicle')]
    .every(element => {
      const {left, right, width} = element.getBoundingClientRect();
      return left >= 0 && right <= window.innerWidth && width > 0;
    })`));
  await shot('vehicle-catalog-mobile.png');
  await viewport(1440, 900, false);
  await openSetup();
  const saved = await stored();
  assert.equal(saved.vehicleType, 'Truck');
  const truck = saved.vehicles.find(item => item.id === saved.vehicleType);
  assert.deepEqual([truck.payloadKg, truck.speedKph, truck.fuelLPer100Km], [1030, 32, 18]);
  assert.equal(saved.vehicles.find(item => item.id === 'Custom_car').payloadKg, 2.1);
  await specs('Field Truck', 82);
  await set('#availablePacks', 100);
  await click('[data-step="2"]');
  await set('#travelModel', 'terrain');
  await openGIS();
  assert.match(await read('gisScenarioFleet'), /2 × Field Truck · 82 packs each/);

  const terrain = await runGIS();
  const profile = terrain.vehicle_profiles.custom_truck;
  assert.deepEqual([terrain.vehicle, terrain.delivered, terrain.trips, terrain.pack_kg],
    ['custom_truck', 100, 2, 12.5]);
  assert.deepEqual([profile.payload_kg, profile.capacity_packs, profile.base_speed_kph, profile.fuel_l_per_100km],
    [1030, 82, 32, 18]);
  assert.deepEqual(terrain.trip_stats.map(stats => stats.cargo_kg), [1025, 225]);
  assert.ok(terrain.travel.average_speed_kph > 0 && terrain.travel.average_speed_kph < 32);
  assert.ok(terrain.travel.fuel_l > 0);
  assert.equal(await read('fleet'), '2 × Field Truck');
  assert.match(await read('vehicleRows'), /V1 · Field Truck/);
  const scene = await evaluate('ReliefSimLiveView()');
  assert.ok(scene.terrain && scene.imagery);
  assert.deepEqual(scene.vehicles.map(vehicle => vehicle.wheels), [4, 4]);
  await viewport(390, 844, true);
  await viewport(1440, 900, false);
  await shot('vehicle-catalog-live-3d.png');

  await evaluate(`(() => {
    const speed = document.getElementById('playSpeed');
    speed.value = '10';
    speed.dispatchEvent(new Event('change'));
  })()`);
  await click('#playStart');
  await waitFor("ReliefSimLiveView().vehicles[0].status === 'Outbound'");
  const position = await evaluate('ReliefSimLiveView().vehicles[0].position');
  const clock = await read('simClock');
  await waitFor(`document.getElementById('simClock').textContent !== ${JSON.stringify(clock)}
    && ReliefSimLiveView().vehicles[0].position.some((v, i) => v !== ${JSON.stringify(position)}[i])`);
  await click('#playPause');
  await waitFor("document.querySelector('#playPause[aria-label=Resume] svg')");
  await click('#playPause');
  await waitFor("document.getElementById('playbackStatus')?.dataset.mode === 'finished'", 120000);
  assert.equal(await read('liveDelivered'), '100');
  assert.equal(await read('liveFuelUsed'), terrain.travel.fuel_l.toFixed(2) + ' L');
  assert.equal(await read('liveAverageSpeed'), terrain.travel.average_speed_kph.toFixed(1) + ' km/h');

  await click('.sidebar a[href="/Frontend/results.html"]');
  await ready(resultsPath, "document.getElementById('resultContent')?.hidden === false");
  assert.match(await read('vehicleTable'), /V1 · Field Truck/);
  assert.match(await read('travelStats'), new RegExp(terrain.travel.fuel_l.toFixed(2) + ' L'));
  assert.match(await read('centerTable'), /100/);

  await openSetup();
  await select('motorcycle', 'Custom_motorcycle');
  await set('#packKg', 10);
  await click('#editSelectedVehicle');
  await set('#vehicleFuel', 100);
  await click('#vehicleSave');
  await openGIS();
  const infeasible = await runGIS();
  assert.equal(infeasible.vehicle, 'custom_motorcycle');
  assert.equal(infeasible.travel.fuel_feasible, false);
  assert.equal(await read('fleet'), '2 × Custom Motorcycle');
  assert.deepEqual((await evaluate('ReliefSimLiveView()')).vehicles.map(vehicle => vehicle.wheels), [2, 2]);
  assert.ok(await evaluate("!document.getElementById('fuelFeasibilityWarning').hidden"));
  await click('.sidebar a[href="/Frontend/results.html"]');
  await ready(resultsPath, "document.getElementById('fuelFeasibilityWarning')?.hidden === false");

  return {flat: {vehicle: flat.vehicle, delivered: flat.delivered, deliveryMin: flat.delivery_completed_min},
    terrain: {vehicle: terrain.vehicle, delivered: terrain.delivered, trips: terrain.trips,
      averageSpeedKph: terrain.travel.average_speed_kph, fuelL: terrain.travel.fuel_l},
    customCapacity: 82, fleetCapacity: 164, wavesFor400Packs: 3,
    motorcycleWheels: 2, fuelWarningVisible: true, viewports: [1440, 390]};
}
