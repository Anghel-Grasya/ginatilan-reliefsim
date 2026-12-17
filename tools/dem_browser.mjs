// Chrome-only DEM comparisons. No application flags, server overrides or simulation changes.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {inspectLandscape} from './orientation_browser.mjs';

export async function reviewDEM({call, evaluate, waitFor, pause, baseUrl, out, socket}) {
  assert.ok(['localhost', '127.0.0.1'].includes(baseUrl.hostname));
  const baseline = process.argv.includes('--mapzen');
  const metrics = {external: [], fallback: {}, terrainRequests: 0};
  let fault;
  socket.addEventListener('message', async event => {
    const {method, params} = JSON.parse(event.data);
    if (method !== 'Fetch.requestPaused') return;
    const {requestId, request} = params;
    const url = new URL(request.url);
    if (url.origin !== baseUrl.origin) {
      metrics.external.push(url.origin);
      return call('Fetch.failRequest', {requestId, errorReason: 'BlockedByClient'});
    }
    const srtm = url.pathname === '/assets/gis/srtm.json';
    if (srtm) metrics.terrainRequests++;
    if ((fault === 'optional' && (url.pathname.startsWith('/assets/materials/')
        || url.pathname.startsWith('/assets/models/')
        || /\/(buildings\.geojson|sentinel-2-2021\.png|landmarks\.json)$/.test(url.pathname)))
        || (srtm && (fault === 'missing' || (!fault && baseline)))
        || (fault === 'both' && (srtm || url.pathname === '/assets/gis/terrain.json'))) {
      return call('Fetch.fulfillRequest', {requestId, responseCode: 404, body: ''});
    }
    if (srtm && fault === 'corrupt') {
      const body = Buffer.from('{"heights":[]}').toString('base64');
      return call('Fetch.fulfillRequest', {requestId, responseCode: 200,
        responseHeaders: [{name:'Content-Type', value:'application/json'}], body});
    }
    return call('Fetch.continueRequest', {requestId});
  });
  await call('Fetch.enable', {patterns:[{urlPattern:'http://*'}, {urlPattern:'https://*'}]});
  const viewport = (width,height) => call('Emulation.setDeviceMetricsOverride',
    {width, height, mobile:width < 600, deviceScaleFactor:1});
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const view = () => evaluate('ReliefSimLiveView()');
  const liveReady = 'window.ReliefSimLiveView?.().frames > 0';
  const shot = async name => {
    await waitFor(liveReady + ' && !ReliefSimLiveView().moving');
    await pause(400);
    const {data} = await call('Page.captureScreenshot', {format:'png'});
    writeFileSync(new URL(name + '.png',out), Buffer.from(data,'base64'));
  };
  await viewport(1366,768);
  await call('Page.navigate', {url:new URL('/Frontend/simulationSetup/simulation.html', baseUrl).href});
  await waitFor("document.getElementById('mapLegend')?.hidden === false");
  await evaluate("ReliefSimSimulationState.updateScenario({scenarioName:'DEM review',vehicleCount:2,availablePacks:300,terrainModel:true})");
  await click('[data-step="3"]');
  await click('.actions a');
  await waitFor("document.getElementById('gisFit')?.disabled === false");
  await evaluate(`(async () => {
    const world = await (await fetch('/api/world')).json();
    ReliefSimSimulationState.updateScenario({gisSelection:{
      graphId:world.metadata.sha256['ginatilan_roads_clipped.geojson'], start:3592,
      depotCandidates:[{node:3592,name:''}],destinations:[{node:1778,demand:125},{node:2582,demand:70}],blocked:[]}});
  })()`);
  await call('Page.reload');
  await waitFor("document.getElementById('runGISPlan')?.disabled === false");
  await click('#runGISPlan');
  await waitFor(liveReady,60000);
  const result = await evaluate('ReliefSimSimulationState.getPreviewRun().result');
  metrics.resultSHA256 = createHash('sha256').update(JSON.stringify(result)).digest('hex');
  assert.equal(result.start,3592);
  assert.ok(result.travel);
  const initial = await view();
  assert.ok(initial.terrain && initial.imagery);
  assert.equal(initial.vehicles.length,2);
  assert.ok(metrics.terrainRequests > 0);
  metrics.credit = await evaluate("document.querySelector('#mapCredit').textContent");
  assert.match(metrics.credit, baseline ? /Mapzen/ : /NASA SRTM/);
  metrics.overviewCalls = initial.calls;
  await shot('overview');
  metrics.mesh = await inspectLandscape(call);
  const idle = (await view()).frames;
  await pause(700);
  metrics.idleFrames = (await view()).frames - idle;
  assert.equal(metrics.idleFrames,0);
  await click('#viewTop');
  await shot('top');
  assert.equal((await view()).view,'top');
  await click('#viewOrbit');
  await shot('orbit');
  assert.equal((await view()).view,'vehicleOrbit');
  await click('#viewFollow');
  await click('#playStart');
  await waitFor("ReliefSimLiveView().vehicles.every(v => v.status === 'Outbound')");
  metrics.motion = await evaluate(`new Promise(resolve => {
    const start = performance.now(), first = ReliefSimLiveView();
    let low = Infinity, high = -Infinity, samples = 0;
    function check(now) {
      const state = ReliefSimLiveView();
      for (const {position, road} of state.vehicles) {
        const gap = position[1] - road;
        low = Math.min(low,gap); high = Math.max(high,gap); samples++;
      }
      if (now - start < 2000) return requestAnimationFrame(check);
      const moved = state.vehicles.map((v,i) => Math.hypot(v.position[0]-first.vehicles[i].position[0],
        v.position[2]-first.vehicles[i].position[2]));
      resolve({low,high,samples,moved,fps:(state.frames-first.frames)*1000/(now-start)});
    }
    requestAnimationFrame(check);
  })`);
  await click('#playPause');
  assert.ok(metrics.motion.moved.every(m => m > 0));
  assert.ok(metrics.motion.low >= -1e-5 && metrics.motion.high < 3);
  await shot('follow');
  assert.equal((await view()).followed,1);
  await viewport(390,844);
  await shot('mobile');
  assert.equal(await evaluate('document.documentElement.scrollWidth'),390);
  await evaluate("const vehicle=document.getElementById('followVehicle'); vehicle.value='2'; vehicle.dispatchEvent(new Event('change'))");
  assert.equal((await view()).followed,2);
  await viewport(1366,768);
  await click('#viewOverview');
  await click('#focusDepot');
  await shot('depot');
  await click('#focusReceiver');
  await shot('receiver');
  await evaluate("const speed=document.getElementById('playSpeed'); speed.value='10'; speed.dispatchEvent(new Event('change'))");
  await click('#playPause');
  await waitFor("document.getElementById('playbackStatus').dataset.mode === 'finished'",60000);
  assert.equal(Number(await evaluate("document.querySelector('#liveDelivered').textContent")),result.delivered);
  const liveURL = await evaluate('location.href');
  await click('.sidebar a[href="/Frontend/results.html"]');
  await waitFor("document.getElementById('resultContent')?.hidden === false");
  assert.match(await evaluate("document.getElementById('centerTable').textContent"),/Planning receiver 1/);
  await pause(300);
  const results = await call('Page.captureScreenshot',{format:'png'});
  writeFileSync(new URL('results.png',out), Buffer.from(results.data,'base64'));

  for (fault of ['missing','corrupt','both','optional']) {
    const requests = metrics.terrainRequests;
    await call('Page.navigate',{url:liveURL});
    await waitFor(liveReady,60000);
    assert.equal((await view()).terrain, fault !== 'both');
    assert.equal((await view()).imagery, !['both','optional'].includes(fault));
    assert.ok(metrics.terrainRequests > requests);
    metrics.fallback[fault] = await evaluate("document.querySelector('#sourceNote').textContent");
    assert.match(metrics.fallback[fault], fault === 'optional' ? /Building footprints unavailable.*Shaded terrain active/
      : fault === 'both' ? /Flat map active/ : /Mapzen DEM/);
    if (fault === 'corrupt') assert.match(metrics.fallback[fault], /checksum mismatch/);
    await click('#playStart');
    await waitFor("ReliefSimLiveView().vehicles[0].status === 'Outbound'");
    await click('#playPause');
    await shot(fault);
    assert.deepEqual(await evaluate('ReliefSimSimulationState.getPreviewRun().result'),result);
    await call('Page.navigate',{url:'about:blank'});
    await waitFor("location.href === 'about:blank'");
  }
  assert.deepEqual(metrics.external,[]);
  writeFileSync(new URL('metrics.json',out),JSON.stringify(metrics,null,2));
  console.log(metrics);
}
