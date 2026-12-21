import {EARTH_RADIUS_M, polygons, projection} from './geo.mjs';

// Crossing parity for closed GeoJSON rings. Keep shared edges unassigned.
function ringContains([x, y], ring) {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const [a, b] = ring[i - 1], [c, d] = ring[i];
    if (y < Math.min(b, d) || y > Math.max(b, d)) continue;
    const cross = (x - a) * (d - b) - (y - b) * (c - a);
    if (Math.abs(cross) < 1e-14 && x >= Math.min(a, c) && x <= Math.max(a, c)) return null;
    if ((b > y) !== (d > y) && (cross < 0) === (d > b)) inside = !inside;
  }
  return inside;
}

export function contains(geometry, point) {
  return polygons(geometry).some(([outer, ...holes]) =>
    ringContains(point, outer) === true && holes.every(hole => ringContains(point, hole) === false));
}

// Centre the label in a wide interior span, including for concave footprints.
export function labelPoint(geometry) {
  let best = 0, point;
  for (const rings of polygons(geometry)) {
    const ys = rings[0].map(p => p[1]);
    const low = Math.min(...ys), height = Math.max(...ys) - low;
    for (let step = 1; step < 16; step++) {
      const t = step / 16, y = low + height * t;
      const xs = [];
      for (const ring of rings) for (let i = 1; i < ring.length; i++) {
        const [a, b] = ring[i - 1], [c, d] = ring[i];
        if ((b > y) !== (d > y)) xs.push(a + (c - a) * (y - b) / (d - b));
      }
      xs.sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i += 2) {
        const score = (xs[i] - xs[i - 1]) * t * (1 - t);
        if (score > best) {
          best = score;
          point = [(xs[i] + xs[i - 1]) / 2, y];
        }
      }
    }
  }
  return point;
}

export function makePlaces(boundaries, landmarks) {
  const areas = boundaries.features.map(({properties, geometry}) => ({
    name: properties.adm4_en, code: String(properties.adm4_psgc).padStart(10, '0'),
    geometry, point: labelPoint(geometry),
  }));
  function areaAt(point) {
    const matches = areas.filter(area => contains(area.geometry, point));
    return matches.length === 1 ? matches[0] : null;
  }
  function locate(point) {
    const area = areaAt(point);
    const local = projection(point);
    let nearest, distance = Infinity;
    for (const landmark of landmarks) {
      const metres = Math.hypot(...local.toLocal(landmark.point));
      if (metres < distance) {
        nearest = landmark;
        distance = metres;
      }
    }
    const range = distance < 100 ? '<100 m' : (distance / 1000).toFixed(1) + ' km';
    return {
      area,
      title: area ? 'Brgy. ' + area.name : 'Barangay uncertain',
      reference: nearest ? 'Approx. ' + range + ' from ' + nearest.name : '',
    };
  }
  return {areas, landmarks, areaAt, locate};
}

export async function loadPlaces({includeBuildings = false} = {}) {
  async function read(file) {
    const response = await fetch(new URL('../assets/gis/' + file, import.meta.url));
    if (!response.ok) throw new Error(file);
    return response.json();
  }
  const [areas, ways, buildings] = await Promise.allSettled([
    read('barangays.geojson'), read('landmarks.json'), includeBuildings && read('buildings.geojson'),
  ]);
  const landmarks = Array.isArray(ways.value) ? ways.value.filter(place =>
    Number.isSafeInteger(place?.id) && typeof place.name === 'string' &&
    Array.isArray(place.point) && place.point.length === 2 && place.point.every(Number.isFinite)) : [];
  return {...makePlaces(areas.value ?? {features: []}, landmarks), buildings:buildings.value};
}

// Match simulation.distance_m and lgu_scenario.snap, including first-index ties.
// Only the node enters the routing request. The offset is never a travel leg.
export function nearestRoad(point, nodes) {
  const rad = Math.PI / 180;
  let node = null, metres = Infinity;
  nodes.forEach(([x, y], index) => {
    const distance = EARTH_RADIUS_M * Math.hypot((y - point[1]) * rad,
      Math.cos((y + point[1]) * rad / 2) * (x - point[0]) * rad);
    if (distance < metres) {
      node = index;
      metres = distance;
    }
  });
  return {node, metres};
}

export function indexFacilities(places, world, buildings = places.buildings) {
  const byWay = new Map();
  // An OSM school building may be one of several on a campus. Keep the way
  // identity and leave the named landmarks used for orientation unchanged.
  places.schools = [];
  for (const {id, properties, geometry} of buildings?.features ?? []) {
    if (properties?.building !== 'school' || !Number.isSafeInteger(id)
        || places.landmarks.some(place => place.id === id)) continue;
    const point = labelPoint(geometry);
    const area = point && contains(geometry, point) && places.areaAt(point);
    if (!area) continue;
    places.schools.push({id, point, type:'School building', name:`School building · ${area.name} #${id}`});
  }
  places.schools.sort((a,b) => a.name.localeCompare(b.name));
  for (const place of [...places.landmarks, ...places.schools]) {
    if (!place.type || !places.areaAt(place.point)
        || !world.boundary.features.some(f => contains(f.geometry, place.point))) continue;
    const {node, metres} = nearestRoad(place.point, world.nodes);
    Object.assign(place, {node, metres, eligible: metres <= 100});
    byWay.set(place.id, place);
  }
  // Validate persisted provenance against this graph, never a user-editable name.
  places.facility = site => {
    const place = byWay.get(site?.wayId);
    return place?.eligible && place.node === site.node ? place : null;
  };
}

export function accessNote(place) {
  if (!Number.isFinite(place.metres)) return 'Inspection only · location or road association unverified.';
  return `${place.type} · ${place.eligible ? 'Planning candidate' : 'Inspection only'} · ` +
    `Nearest road node ${place.node} · ${place.metres.toFixed(1)} m offset (100 m limit). Access and relief use unverified.`;
}

// Both maps use the current plan at search time. Names never become HTML.
export function setupPlaceSearch(scene, places, sites, choose, restore) {
  const trigger = document.getElementById('findPlace');
  const back = document.createElement('button');
  back.type = 'button';
  back.id = 'mapBack';
  back.textContent = '←';
  back.title = 'Return to previous view';
  back.setAttribute('aria-label', back.title);
  back.hidden = true;
  trigger.after(back);
  const panel = document.createElement('section');
  panel.className = 'glass place-search';
  panel.hidden = true;
  panel.innerHTML = `<div><input type="search" id="placeQuery" placeholder="Find a barangay, landmark or site" aria-label="Search by place name">
    <button type="button" aria-label="Close search">Close</button></div><div id="placeResults"></div>`;
  scene.canvas.closest('.simulation-area, .content').append(panel);
  const input = panel.querySelector('input'), results = panel.querySelector('#placeResults');
  const mapped = [...places.areas, ...places.landmarks, ...places.schools].map(place => ({
    kind: place.type ?? (place.id ? 'Landmark' : 'Barangay'), name: place.name, place,
  }));
  const normalize = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  let previous;
  function remember() {
    previous ??= {...scene.cameraPose(), view: scene.view, followSnapshot: scene.followSnapshot};
    back.hidden = false;
  }
  scene.clearPlaceHistory = () => {
    previous = null;
    back.hidden = true;
  };
  function close() {
    panel.hidden = true;
    scene.requestRender();
    trigger.setAttribute('aria-expanded', 'false');
  }
  back.onclick = () => {
    close();
    restore(previous);
    scene.clearPlaceHistory();
    trigger.focus({preventScroll: true});
  };
  function render() {
    const query = normalize(input.value).replace(/^brgy\.?\s+/, 'barangay ').split(/\s+/);
    results.replaceChildren();
    results.scrollTop = 0;
    for (const item of [...sites(), ...mapped]) {
      const label = normalize(item.kind + ' ' + item.name + ' ' + (item.place?.code ?? ''));
      if (!query.every(word => label.includes(word))) continue;
      const button = document.createElement('button');
      button.type = 'button';
      const kind = document.createElement('small');
      kind.textContent = item.kind;
      button.append(item.name, kind);
      button.onclick = () => {
        close();
        remember();
        choose(item);
      };
      results.append(button);
    }
    if (!results.childElementCount) results.textContent = 'No matching places';
  }
  trigger.setAttribute('aria-expanded', 'false');
  trigger.onclick = () => {
    if (!panel.hidden) return close();
    input.value = '';
    render();
    panel.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    input.focus({preventScroll: true});
    scene.requestRender();
  };
  input.oninput = render;
  panel.querySelector('button').onclick = close;
  panel.onkeydown = event => {
    if (event.key === 'Escape') {
      close();
      trigger.focus({preventScroll: true});
      event.stopPropagation();
    }
    if (event.key === 'Enter' && event.target === input) results.firstElementChild?.click();
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (event.target === input) results.firstElementChild?.focus();
      else if (event.key === 'ArrowUp') (event.target.previousElementSibling ?? input).focus();
      else event.target.nextElementSibling?.focus();
    }
  };
  document.addEventListener('pointerdown', event => {
    if (!panel.hidden && !panel.contains(event.target) && !trigger.contains(event.target)) close();
  });
  return remember;
}
