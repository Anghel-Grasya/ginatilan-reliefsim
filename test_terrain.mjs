import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {terrainSampler, buildingHeight, drapePolygon, imageryWindow} from './web/terrain.mjs';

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

test('a draped road triangle follows the mesh even where the terrain ridge crosses it', () => {
  const grid = {width: 2, height: 2, x: 0, z: 0, dx: 1, dz: 1,
    bounds: {west: 0, east: 1, south: 0, north: 1}, heights: [0, 100, 180, 70]};
  const offset = 0.9;
  const sample = terrainSampler(grid);
  const surface = drapePolygon([[0, 0.2], [0, 0.4], [1, 0.6], [1, 0.4]], grid, offset);
  assert.ok(surface.length > 6);
  for (let i = 0; i < surface.length; i += 3) {
    const [x, y, z] = surface.slice(i, i + 3).reduce(
      (sum, point) => sum.map((value, axis) => value + point[axis] / 3), [0, 0, 0]);
    assert.ok(Math.abs(y - sample([x, 1 - z]) - offset) < 1e-9);
  }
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

test('SRTM posts align with satellite pixels and cover all mapped features', () => {
  const imagery = load('./assets/gis/imagery.json').bounds;
  const dem = load('./assets/gis/srtm.json');
  const sample = terrainSampler(dem);
  const {west, east, north, south} = dem.bounds;
  assert.deepEqual(imageryWindow(imagery, imagery), {u:0, v:0, width:1, height:1});
  assert.throws(() => imageryWindow(dem.bounds, imagery), /cover/);
  const crop = imageryWindow(imagery, dem.bounds);
  const check = p => {
    assert.ok(Number.isFinite(sample(p)));
    const u = crop.u + (p[0] - west) / (east - west) * crop.width;
    const v = crop.v + (p[1] - south) / (north - south) * crop.height;
    assert.ok(Math.abs(imagery.west + u * (imagery.east - imagery.west) - p[0]) < 1e-10);
    assert.ok(Math.abs(imagery.south + v * (imagery.north - imagery.south) - p[1]) < 1e-10);
  };
  const walk = a => typeof a[0] === 'number' ? check(a) : a.forEach(walk);
  for (const file of ['ginatilan_boundary.geojson','ginatilan_roads_clipped.geojson','assets/gis/buildings.geojson']) {
    for (const feature of load('./' + file).features) walk(feature.geometry.coordinates);
  }
  for (const {point} of load('./assets/gis/landmarks.json')) check(point);
  assert.equal(sample([west,north]),dem.heights[0]);
  assert.equal(sample([east,south]),dem.heights.at(-1));
});
