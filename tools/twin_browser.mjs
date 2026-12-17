// Repeatable close inspections in the real Live renderer, via Chrome DevTools only.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

function inspect(subject) {
  const scene = this.find(item => item.rural);
  const {controls, camera, vehicles, facilities, labels} = scene;
  scene.preset('overview', false);
  scene.view = 'free';
  controls.minDistance = 3;
  const truck = vehicles.get(1).model;
  const target = controls.target;
  const offset = target.clone();
  let angle = 0;
  const bay = facilities.children.find(m => m.name.includes(subject));
  if (bay) {
    target.copy(bay.position);
    target.y += subject === 'warehouse' ? 3 : 1.8;
    angle = bay.rotation.y;
    offset.set(14, 8, 30).multiplyScalar(subject === 'warehouse' ? 1 : .68);
  } else if (typeof subject === 'number') {
    scene.buildingBounds[subject].getCenter(target);
    const [a,b,c] = scene.buildingFootprints[subject];
    const ab = Math.hypot(a[0]-b[0],a[2]-b[2]), bc = Math.hypot(c[0]-b[0],c[2]-b[2]);
    const [p,q] = ab > bc ? [a,b] : [b,c];
    angle = Math.atan2(p[2]-q[2], q[0]-p[0]);
    offset.set(.45,.42,1.3).multiplyScalar(Math.max(14,ab,bc));
  } else {
    target.copy(truck.position);
    angle = truck.rotation.y;
    const size = {Truck:1,Car:.69,Motorcycle:.44}[subject];
    target.y += 2.6 * size;
    offset.set(15, 5, 15).multiplyScalar(size);
  }
  camera.position.copy(target).add(offset.applyAxisAngle(camera.up,angle));
  controls.update();
  scene.requestRender();
  return {target:target.toArray(), eye:camera.position.toArray(),
    bays: facilities.children.map(m => m.name).filter(Boolean),
    warehouse: Boolean(facilities.getObjectByName('industrial-metal-warehouse')),
    palms: scene.sitePalms?.count,
    anchor:labels.find(l=>l.facility && l.node===3592).position.toArray(),
    receivers: [1778,2582].map(node => {
      const pin = labels.find(l => l.facility && l.node === node);
      const [x,,z] = scene.points[node];
      return {pin:pin.position.toArray(), road:[x,scene.roadSurface(x,z),z], title:pin.element.title};
    }),
    depot:facilities.children.find(m=>m.name.includes('warehouse'))?.position.toArray(),
    fleet:[...vehicles.values()].map(({model})=>({
      visible:model.visible, wheels:model.userData.wheelCount, pose:model.position.toArray(),
      source:model.userData.source,
      body:model.children[0].getWorldPosition(target.clone()).toArray(),
    }))};
}

export async function reviewTwin({call,evaluate,waitFor,pause,baseUrl,out}) {
  const baseline = process.argv.includes('--baseline');
  const report = {};
  const compare = process.env.RELIEFSIM_TWIN_BASELINE;
  const previous = compare ? JSON.parse(readFileSync(compare,'utf8')) : null;
  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,mobile:false,deviceScaleFactor:1});
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  const click = selector => evaluate(`document.querySelector('${selector}').click()`);
  for (const type of ['Truck','Car','Motorcycle']) {
    await call('Page.navigate',{url:new URL('/Frontend/simulationSetup/simulation.html',baseUrl).href});
    await waitFor("document.getElementById('mapLegend')?.hidden === false");
    await evaluate(`ReliefSimSimulationState.updateScenario({scenarioName:'Twin review',vehicleType:'${type}',vehicleCount:2,availablePacks:300,terrainModel:true})`);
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
    await waitFor('window.ReliefSimLiveView?.().frames > 0',60000);
    const run = await evaluate('ReliefSimSimulationState.getPreviewRun().result');
    report[type+'SHA256'] = createHash('sha256').update(JSON.stringify(run)).digest('hex');
    if (previous) assert.equal(report[type+'SHA256'],previous[type+'SHA256']);
    if (!baseline) {
      await waitFor("performance.getEntriesByType('resource').filter(r=>r.name.includes('/assets/materials/')).length===6");
    }
    await pause(750);
    const {result} = await call('Runtime.evaluate', {
      expression:"import('/web/scene.js').then(m => m.GISScene.prototype)", awaitPromise:true,
    });
    const {objects} = await call('Runtime.queryObjects',{prototypeObjectId:result.objectId});
    const shots = type==='Truck' ? {warehouse:'warehouse',receiver:'canopy',court:49,hall:9,school:2,Truck:type} : {[type]:type};
    for (const [name,subject] of Object.entries(shots)) {
      const res = await call('Runtime.callFunctionOn',{objectId:objects.objectId,returnByValue:true,
        functionDeclaration:inspect.toString(), arguments:[{value:subject}]});
      assert.ok(!res.exceptionDetails,res.exceptionDetails?.exception.description);
      report[name] = res.result.value;
      if (previous) {
        for (const key of ['target','eye']) assert.deepEqual(report[name][key],previous[name][key]);
      }
      if (name==='receiver') assert.ok(report[name].bays.includes('Illustrative receiving canopy'));
      await pause(500);
      const {data} = await call('Page.captureScreenshot',{format:'png'});
      writeFileSync(new URL(name+'.png',out),Buffer.from(data,'base64'));
      const jpeg = await call('Page.captureScreenshot',{format:'jpeg',quality:94});
      writeFileSync(new URL(name+'.jpg',out),Buffer.from(jpeg.data,'base64'));
      writeFileSync(new URL('twin.json',out),JSON.stringify(report,null,2));
      if (name===type) {
        const {fleet,anchor,depot} = report[name];
        console.log(name,report[type+'SHA256'],fleet.map(item=>item.visible));
        assert.equal(fleet.length,2);
        assert.deepEqual(fleet[0].pose,fleet[1].pose);
        assert.equal(fleet[0].wheels,type==='Motorcycle'?2:4);
        if (!baseline) {
          assert.ok(fleet.every(item=>item.visible));
          assert.ok(report[name].warehouse && report[name].palms > 0 && report[name].palms <= 8);
          assert.ok(fleet.every(item=>item.source === {Truck:'white-box-truck', Car:'silver-sedan-car',
            Motorcycle:'delivery-motorcycle-with-box'}[type]));
          assert.notDeepEqual(fleet[0].body,fleet[1].body);
          assert.equal(anchor[0],depot[0]);
          assert.equal(anchor[2],depot[2]);
          assert.notEqual(anchor[2],fleet[0].pose[2]);
          for (const {pin,road,title} of report[name].receivers) {
            assert.deepEqual(pin,road);
            assert.match(title,/Hypothetical planning receiver/);
          }
        }
      }
    }
    if (baseline) continue;
    await click('#viewOrbit');
    await pause(500);
    const close = await call('Page.captureScreenshot',{format:'jpeg',quality:92});
    writeFileSync(new URL(type+'-orbit.jpg',out),Buffer.from(close.data,'base64'));
    await click('#viewFollow');
    await click('#playStart');
    await waitFor("ReliefSimLiveView().vehicles.every(v => v.status === 'Outbound')");
    await pause(1100);
    const active = await call('Page.captureScreenshot',{format:'jpeg',quality:92});
    writeFileSync(new URL(type+'-motion.jpg',out),Buffer.from(active.data,'base64'));
    await click('#playPause');
    const state = await evaluate('ReliefSimLiveView()');
    assert.equal(state.followed,1);
    // Once the two samples separate, both body origins must coincide with
    // their own route pivots again. Equal-speed trips can remain coincident.
    const returned = await call('Runtime.callFunctionOn',{objectId:objects.objectId,returnByValue:true,
      functionDeclaration:function () {
        const [a,b] = [...this.find(v => v.rural).vehicles.values()].map(v => v.model);
        const separated = Math.hypot(a.position.x-b.position.x,a.position.z-b.position.z) >= a.userData.axle*7;
        return !separated || [a,b].every(v => v.userData.display.position.length() < 1e-6);
      }.toString()});
    assert.equal(returned.result.value,true);
    for (const [i,v] of state.vehicles.entries()) {
      const [x,,z] = report[type].fleet[i].pose;
      assert.ok(Math.hypot(v.position[0]-x,v.position[2]-z)>1);
    }
    assert.deepEqual(await evaluate('ReliefSimSimulationState.getPreviewRun().result'),run);
  }
}
