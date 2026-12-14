import * as THREE from 'three';
import {terrainSampler} from './terrain.mjs';

async function loadGIS(file) {
  const response = await fetch(new URL('../assets/gis/' + file, import.meta.url));
  if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
  return response.json();
}

async function loadImagery(terrain) {
  const metadata = await loadGIS('imagery.json');
  if (metadata.crs !== 'EPSG:4326'
      || !['west', 'east', 'south', 'north'].every(key => metadata.bounds?.[key] === terrain.bounds[key])) {
    throw new Error('Satellite bounds do not match the terrain');
  }
  const source = new URL('../assets/gis/' + metadata.file, import.meta.url);
  const texture = await new THREE.TextureLoader().loadAsync(source.href).catch(() => {
    throw new Error('Could not load the bundled satellite image');
  });
  if (texture.image.width !== metadata.width || texture.image.height !== metadata.height) {
    texture.dispose();
    throw new Error('Unexpected satellite image dimensions');
  }
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export async function loadLandscape(world, message, {includeBuildings = true} = {}) {
  const [terrainResult, buildingsResult] = await Promise.allSettled([
    loadGIS('terrain.json').then(terrain => {
      const sample = terrainSampler(terrain);
      if (world.nodes.some(point => sample(point) === null)) throw new Error('Terrain does not cover the road network');
      return {terrain, sample};
    }),
    includeBuildings ? loadGIS('buildings.geojson').then(data => {
      if (data.type !== 'FeatureCollection' || !Array.isArray(data.features)
          || data.features.some(feature => feature.geometry?.type !== 'Polygon'
            || !feature.geometry.coordinates?.length
            || !feature.geometry.coordinates.every(ring => Array.isArray(ring) && ring.length >= 4
              && ring.every(point => Array.isArray(point) && point.length >= 2 && point.every(Number.isFinite))))) {
        throw new Error('Invalid building footprints');
      }
      return data;
    }) : null,
  ]);
  if (terrainResult.status === 'rejected') {
    message(`Terrain assets unavailable (${terrainResult.reason.message}). Flat map active.`);
    return null;
  }
  if (buildingsResult.status === 'rejected') {
    message(`Building footprints unavailable (${buildingsResult.reason.message}).`);
  }
  const {terrain, sample} = terrainResult.value;
  let texture = null;
  try {
    texture = await loadImagery(terrain);
  } catch (error) {
    message(`Satellite imagery unavailable (${error.message}). Shaded terrain active.`);
  }
  return {terrain, sample, texture, buildings: buildingsResult.value ?? {features: []}};
}

export function buildVegetation(grid, image, points, edges, footprints, sample, town) {
  const raster = document.createElement('canvas');
  raster.width = raster.height = 384;
  const context = raster.getContext('2d', {willReadFrequently: true});
  context.drawImage(image, 0, 0, raster.width, raster.height);
  const {data} = context.getImageData(0, 0, raster.width, raster.height);
  const width = grid.dx * (grid.width - 1), depth = grid.dz * (grid.height - 1);

  // Screen out the mapped roads and footprint envelopes with a small buffer.
  const spacing = 20, stride = Math.ceil(width / spacing) + 2;
  const blocked = new Set();
  const reserve = (minX, minZ, maxX, maxZ, margin) => {
    const column = x => Math.floor((x - grid.x) / spacing);
    const row = z => Math.floor((z - grid.z) / spacing);
    for (let z = row(minZ - margin); z <= row(maxZ + margin); z++) {
      for (let x = column(minX - margin); x <= column(maxX + margin); x++) blocked.add(z * stride + x);
    }
  };
  for (const [a, b] of edges) {
    const [x, , z] = points[a], [endX, , endZ] = points[b];
    const steps = Math.ceil(Math.hypot(endX - x, endZ - z) / spacing);
    for (let step = 0; step <= steps; step++) {
      const t = step / Math.max(1, steps), px = x + (endX - x) * t, pz = z + (endZ - z) * t;
      reserve(px, pz, px, pz, 19);
    }
  }
  for (const ring of footprints) {
    const x = ring.map(point => point[0]), z = ring.map(point => point[2]);
    reserve(Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z), 10);
  }

  let seed = 2713;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const sites = [];
  const planted = new Set();
  // Sentinel colour guides scenery only. It cannot locate individual trees.
  const addTree = (u, v, heightScale) => {
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return;
    const i = 4 * (Math.floor(v * raster.height) * raster.width + Math.floor(u * raster.width));
    const [red, green, blue] = data.subarray(i, i + 3);
    if (green < red + 6 || green < blue + 12 || red < blue || green < 31) return;
    const x = u * width, z = v * depth;
    const cell = Math.floor(z / spacing) * stride + Math.floor(x / spacing);
    if (blocked.has(cell) || planted.has(cell)) return;
    const y = sample(grid.x + x, grid.z + z);
    if (y < 4) return;
    planted.add(cell);
    sites.push([grid.x + x, y, grid.z + z, (7 + random() * 9) * heightScale, random()]);
  };
  for (let row = 0; row < 49; row++) for (let column = 0; column < 52; column++) {
    addTree((column + random()) / 52, (row + random()) / 49, 1);
  }
  // Add closer scenery along green verges without occupying a mapped road or building.
  for (const [a, b] of edges) {
    if (sites.length >= 2100) break;
    const [x, , z] = points[a], [endX, , endZ] = points[b];
    const inTown = town && Math.hypot(x - town.x, z - town.z) < 800;
    if (random() > (inTown ? 0.42 : 0.14)) continue;
    const dx = endX - x, dz = endZ - z;
    const length = Math.hypot(dx, dz);
    if (!length) continue;
    const side = random() < 0.5 ? -1 : 1;
    const offset = side * (32 + 28 * random()) / length;
    addTree((x + dx / 2 - dz * offset - grid.x) / width,
      (z + dz / 2 + dx * offset - grid.z) / depth, 0.8);
  }

  const canopy = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshLambertMaterial(), sites.length);
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.42, 0.62, 1, 5),
    new THREE.MeshLambertMaterial({color: '#64503a'}), sites.length);
  const instance = new THREE.Object3D();
  const colors = ['#385c32', '#436a3e', '#507243', '#2d553b'].map(color => new THREE.Color(color));
  sites.forEach(([x, y, z, height, variant], i) => {
    instance.rotation.y = variant * Math.PI * 2;
    instance.position.set(x, y + height * 0.29, z);
    instance.scale.set(1, height * 0.58, 1);
    instance.updateMatrix();
    trunk.setMatrixAt(i, instance.matrix);
    instance.position.y = y + height * 0.69;
    instance.scale.set(height * 0.35, height * 0.4, height * 0.35);
    instance.updateMatrix();
    canopy.setMatrixAt(i, instance.matrix);
    canopy.setColorAt(i, colors[Math.floor(variant * colors.length)]);
  });
  canopy.name = 'Illustrative tree canopy';
  trunk.name = 'Illustrative tree trunks';
  return {meshes: [canopy, trunk], count: sites.length};
}
