import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

export async function reviewNavigation({call, evaluate, waitFor, pause, baseUrl, out}) {
  const before = process.argv.includes('--before');
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const shot = async name => {
    await pause(300);
    const {data} = await call('Page.captureScreenshot', {format: 'png'});
    writeFileSync(new URL((before ? 'before-' : '') + name + '.png', out), Buffer.from(data,'base64'));
  };
  const viewport = async (width, height) => {
    await call('Emulation.setDeviceMetricsOverride', {width, height, mobile: width < 600, deviceScaleFactor: 1});
    await pause(300);
  };
  const tap = async (selector, button = 'left') => {
    const [x,y] = typeof selector === 'number' ? await evaluate(`ReliefSimGISIntegration.roadNodeScreen(${selector})`)
      : await evaluate(`(() => {
        const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
        return [box.x + box.width / 2, box.y + box.height / 2];
      })()`);
    for (const type of ['mousePressed','mouseReleased']) {
      await call('Input.dispatchMouseEvent', {type, x, y, button, clickCount: 1});
    }
  };
  const read = id => evaluate(`document.getElementById('${id}').textContent`);
  const select = (id, value, event = 'change') => evaluate(`(() => {
    const input = document.getElementById('${id}');
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event('${event}'));
  })()`);
  const search = async (name, screenshot) => {
    await tap('#findPlace');
    await waitFor("document.activeElement.id === 'placeQuery'");
    await select('placeQuery',name,'input');
    if (screenshot) await shot(screenshot);
    await tap('#placeResults button');
    await waitFor("!document.querySelector('#mapBack').hidden");
    await pause(550);
  };
  const ready = "document.querySelector('#runGISPlan')?.disabled === false";
  const layout = async name => {
    await shot(name);
    const box = await evaluate(`(() => {
      const main = document.querySelector('.content');
      const canvas = document.querySelector('#map canvas').getBoundingClientRect();
      const side = document.querySelector('.stage-side');
      return {height:innerHeight, y:canvas.top, bottom:canvas.bottom, width:canvas.width,
        scroll:main.scrollTop, extent:main.scrollHeight, side:[side.clientHeight, side.scrollHeight],
        heading:document.querySelector('#gisItemHeading').textContent};
    })()`);
    console.log(name, box);
    if (!before) {
      assert.equal(box.y, 0);
      assert.equal(box.bottom, box.height);
      assert.equal(box.scroll, 0);
      assert.equal(box.extent, box.height);
    }
  };
  await viewport(1366,768);
  await call('Page.navigate', {url:new URL('/Frontend/GIS/gis.html',baseUrl).href});
  await waitFor("document.querySelector('#gisFit')?.disabled === false");
  await layout('initial');
  await evaluate(`(async () => {
    const world = await (await fetch('/api/world')).json();
    ReliefSimSimulationState.updateScenario({scenarioName:'Coastal distribution',vehicleCount:2,availablePacks:300,
      gisSelection:{graphId:world.metadata.sha256['ginatilan_roads_clipped.geojson'], start:3592,
        depotCandidates:[{node:3592,name:''}], destinations:[{node:1778,demand:125},{node:2582,demand:70}],blocked:[]}});
  })()`);
  const reload = async () => {
    await call('Page.reload');
    await pause(450);
    await waitFor(ready);
    await pause(300);
  };
  await reload();
  const receiver = '[data-short-name=R1]';
  await tap(receiver);
  await waitFor("document.querySelector('#gisItemHeading').textContent === 'Planning receiver 1'");
  await layout('receiver');
  await viewport(1440,900);
  await layout('receiver-wide');
  await reload();
  await tap('[data-short-name=W]');
  await waitFor("document.querySelector('#gisItemHeading').textContent === 'Planning depot 1'");
  await layout('depot');
  await reload();
  await tap(5142,'right');
  await waitFor("!document.querySelector('#mapPopover').hidden");
  await layout('road');
  await viewport(390,844);
  await reload();
  await tap(receiver);
  await waitFor("document.querySelector('#gisItemHeading').textContent === 'Planning receiver 1'");
  await layout('receiver-mobile');
  if (!before) {
    await search('Bulwagang');
    await layout('gis-mobile-landmark');
    assert.equal(await evaluate("document.querySelector('#gisItemPanel').hidden"),true);
    await tap('#mapBack');
  }
  await viewport(1366,768);
  await reload();
  if (!before) {
    const plan = 'JSON.stringify(ReliefSimSimulationState.getState().gisSelection)';
    const state = await evaluate(plan);
    const camera = 'ReliefSimGISIntegration.viewState()';
    const initial = await evaluate(camera);
    await tap(receiver, 'right');
    await waitFor("!document.querySelector('#mapPopover').hidden");
    await layout('receiver-context');
    await search('receiver 2', 'gis-search');
    assert.equal(await read('gisItemHeading'), 'Planning receiver 2');
    assert.equal(await evaluate("document.querySelector('.facility-label.place-selected')?.dataset.shortName"),'R2');
    await search('Planning depot');
    assert.equal(await read('gisItemHeading'),'Planning depot 1');
    await search('Brgy. Poblacion');
    assert.match(await read('placeDetail'),/PSGC/);
    assert.equal(await evaluate("document.querySelector('#gisItemPanel').hidden"),true);
    await search('Bulwagang');
    assert.match(await read('placeDetail'),/OSM way 958713846/);
    await layout('gis-landmark');
    await tap('#mapBack');
    assert.deepEqual(await evaluate(camera),initial);
    assert.equal(await evaluate(plan),state);
  }
  await click('#runGISPlan');
  await waitFor('window.ReliefSimLiveView?.().frames > 0', 60000);
  console.log('Python result',createHash('sha256').update(await evaluate('JSON.stringify(ReliefSimSimulationState.getPreviewRun().result)')).digest('hex'));
  await shot('live');
  if (before) return;
  const run = 'JSON.stringify(ReliefSimSimulationState.getPreviewRun().result)';
  const unmodified = await evaluate(run);
  await click('#layersPanel summary');
  await click('#areaNames');
  await waitFor("!document.querySelector('.area-label:not([hidden])')");
  assert.ok(await evaluate("document.querySelector('.landmark-label:not([hidden])') !== null"));
  await click('#landmarkNames');
  await waitFor("!document.querySelector('.landmark-label:not([hidden])')");
  await click('#areaNames');
  await click('#landmarkNames');
  await click('#locationPanel summary');
  await click('#miniPanel summary');
  await waitFor("document.querySelector('.area-label:not([hidden])')");
  await tap('[data-short-name=R1]');
  await waitFor("!document.querySelector('#featureDetails').hidden");
  assert.match(await read('featureInfo'), /125 packs/);
  await tap('#focusFeature');
  await pause(500);
  assert.equal(await evaluate('ReliefSimLiveView().view'),'free');
  await waitFor("document.querySelector('.facility-label.place-selected:not([hidden])')");
  await shot('live-receiver');
  await tap('#closeFeature');
  await tap('#mapBack');
  await waitFor("ReliefSimLiveView().view === 'overview' && !ReliefSimLiveView().moving");
  await search('Poblacion');
  assert.match(await read('featureInfo'),/PSGC/);
  await waitFor("document.querySelector('.area-label.place-selected:not([hidden])')");
  await shot('live-area');
  await tap('#mapBack');
  await waitFor("ReliefSimLiveView().view === 'overview' && !ReliefSimLiveView().moving");
  await tap('#viewFollow');
  await tap('#playStart');
  await waitFor("ReliefSimLiveView().vehicles[0].status === 'Outbound'");
  const frameSample = () => evaluate('({frames:ReliefSimLiveView().frames,time:performance.now()})');
  const first = await frameSample();
  await pause(1600);
  const last = await frameSample();
  console.log('Follow FPS sample',Math.round((last.frames-first.frames)*1000/(last.time-first.time)));
  assert.ok(last.frames > first.frames);
  await tap('#playPause');
  await shot('follow');
  assert.ok(parseFloat(await read('navSpeed')) > 0);
  assert.ok(parseFloat(await read('navDriven')) > 0);
  assert.ok(parseFloat(await read('navRemaining')) > 0);
  assert.match(await read('nextEvent'),/Arrival in/);
  const driven = await read('navDriven');
  const coords = await read('coordinates');
  await select('followVehicle',2);
  assert.match(await read('locatedVehicle'), /V2/);
  assert.equal(await evaluate('ReliefSimLiveView().followed'),2);
  assert.notEqual(await read('coordinates'),coords);
  await shot('follow-v2');
  await select('followVehicle',1);
  assert.equal(await read('navDriven'),driven);
  await search('Bulwagang','live-search');
  await waitFor("document.querySelector('.landmark-label.place-selected:not([hidden])')");
  assert.match(await read('featureInfo'), /958713846/);
  await shot('live-landmark');
  await tap('#closeFeature');
  await tap('.landmark-label:not([hidden]):not(.dot)');
  await waitFor("!document.querySelector('#featureDetails').hidden");
  await tap('#mapBack');
  await waitFor("ReliefSimLiveView().followed === 1 && !ReliefSimLiveView().moving");
  await viewport(390,844);
  await tap('#locationPanel summary');
  await shot('follow-mobile');
  await tap('#cameraShortcuts summary');
  await waitFor("document.querySelector('#focusDepot').offsetHeight > 0");
  await tap('#cameraShortcuts summary');
  await search('Planning depot');
  assert.match(await read('featureInfo'), /Node 3592/);
  await waitFor("document.querySelector('.facility-label.place-selected:not([hidden])')");
  await shot('live-mobile');
  await tap('#mapBack');
  await waitFor("ReliefSimLiveView().followed === 1 && !ReliefSimLiveView().moving");
  assert.equal(await evaluate(run),unmodified);
  console.log('Paused follow',await evaluate("({frames:ReliefSimLiveView().frames,calls:ReliefSimLiveView().calls})"));
  assert.equal(await evaluate('document.documentElement.scrollWidth'),390);
}
