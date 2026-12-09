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

export async function loadLandscape(world, message) {
  const [terrainResult, buildingsResult] = await Promise.allSettled([
    loadGIS('terrain.json').then(terrain => {
      const sample = terrainSampler(terrain);
      if (world.nodes.some(point => sample(point) === null)) throw new Error('Terrain does not cover the road network');
      return {terrain, sample};
    }),
    loadGIS('buildings.geojson').then(data => {
      if (data.type !== 'FeatureCollection' || !Array.isArray(data.features)
          || data.features.some(feature => feature.geometry?.type !== 'Polygon'
            || !feature.geometry.coordinates?.length
            || !feature.geometry.coordinates.every(ring => Array.isArray(ring) && ring.length >= 4
              && ring.every(point => Array.isArray(point) && point.length >= 2 && point.every(Number.isFinite))))) {
        throw new Error('Invalid building footprints');
      }
      return data;
    }),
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

export function buildVegetation(grid, image, points, edges, footprints, sample) {
  const raster = document.createElement('canvas');
  raster.width = raster.height = 256;
  const context = raster.getContext('2d', {willReadFrequently: true});
  context.drawImage(image, 0, 0, raster.width, raster.height);
  const {data} = context.getImageData(0, 0, raster.width, raster.height);
  const width = grid.dx * (grid.width - 1), depth = grid.dz * (grid.height - 1);

  // Screen out the mapped roads and footprint envelopes with a small buffer.
  const spacing = 24, stride = Math.ceil(width / spacing) + 2;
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
  // Sentinel colour guides scenery only. It cannot locate individual trees.
  for (let row = 0; row < 49; row++) for (let column = 0; column < 52; column++) {
    const u = (column + random()) / 52, v = (row + random()) / 49;
    const i = 4 * (Math.floor(v * raster.height) * raster.width + Math.floor(u * raster.width));
    const [red, green, blue] = data.subarray(i, i + 3);
    if (green < red + 6 || green < blue + 12 || red < blue || green < 31) continue;
    const x = u * width, z = v * depth;
    if (blocked.has(Math.floor(z / spacing) * stride + Math.floor(x / spacing))) continue;
    const y = sample(grid.x + x, grid.z + z);
    if (y < 4) continue;
    sites.push([grid.x + x, y, grid.z + z, 7 + random() * 9, random()]);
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
