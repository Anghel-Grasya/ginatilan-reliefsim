import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {projection, ROAD_STYLES} from './web/geo.mjs';

const origin = [123.3463520750532, 9.580120692861845];
const project = projection(origin);

test('local axes point east and north, preserve metre proportions and round-trip', () => {
  assert.deepEqual(project.toLocal(origin), [0, 0, -0]);
  const east = project.toLocal([origin[0] + 0.01, origin[1]]);
  const north = project.toLocal([origin[0], origin[1] + 0.01]);
  assert.ok(east[0] > 1090 && east[0] < 1100);
  assert.ok(north[2] < -1110 && north[2] > -1113);
  assert.ok(Math.abs(east[0] / -north[2] - Math.cos(origin[1] * Math.PI / 180)) < 1e-10);
  for (const coordinate of [[123.30811, 9.54593], [123.38459, 9.61431]]) {
    const restored = project.toGeographic(project.toLocal(coordinate));
    restored.forEach((value, i) => assert.ok(Math.abs(value - coordinate[i]) < 1e-12));
  }
});

test('actual road segments retain distance to within 0.1% in the local display plane', () => {
  const roads = JSON.parse(readFileSync(new URL('./ginatilan_roads_clipped.geojson', import.meta.url)));
  let segments = 0;
  for (const feature of roads.features) {
    const lines = feature.geometry.type === 'LineString' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
    for (const line of lines) for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], rad = Math.PI / 180;
      const expected = 6371000 * Math.hypot((b[1] - a[1]) * rad,
        Math.cos((a[1] + b[1]) / 2 * rad) * (b[0] - a[0]) * rad);
      if (!expected) continue;
      const p = project.toLocal(a), q = project.toLocal(b);
      const displayed = Math.hypot(q[0] - p[0], q[2] - p[2]);
      assert.ok(Math.abs(displayed / expected - 1) < 0.001);
      segments++;
    }
  }
  assert.ok(segments > 5600);
});

test('every supplied road class has a distinct display color', () => {
  const classes = ['trunk', 'secondary', 'tertiary', 'residential', 'service', 'unclassified', 'track'];
  assert.deepEqual(Object.keys(ROAD_STYLES), classes);
  assert.equal(new Set(classes.map(c => ROAD_STYLES[c].color)).size, 7);
});
