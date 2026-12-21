import {accessNote, setupPlaceSearch} from '../../web/places.mjs';
import {candidateName, matchesPlan} from '../gis-planning.js';
import {polygons} from '../../web/geo.mjs';

const $ = id => document.getElementById(id);
function text(id, value) {
  if ($(id).textContent !== value) $(id).textContent = value;
}

// Fixed north-up SVG. Build the road network once, move just the vehicle on ticks.
function miniMap(scene, result) {
  const map = $('miniMap');
  const add = (tag, attributes, parent = map) => {
    const element = document.createElementNS(map.namespaceURI, tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    parent.append(element);
    return element;
  };
  const scale = 168 / scene.span;
  const xy = ([x, , z]) => [100 + (x - scene.center.x) * scale, 90 + (z - scene.center.z) * scale];
  const pair = point => xy(point).map(n => n.toFixed(2)).join(',');
  const outline = geometry => polygons(geometry).flatMap(polygon => polygon.map(ring =>
    'M' + ring.map(c => pair(scene.project.toLocal(c))).join('L') + 'Z')).join('');
  const nodes = scene.points.map(pair);
  const link = ([a, b]) => 'M' + nodes[a] + 'L' + nodes[b];
  add('path', {d: scene.world.boundary.features.map(f => outline(f.geometry)).join(''),
    fill: '#204a46', stroke: '#6caca2', 'fill-rule': 'evenodd'});
  const highlight = add('path', {fill: '#348479', 'fill-rule': 'evenodd'});
  add('path', {d: scene.world.edges.map(link).join(''), stroke: '#9db7b7', 'stroke-width': .8});
  const route = add('path', {fill: 'none', stroke: '#36ffdc', 'stroke-width': 2.3, 'stroke-linejoin': 'round'});
  add('path', {d: result.blocked.map(id => link(scene.world.edges[id])).join(''),
    stroke: '#ff536e', 'stroke-width': 4, 'stroke-linecap': 'round'});
  function pin(node, label, color) {
    const g = add('g', {transform: 'translate(' + nodes[node] + ')'});
    add('circle', {r: 5, fill: color, stroke: '#071f28'}, g);
    add('text', {x: 0, y: -8, 'text-anchor': 'middle', fill: color,
      'paint-order': 'stroke', stroke: '#071f28', 'stroke-width': 3}, g).textContent = label;
  }
  pin(result.start, 'W', '#94ceff');
  result.destinations.forEach((site, i) => pin(site.node, 'R' + (i + 1), site.reachable ? '#ffd887' : '#ff8295'));
  const dot = add('circle', {r: 4, fill: '#fff', stroke: '#007869', 'stroke-width': 2});
  add('path', {d: 'M10 5L15 20L10 17L5 20Z', fill: '#66ffe0'});
  add('text', {x: 6, y: 32, fill: 'white'}).textContent = 'N';
  let previousArea, previousRoute;
  return (position, area, path) => {
    dot.setAttribute('transform', 'translate(' + pair(position) + ')');
    if (previousArea !== area) {
      highlight.setAttribute('d', area ? outline(area.geometry) : '');
      previousArea = area;
    }
    if (previousRoute !== path) {
      route.setAttribute('d', path?.length ? 'M' + path.map(id => nodes[id]).join('L') : '');
      previousRoute = path;
    }
  };
}

function setupFeatures(scene, places, result, depot, facilityWays) {
  const store = window.ReliefSimSimulationState;
  const plan = store.getGISSelection(scene.world);
  const alternatives = matchesPlan(store.getPreviewRun(), plan, store.getState())
    ? plan.depotCandidates.flatMap((site, i) => site.node === result.start ? [] : [{
      kind: 'Alternative depot', name: candidateName(i, site), node: site.node,
      shortName: 'W' + (i + 1), color: '#b6b9ef',
    }]) : [];
  const sites = [
    {kind: 'Depot', name: depot, node: result.start, shortName: 'W', color: '#94ceff'},
    ...result.destinations.map((site, i) => ({
      ...site, kind: 'Receiver', shortName: site.reachable ? 'R' + (i + 1) : '×',
      color: site.reachable ? '#ffd887' : '#ff8295',
    })),
    ...alternatives,
  ].filter(site => scene.points[site.node]);

  for (const site of sites) {
    const wayId = site.kind === 'Alternative depot'
      ? plan.depotCandidates.find(item => item.node === site.node)?.wayId : facilityWays?.[site.node];
    site.facility = places.facility({node: site.node, wayId});
    site.unresolved = wayId != null && !site.facility;
    site.basis = site.facility ? 'Mapped ' + site.kind.toLowerCase()
      : site.unresolved ? 'Facility unconfirmed' : 'Hypothetical planning ' + site.kind.toLowerCase();
    site.onSelect = () => inspect(site);
  }
  const panel = $('featureDetails');
  function close() {
    panel.hidden = true;
    scene.focusedPlace = null;
    scene.selectedSite = null;
    scene.requestRender();
  }
  function restore(pose) {
    close();
    if (pose.view === 'follow') {
      scene.followVehicle(scene.selected);
      scene.followSnapshot = pose.followSnapshot;
    } else if (pose.view === 'free') {
      scene.preset('overview', false);
      scene.view = 'free';
      scene.restorePose(pose);
      scene.showCamera();
    } else scene.preset(pose.view);
  }
  function inspect(item, focus = false) {
    const {name, kind, place, node, demand, reachable} = item;
    const building = item.facility ?? place;
    const point = building?.point ?? scene.world.nodes[node];
    if (focus) {
      remember();
      scene.focusPoint(item.bay?.toArray() ?? scene.project.toLocal(point), place?.code ? 6 : 1, scene.points[node]);
    }
    scene.focusedPlace = place;
    scene.selectedSite = node;
    const info = [item.basis ?? kind];
    const details = [];
    if (building?.type) {
      info.push(building.type, 'OSM way ' + building.id);
      if (building.name !== name) info.push(building.name);
      details.push(node == null ? accessNote(building)
        : `Road stop · Node ${node} is ${building.metres.toFixed(1)} m from the pin (straight line, excluded from travel). Access and relief use unverified.`);
    }
    if (place?.code) info.push('PSGC ' + place.code, 'Indicative boundary · NAMRIA & PSA via OCHA');
    else {
      if (place && !place.type) info.push('OSM way ' + place.id);
      if (!place) {
        if (!building) info.push('OSM road graph');
        if (item.bay) details.push(kind === 'Depot' ? 'Illustrative warehouse' : 'Illustrative receiving canopy');
        if (!building) details.push('Road stop · Node ' + node + ' · No confirmed building');
        if (Number.isFinite(demand)) {
          details.push(demand.toLocaleString() + ' packs requested',
            reachable ? 'Reachable · ' + (item.distance_m / 1000).toFixed(2) + ' km by road' : 'Unreachable');
        } else if (node === result.start) {
          details.push(result.stock.toLocaleString() + ' packs at start',
            result.destinations.filter(s => s.reachable).length + '/' + result.destinations.length + ' receivers reachable');
        } else details.push('Inactive · route not evaluated');
      }
      info.push(places.locate(point).title + ' (indicative)',
        'Approx. ' + point[1].toFixed(5) + '° N, ' + point[0].toFixed(5) + '° E');
    }
    text('featureName', name);
    text('featureSource', info.join(' · '));
    text('featurePlan', details.join(' · '));
    panel.hidden = false;
    panel.scrollTop = 0;
    $('focusFeature').onclick = () => inspect(item, true);
    $('returnFeature').hidden = $('mapBack').hidden;
    scene.requestRender();
  }
  const remember = setupPlaceSearch(scene, places, () => sites, item => inspect(item, true), restore);
  $('closeFeature').onclick = close;
  scene.closeFeature = close;
  scene.showSites(sites);
  // Show a second, quiet reference only while inspecting a separated stop.
  for (const site of sites) {
    if (!site.facility && !(site.bay && site.kind === 'Depot')) continue;
    const [x, , z] = scene.points[site.node];
    const stop = scene.center.clone().set(x, scene.roadSurface(x, z), z);
    const label = scene.addLabel('Road stop ' + site.node, stop, 'access-label');
    label.accessNode = site.node;
  }
  $('returnFeature').onclick = () => $('mapBack').click();
  const inspectPlace = (place, focus) => inspect({
    place, name: place.name, kind: place.id ? 'Landmark' : 'Barangay',
  }, focus);
  scene.addPlaces(places, inspectPlace);
  const landmarks = $('landmarkFocus');
  for (const place of places.landmarks) landmarks.add(new Option(place.name, place.id));
  landmarks.disabled = !places.landmarks.length;
  landmarks.onchange = () => {
    const place = places.landmarks.find(item => item.id === Number(landmarks.value));
    if (place) inspectPlace(place, true);
    landmarks.value = '';
  };
  const receivers = $('focusSite');
  for (const site of sites.filter(s => s.kind === 'Receiver')) {
    receivers.add(new Option(site.shortName + ' · ' + site.name, site.node));
  }
  $('focusReceiver').disabled = !receivers.length;
  $('focusDepot').disabled = !scene.points[result.start];
  $('focusDepot').onclick = () => inspect(sites.find(s => s.node === result.start), true);
  $('focusReceiver').onclick = () => inspect(sites.find(s => s.node === Number(receivers.value)), true);
  $('locateVehicle').onclick = () => {
    remember();
    scene.focusPoint(scene.vehicles.get(scene.selected).model.position.toArray());
  };
  for (const key of ['areaNames', 'landmarkNames']) {
    $(key).onchange = event => {
      scene[key] = event.target.checked;
      scene.requestRender();
    };
  }
}

const events = {
  LOAD: 'Loading starts', LOAD_COMPLETE: 'Loading ends', DEPART: 'Departure',
  ARRIVE: 'Arrival', DELIVER: 'Delivery', RETURN_DEPART: 'Return starts',
  RETURN_ARRIVE: 'Depot arrival', AVAILABLE: 'Available',
};
function navigation({speed, driven, remaining, progress, next}) {
  const km = metres => Number.isFinite(metres) ? (metres / 1000).toFixed(2) + ' km' : '—';
  text('navSpeed', Number.isFinite(speed) ? speed.toFixed(1) + ' km/h' : '—');
  text('navDriven', km(driven));
  text('navRemaining', km(remaining));
  $('legRow').hidden = progress === null;
  if (progress !== null) {
    $('legProgress').value = progress;
    text('legPercent', Math.floor(progress * 100) + '%');
  }
  text('nextEvent', events[next?.type]
    ? events[next.type] + ' in ' + (next.minutes < .1 ? '<0.1' : next.minutes.toFixed(1)) + ' sim min' : '');
}

export function setupLocation(scene, places, result, depot, facilityWays) {
  setupFeatures(scene, places, result, depot, facilityWays);
  text('originName', 'From ' + depot);
  const updateMap = miniMap(scene, result);
  let last;
  return player => {
    const vehicle = player.vehicles.get(scene.selected);
    $('locateVehicle').disabled = !vehicle;
    if (!vehicle) return;
    const metrics = player.navigation(vehicle);
    if (player.mode === 'ready') metrics.next = null;
    navigation(metrics);
    const used = vehicle.liveFuelSpentL;
    text('vehicleFuel', result.travel && Number.isFinite(vehicle.tank_litres)
      ? `${used.toFixed(2)} L used · ${Math.max(0, vehicle.tank_litres - used).toFixed(2)} L left` : '');
    text('missionOutcome', player.mode === 'finished'
      ? `Run complete · ${result.delivered.toLocaleString()} delivered · ${result.unmet.toLocaleString()} unmet`
      : `${player.delivered.toLocaleString()} delivered · ${player.demand.toLocaleString()} remaining`);
    const position = scene.vehicles.get(vehicle.id).model.position.toArray();
    const key = [vehicle.id, vehicle.status, vehicle.destinationId, position[0], position[2]].join('/');
    if (last === key) return;
    last = key;
    const point = scene.project.toGeographic(position);
    const {area, title, reference} = places.locate(point);
    const returning = vehicle.status === 'Returning';
    const route = player.timeline.routes[vehicle.destinationId];
    const destination = returning ? depot : vehicle.destination;
    text('areaName', title);
    text('missionArea', title + ' (approx.)');
    text('nearestPlace', reference);
    text('coordinates', point[1].toFixed(5) + '° N  ·  ' + point[0].toFixed(5) + '° E');
    text('locatedVehicle', $('followVehicle').selectedOptions[0].text);
    text('legStatus', vehicle.status + (destination ? ' → ' + destination : ' · At depot'));
    updateMap(position, area, returning ? route?.return_nodes : scene.watchedNodes);
  };
}
