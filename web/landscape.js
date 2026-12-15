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

// Subtle, neutral grain under magnification. Hardware mipmaps average it out
// at map scales. This never changes terrain heights, land cover or route geometry.
function addSurfaceGrain(meshes) {
  const pixels = new Uint8Array(256 * 256);
  let seed = 13;
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pixels[i] = seed >>> 24;
  }
  const grain = new THREE.DataTexture(pixels, 256, 256, THREE.RedFormat);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.magFilter = THREE.LinearFilter;
  grain.minFilter = THREE.LinearMipmapLinearFilter;
  grain.generateMipmaps = true;
  grain.needsUpdate = true;
  for (const mesh of meshes) {
    mesh.material.onBeforeCompile = shader => {
      shader.uniforms.surfaceGrain = {value: grain};
      shader.vertexShader = 'varying vec2 ground;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\n ground = position.xz;');
      shader.fragmentShader = 'uniform sampler2D surfaceGrain; varying vec2 ground;\n' +
        shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
          float fine = texture2D(surfaceGrain, ground / 48.).r - .5;
          float broad = texture2D(surfaceGrain, ground / 390.).r - .5;
          diffuseColor.rgb *= 1. + .28 * fine + .14 * broad;`);
    };
  }
}

// Live playback only. Light the source grid in metres without changing a vertex or UV.
export function lightLandscape(view) {
  const {scene, sun, grid, terrainMesh, span, center} = view;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(60000, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      vertexShader: `
        varying vec3 ray;
        void main() {
          ray = position;
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        }`,
      fragmentShader: `
        varying vec3 ray;
        void main() {
          vec3 d = normalize(ray);
          float t = smoothstep(0., 0.34, d.y);
          vec3 sky = mix(vec3(.539,.716,.753), vec3(.078,.32,.59), pow(t,.48));
          float glow = pow(max(0.,dot(d,normalize(vec3(-.65,.28,-.7)))),9.);
          sky += vec3(.48,.29,.10)*glow*smoothstep(0.,.17,d.y);
          gl_FragColor = vec4(sky,1.);
          #include <colorspace_fragment>
        }`,
    }));
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);
  scene.fog = new THREE.Fog('#c2dce1', 1000, 20000);
  scene.children.find(light => light.isHemisphereLight).intensity = 1.35;
  sun.color.set('#fff0ce');
  sun.intensity = 3.65;
  sun.position.copy(sun.target.position).add(new THREE.Vector3(-740, 630, -930));
  if (!grid) return;
  addSurfaceGrain([terrainMesh, ...view.roadLayer.children]);

  // Ambient shading from nearby ridges, baked once. No displacement or synthetic hills.
  const {width, height, heights} = grid;
  const shade = terrainMesh.geometry.getAttribute('color');
  const mapped = Boolean(view.context.texture);
  for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
    const i = row * width + col, h = heights[i];
    let shelter = 0;
    for (const [u, v] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      let horizon = 0;
      for (const step of [1, 3, 7, 15]) {
        const x = col + u * step, z = row + v * step;
        if (x < 0 || x >= width || z < 0 || z >= height) continue;
        horizon = Math.max(horizon, (heights[z * width + x] - h) / (step * (u ? grid.dx : grid.dz)));
      }
      shelter += Math.atan(horizon);
    }
    const gain = Math.max(.48, 1 - shelter * .26);
    if (mapped) shade.setXYZ(i, gain * 1.36, gain * 1.26, gain * 1.26);
    else shade.setXYZ(i, gain * shade.getX(i), gain * shade.getY(i), gain * shade.getZ(i));
  }
  terrainMesh.material.vertexColors = true;
  terrainMesh.material.needsUpdate = true;

  // A dark, gridded survey base marks the extent of the available raster.
  const base = new THREE.Mesh(new THREE.PlaneGeometry(span * 12, span * 12),
    new THREE.MeshBasicMaterial({color: '#123446'}));
  base.rotation.x = -Math.PI / 2;
  base.position.set(center.x, -46, center.z);
  const lines = new THREE.GridHelper(40000, 80, '#598898', '#598898');
  lines.material.transparent = true;
  lines.material.opacity = .22;
  lines.position.copy(base.position);
  lines.position.y += 1;
  scene.add(base, lines);
  const edge = [], colors = [];
  const positions = terrainMesh.geometry.getAttribute('position');
  const rim = [];
  for (let x = 0; x < width; x++) rim.push(x);
  for (let z = 1; z < height; z++) rim.push(z * width + width - 1);
  for (let x = width - 2; x >= 0; x--) rim.push((height - 1) * width + x);
  for (let z = height - 2; z >= 0; z--) rim.push(z * width);
  for (const [i, a] of rim.entries()) {
    const b = rim[(i + 1) % rim.length];
    for (const [id, top] of [[a,1],[a,0],[b,1],[a,0],[b,0],[b,1]]) {
      edge.push(positions.getX(id), top ? heights[id] : -47, positions.getZ(id));
      colors.push(...(top ? [.062,.124,.125] : [.009,.029,.05]));
    }
  }
  const sides = new THREE.BufferGeometry();
  sides.setAttribute('position', new THREE.Float32BufferAttribute(edge, 3));
  sides.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  terrainMesh.add(new THREE.Mesh(sides, new THREE.MeshBasicMaterial({vertexColors: true, side: THREE.DoubleSide})));
}
