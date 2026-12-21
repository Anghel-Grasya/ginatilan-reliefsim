import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {contains, makePlaces, labelPoint, indexFacilities, nearestRoad} from './web/places.mjs';

const read = file => JSON.parse(readFileSync(new URL('./assets/gis/' + file, import.meta.url)));
const boundaries = read('barangays.geojson');
const places = makePlaces(boundaries, read('landmarks.json'));

test('Ginatilan has 14 source polygons and each label lies in its own area', () => {
  assert.equal(new Set(places.areas.map(area => area.code)).size, 14);
  for (const {properties} of boundaries.features) {
    assert.equal(properties.adm3_psgc, 702225000);
    assert.equal(properties.geom_src, 'source');
  }
  for (const area of places.areas) assert.equal(places.areaAt(area.point), area);
  assert.equal(places.locate([123.3168577, 9.5527113]).title, 'Brgy. Palanas');
  assert.equal(places.locate([123.3807027, 9.5957654]).title, 'Brgy. Salamanca');
});

test('landmarks reproduce interior points and names of original OSM ways', () => {
  const footprints = read('buildings.geojson').features;
  assert.equal(new Set(places.landmarks.map(f => f.id)).size, 14);
  for (const landmark of places.landmarks) {
    const way = footprints.find(f => f.id === landmark.id);
    assert.equal(way.properties.name, landmark.name);
    const tags = way.properties;
    const type = tags.amenity === 'townhall'
      ? (tags['townhall:type'] === 'barangay' ? 'Barangay hall' : 'Municipal hall')
      : tags.name.endsWith('Covered Court') ? 'Covered court' : undefined;
    assert.equal(landmark.type, type);
    assert.deepEqual(labelPoint(way.geometry), landmark.point);
    assert.ok(contains(way.geometry, landmark.point));
    assert.ok(places.areaAt(landmark.point));
  }
});

test('holes, disconnected parts, boundary edges and ambiguous coverage', () => {
  const square = (a, b) => [[a,a],[b,a],[b,b],[a,b],[a,a]];
  const geometry = {type: 'MultiPolygon', coordinates: [[square(0,5),square(1,3)], [square(7,8)]]};
  for (const point of [[0,0], [2,2], [3,2], [4,5], [5,1], [6,6]]) assert.equal(contains(geometry, point), false);
  for (const point of [[4,4],[7.5,7.5]]) assert.equal(contains(geometry, point), true);
  const f = boundaries.features[0];
  const ambiguous = makePlaces({features: [f, f]}, places.landmarks);
  assert.equal(ambiguous.areaAt(places.areas[0].point), null);
  const outside = places.locate([123.29, 9.57]);
  assert.equal(outside.title, 'Barangay uncertain');
  assert.match(outside.reference, /^Approx\./);
  assert.equal(makePlaces({features: []}, []).locate([123.31, 9.57]).reference, '');
});

test('facility identity needs the matching OSM way and graph node, with a 100 m limit', () => {
  const places = makePlaces(boundaries, read('landmarks.json'));
  const boundary = JSON.parse(readFileSync(new URL('ginatilan_boundary.geojson', import.meta.url)));
  const nodes = [[123.311879, 9.5698411]];
  indexFacilities(places, {boundary, nodes});
  const hall = places.facility({wayId: 958713846, node: 0});
  assert.equal(hall.name, 'Bulwagang Pambayan ng Ginatilan');
  assert.equal(hall.type, 'Municipal hall');
  assert.equal(hall.metres.toFixed(1), '31.0');
  assert.notDeepEqual(hall.point, nodes[0]);
  assert.equal(places.facility({node: 0, name: hall.name}), null);
  assert.equal(places.facility({node: 1, wayId: hall.id}), null);
  assert.equal(places.facility({node: 0, wayId: 958711903}), null);
  assert.equal(places.landmarks.some(p => p.id === 1102809040), false);
  assert.equal(nearestRoad(hall.point, [...nodes,...nodes]).node, 0);
  const missing = makePlaces(boundaries, []);
  indexFacilities(missing, {boundary, nodes});
  assert.equal(missing.facility({node: 0, wayId: hall.id}), null);
});

test('unnamed school buildings keep an interior point, distinct way and eligible access node', () => {
  const places = makePlaces(boundaries, read('landmarks.json'));
  const buildings = read('buildings.geojson');
  const boundary = JSON.parse(readFileSync(new URL('ginatilan_boundary.geojson', import.meta.url)));
  const wayId = 363271441;
  const point = labelPoint(buildings.features.find(f => f.id === wayId).geometry);
  indexFacilities(places, {boundary, nodes:[[123.31,9.56],point]}, buildings);
  const school = places.facility({wayId,node:1});
  assert.match(school.name, /School building.*Anao.*363271441/);
  assert.equal(places.facility({wayId,node:0}), null);
  assert.equal(places.landmarks.length,14);
  assert.ok(places.schools.some(s => !s.eligible));
  for (const school of places.schools) {
    const way = buildings.features.find(f => f.id === school.id);
    assert.equal(way.properties.building,'school');
    assert.ok(contains(way.geometry, school.point));
    assert.equal(places.facility({wayId:school.id,node:school.node}),school.eligible ? school : null);
  }
});
