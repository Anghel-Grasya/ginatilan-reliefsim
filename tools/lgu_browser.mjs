import assert from 'node:assert/strict';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

export async function reviewReference({call, evaluate, waitFor, pause, profile, baseUrl}) {
  const element = id => `document.getElementById(${JSON.stringify(id)})`;
  const click = id => evaluate(`${element(id)}.click()`);
  const change = (id, value) => evaluate(`{
    const control = ${element(id)};
    control.value = ${JSON.stringify(value)};
    control.dispatchEvent(new Event('change', {bubbles: true}));
  }`);
  const contents = id => evaluate(`${element(id)}.textContent`);
  const compare = async () => {
    await click('runReference');
    await waitFor(`!${element('pairedResults')}.hidden && !${element('playStart')}.disabled`);
  };

  await call('Page.navigate', {url: new URL('/?view=terrain&scenario=odette', baseUrl).href});
  await waitFor(`${element('referenceResults')}?.hidden === false`);
  assert.match(await contents('sceneStatus'), /Offline terrain ready/);
  assert.match(await contents('historicalTotals'), /1,888/);
  assert.match(await contents('sourceYears'), /2021.*2022/);
  assert.match(await contents('facilityQuality'), /needs verification/);
  assert.match(await contents('facilityQuality'), /coordinates missing/);
  assert.equal(await evaluate(`${element('connectionRows')}.rows.length`), 5);
  assert.equal(await evaluate(`${element('barangayRows')}.rows.length`), 14);
  assert.equal(await evaluate(`${element('runReference')}.disabled`), true);
  assert.equal(await evaluate(`${element('pairedResults')}.hidden`), true);

  await click('assumeDemand');
  await compare();
  assert.equal(await evaluate(`${element('pairedRows')}.rows.length`), 2);
  const baseline = await evaluate(`[...${element('pairedRows')}.rows].map(row => [...row.cells].map(cell => cell.textContent))`);
  const nearest = await contents('barangayRows');
  assert.match(await contents('distance'), /km/);
  const parked = await evaluate('window.ReliefSimDiagnostics().vehicles');
  assert.equal(parked.length, 2);
  assert.equal(await evaluate('window.ReliefSimDiagnostics().sites'), 5);
  await change('playSpeed', 10);
  await change('followVehicle', 2);
  await click('viewFollow');
  await click('playStart');
  await waitFor(`(() => {
    const moving = window.ReliefSimDiagnostics().vehicles[1].position;
    const initial = ${JSON.stringify(parked[1].position)};
    return Math.hypot(moving[0] - initial[0], moving[2] - initial[2]) > 30;
  })()`);
  const active = await evaluate('window.ReliefSimDiagnostics()');
  assert.equal(active.view, 'follow');
  assert.equal(active.followed, 2);
  assert.ok(active.calls > 0 && active.triangles > 0);
  assert.equal(active.sites, 5);
  assert.match(await contents('playbackEvents'), /Departed/);
  await click('playPause');

  const screenshot = await call('Page.captureScreenshot', {format: 'png'});
  writeFileSync(join(profile, 'reliefsim-reference.png'), Buffer.from(screenshot.data, 'base64'));
  await change('referencePolicy', 'priority');
  assert.notEqual(await contents('barangayRows'), nearest);
  await call('Browser.setDownloadBehavior', {behavior: 'allow', downloadPath: profile});
  await click('downloadResults');
  await click('downloadEvents');
  const resultsPath = join(profile, 'reliefsim-odette-results.csv');
  const eventsPath = join(profile, 'reliefsim-odette-priority-events.csv');
  for (let i = 0; i < 50 && !(existsSync(resultsPath) && existsSync(eventsPath)); i++) await pause(100);
  assert.match(readFileSync(resultsPath, 'utf8'), /"assumed_demand_packs".*"simulated_delivered_packs"/);
  const events = readFileSync(eventsPath, 'utf8');
  assert.match(events, /"REQUEST"/);
  assert.match(events, /"DEPART"/);
  assert.match(events, /"RETURN_ARRIVE"/);
  assert.match(events, /"AVAILABLE"/);

  await change('scenarioSelect', 'closure');
  await waitFor(`!${element('referenceResults')}.hidden && ${element('connectionSummary')}.textContent.includes('Hypothetical closure')`);
  const closure = await contents('connectionSummary');
  const blocked = await contents('blocks');
  assert.equal(blocked, '1');
  assert.equal(await evaluate('window.ReliefSimDiagnostics().closures'), 1);
  await compare();
  assert.equal(await evaluate(`${element('pairedRows')}.rows.length`), 2);

  await change('maxSnap', 1);
  await waitFor(`!${element('referenceResults')}.hidden && ${element('connectionRows')}.textContent.includes('exceeds')`);
  assert.match(await contents('connectionRows'), /Depot unavailable/);
  assert.equal(await evaluate(`${element('pairedResults')}.hidden`), true);

  await change('scenarioSelect', 'example');
  await click('loadDemo');
  await waitFor(`${element('routeStatus')}.textContent.includes('Python route')`);
  assert.equal(await evaluate(`${element('referenceResults')}.hidden`), true);
  assert.deepEqual(await evaluate("performance.getEntriesByType('resource').filter(item => !item.name.startsWith(location.origin) && !item.name.startsWith('blob:')).map(item => item.name)"), []);
  return {baseline, closure, blockedLinks: Number(blocked), truckMovementVerified: true,
    csvFilesVerified: 2, screenshot: join(profile, 'reliefsim-reference.png')};
}
