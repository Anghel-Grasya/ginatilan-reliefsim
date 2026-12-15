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

export function setupLocation(scene, places, result, depot) {
  scene.addPlaces(places);
  const updateMap = miniMap(scene, result);
  const landmarks = $('landmarkFocus');
  for (const place of places.landmarks) landmarks.add(new Option(place.name, place.id));
  landmarks.disabled = !places.landmarks.length;
  landmarks.onchange = () => {
    const place = places.landmarks.find(item => item.id === Number(landmarks.value));
    if (!place) return;
    scene.focusPoint(scene.project.toLocal(place.point));
    scene.focusedPlace = place;
    landmarks.value = '';
  };
  const receivers = $('focusSite');
  result.destinations.forEach((site, i) => receivers.add(new Option('R' + (i + 1) + ' · ' + site.name, site.node)));
  $('focusReceiver').disabled = !receivers.length;
  $('focusDepot').onclick = () => scene.focusPoint(scene.points[result.start]);
  $('focusReceiver').onclick = () => scene.focusPoint(scene.points[Number(receivers.value)]);
  $('locateVehicle').onclick = () => scene.focusPoint(scene.vehicles.get(scene.selected).model.position.toArray());
  $('placeNames').onchange = event => {
    scene.placesVisible = event.target.checked;
    scene.requestRender();
  };
  let last;
  return player => {
    const vehicle = player.vehicles.get(scene.selected);
    $('locateVehicle').disabled = !vehicle;
    if (!vehicle) return;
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
    text('nearestPlace', reference);
    text('coordinates', point[1].toFixed(5) + '° N  ·  ' + point[0].toFixed(5) + '° E');
    text('locatedVehicle', $('followVehicle').selectedOptions[0].text);
    text('legStatus', vehicle.status + (destination ? ' → ' + destination : ' · At depot'));
    updateMap(position, area, returning ? route?.return_nodes : scene.watchedNodes);
  };
}
