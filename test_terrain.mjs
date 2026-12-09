import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {terrainSampler, buildingHeight} from './web/terrain.mjs';

const load = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));

test('terrain interpolation matches both rendered triangles, corners and missing coverage', () => {
  const sample = terrainSampler({width: 2, height: 2,
    bounds: {west: 0, east: 1, south: 0, north: 1}, heights: [0, 100, 200, 400]});
  assert.equal(sample([0, 1]), 0);
  assert.equal(sample([1, 0]), 400);
  assert.equal(sample([.25, .75]), 75);
  assert.equal(sample([.75, .25]), 275);
  assert.equal(sample([.5, .5]), 150);
  assert.equal(sample([-1, .5]), null);
  assert.throws(() => terrainSampler({width: 2, height: 2, heights: [], bounds: {west: 0, east: 1, south: 0, north: 1}}));
});

test('every original road vertex has finite terrain coverage; coordinates stay unchanged', () => {
  const sample = terrainSampler(load('./assets/gis/terrain.json'));
  const roads = load('./ginatilan_roads_clipped.geojson');
  for (const f of roads.features) {
    const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const line of lines) for (const coordinate of line) {
      assert.equal(coordinate.length, 2);
      const elevation = sample(coordinate);
      assert.ok(Number.isFinite(elevation));
      assert.ok(elevation > -20 && elevation < 1500);
    }
  }
});

test('unusable building heights are explicit assumptions, never parsed as metres', () => {
  assert.equal(buildingHeight({height: '12 m'}).height, 12);
  assert.match(buildingHeight({height: '30 ft'}).basis, /Assumed/);
  assert.equal(buildingHeight({'building:levels': '3'}).height, 9);
  assert.match(buildingHeight({'building:levels': '3'}).basis, /assumed/);
  assert.equal(buildingHeight({}).height, 6);
  assert.equal(buildingHeight({height: '-5'}).height, 6);
});
