import {polygons, projection} from './geo.mjs';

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

export async function loadPlaces() {
  async function read(file) {
    const response = await fetch(new URL('../assets/gis/' + file, import.meta.url));
    if (!response.ok) throw new Error(file);
    return response.json();
  }
  const [areas, ways] = await Promise.allSettled([
    read('barangays.geojson'), read('landmarks.json'),
  ]);
  return makePlaces(areas.value ?? {features: []}, ways.value ?? []);
}
