import * as THREE from 'three';
import {OrbitControls} from '../vendor/OrbitControls.js';
import {projection, polygons, ROAD_STYLES} from './geo.mjs';
import {buildingHeight, drapePolygon} from './terrain.mjs';
import {buildVegetation} from './landscape.js';

const vector = coordinates => new THREE.Vector3(...coordinates);
const ROAD_LIFT = 0.9;
const ROAD_CASING = '#46413a';
const WHEEL_X = 5.2, AXLE_Z = 8;

function roadMaterial(color, depthOrder) {
  return new THREE.MeshBasicMaterial({color, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -depthOrder, polygonOffsetUnits: -depthOrder});
}
const VEHICLE_COLORS = ['#ffb64d', '#40d5ff', '#f378a4', '#a2ed71', '#b5a1ff',
  '#fff278', '#77d7c0', '#fa9475', '#c7e2ff', '#df9df0'];

function paintedMesh(parts) {
  const positions = [], colors = [];
  for (const [shape, shade] of parts) {
    const triangles = shape.index ? shape.toNonIndexed() : shape;
    const vertices = triangles.getAttribute('position');
    const color = new THREE.Color(shade);
    for (let i = 0; i < vertices.count; i++) {
      positions.push(vertices.getX(i), vertices.getY(i), vertices.getZ(i));
      colors.push(color.r, color.g, color.b);
    }
    if (triangles !== shape) triangles.dispose();
    shape.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({vertexColors: true}));
}

const box = (color, width, height, length, x, y, z) =>
  [new THREE.BoxGeometry(width, height, length).translate(x, y, z), color];

function makeVehicle(type, color) {
  const model = new THREE.Group();
  const trim = '#233443', glass = '#3a5d71';
  const body = [box(trim, 9.7, 1.8, 26, 0, 3, 0)];
  const cab = (z, width = 10.1, height = 7.2, length = 8.4) => {
    body.push(
      box(color, width, height, length, 0, 7.25, z),
      box(glass, width * 0.82, height * 0.32, 0.16, 0, 9, z + length / 2 + 0.08),
      box(glass, 0.16, height * 0.34, length * 0.62, width / 2 + 0.08, 8.6, z),
      box(glass, 0.16, height * 0.34, length * 0.62, -width / 2 - 0.08, 8.6, z),
    );
  };
  const cargoBox = (length = 15, height = 8.8, z = -4.9) => {
    body.push(box('#e4e8e7', 11, height, length, 0, 8, z),
      box(color, 11.15, 1.6, length + 0.1, 0, 7.6, z),
      box('#b9c9cc', 0.18, height - 1, 0.16, 0, 8, z - length / 2));
  };
  const flatbed = (length = 13, z = -5.2, railHeight = 2.5) => {
    body.push(box(trim, 10.2, 1.1, length, 0, 4.8, z));
    for (const side of [-1, 1]) {
      body.push(box(color, 0.55, railHeight, length, side * 4.9, 5.8, z),
        box(color, 9.8, railHeight, 0.55, 0, 5.8, z - length / 2));
    }
  };

  if (type === 'truck' || type === 'six_wheeler') {
    cargoBox(15, 8.8, -4.9);
    cab(7.65);
  } else if (type === 'elf_van') {
    cargoBox(15, 8, -2.6);
    cab(7.6, 10.5, 6.8, 8.2);
  } else if (type === 'l300') {
    body.push(box(color, 10.4, 6.2, 13.5, 0, 6.7, -1.6));
    cab(6.6, 10.4, 6.1, 8.2);
    body.push(box(glass, 0.16, 2.7, 7.2, 5.28, 8.3, -1.8),
      box(glass, 0.16, 2.7, 7.2, -5.28, 8.3, -1.8));
  } else if (type === 'elf_dropside') {
    flatbed(14, -4.8, 2.7);
    cab(7.6);
    body.push(box(color, 10, 0.7, 0.6, 0, 6.1, 2.4));
  } else if (type === 'hilux') {
    flatbed(9, -7, 2.2);
    cab(4.5, 9.4, 6.4, 8);
  } else if (type === 'innova') {
    body.push(box(color, 10.4, 5.7, 25, 0, 6.4, 0),
      box(color, 9.5, 2.8, 17, 0, 9.8, -0.5),
      box(glass, 9.3, 3.2, 0.16, 0, 8.8, 12.58),
      box(glass, 0.16, 3, 14, 5.28, 8.6, -0.3),
      box(glass, 0.16, 3, 14, -5.28, 8.6, -0.3));
  } else if (type === 'vios' || type === 'car') {
    body.push(box(color, 10.5, 4.4, 25, 0, 5.3, 0),
      box(color, 8.6, 3.5, 13, 0, 8.6, -0.5),
      box(glass, 8, 2.6, 0.16, 0, 9, 6.08),
      box(glass, 0.16, 2.3, 7.7, 4.38, 8.9, -0.5),
      box(glass, 0.16, 2.3, 7.7, -4.38, 8.9, -0.5));
  } else if (type === 'motorcycle') {
    body.push(box(color, 3.4, 2.5, 8, 0, 4.7, 0),
      box(trim, 2.2, 4.6, 3.8, 0, 7.1, 0),
      box(glass, 3.2, 2.2, 0.16, 0, 8.2, 2),
      box('#fff1bc', 2.2, 1.1, 0.2, 0, 5, 4.1));
  } else {
    throw new Error(`Unsupported 3D vehicle type: ${type}`);
  }

  model.add(paintedMesh(body));
  const wheels = [];
  const motorcycle = type === 'motorcycle';
  const axles = type === 'six_wheeler' ? [-AXLE_Z, 0, AXLE_Z] : [-AXLE_Z, AXLE_Z];
  const tracks = motorcycle ? [0] : [-WHEEL_X, WHEEL_X];
  const radius = motorcycle ? 2 : 2.55;
  for (const z of axles) for (const x of tracks) {
    const hub = Math.sign(x);
    const tire = new THREE.CylinderGeometry(radius, radius, motorcycle ? 1.2 : 1.9, 12).rotateZ(Math.PI / 2);
    const rim = new THREE.CylinderGeometry(radius * 0.55, radius * 0.55, 0.19, 10).rotateZ(Math.PI / 2)
      .translate(hub * 0.95, 0, 0);
    const wheel = paintedMesh([[tire, '#171c23'], [rim, '#a9bac4'],
      box('#ccd7d7', 0.12, radius * 0.72, 0.3, hub * 1.07, 0, 0),
      box('#ccd7d7', 0.12, 0.3, radius * 0.72, hub * 1.07, 0, 0)]);
    wheel.position.set(x, motorcycle ? 2 : 2.6, z);
    wheels.push(wheel);
    model.add(wheel);
  }
  const scale = {truck: 1.9, elf_van: 1.8, l300: 1.65, elf_dropside: 1.9,
    six_wheeler: 2, hilux: 1.7, innova: 1.65, vios: 1.6, car: 1.6, motorcycle: 1.5}[type];
  model.scale.setScalar(scale);
  model.userData.wheels = wheels;
  model.userData.wheelRadius = radius;
  model.userData.axle = AXLE_Z * scale;
  model.userData.halfTrack = (motorcycle ? 1.5 : WHEEL_X) * scale;
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 12),
    new THREE.MeshBasicMaterial({color: '#111820', opacity: 0.24, transparent: true, depthWrite: false}));
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(motorcycle ? 4 : 7, 16, 1);
  shadow.position.y = 0.035;
  model.add(shadow);
  return model;
}

function ribbonGeometry(segments, width, grid) {
  const vertices = [];
  for (const [a, b] of segments) {
    const dx = b[0] - a[0], dz = b[2] - a[2];
    const length = Math.hypot(dx, dz);
    if (!length) continue;
    const half = width / (2 * length), cap = Math.min(width * 0.25, length / 2) / length;
    const x = -dz * half, z = dx * half;
    const corners = [
      [a[0] - dx * cap + x, a[2] - dz * cap + z],
      [a[0] - dx * cap - x, a[2] - dz * cap - z],
      [b[0] + dx * cap - x, b[2] + dz * cap - z],
      [b[0] + dx * cap + x, b[2] + dz * cap + z],
    ];
    const surface = grid ? drapePolygon(corners, grid, ROAD_LIFT)
      : [corners[0], corners[1], corners[2], corners[0], corners[2], corners[3]].map(([x, z]) => [x, ROAD_LIFT, z]);
    for (const point of surface) vertices.push(...point);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  return geometry;
}

function removeContents(group) {
  for (const child of [...group.children]) {
    child.traverse(object => {
      object.geometry?.dispose();
      if (Array.isArray(object.material)) object.material.forEach(m => m.dispose());
      else object.material?.dispose();
    });
    group.remove(child);
  }
}

export class GISScene {
  constructor(canvas, labelLayer, world, onPick, context = null, {terrainInspection = false} = {}) {
    this.canvas = canvas;
    this.labelLayer = labelLayer;
    this.world = world;
    this.project = projection(world.metadata.origin);
    this.context = context;
    const sample = context?.sample ?? (() => 0);
    this.elevation = coordinate => sample(coordinate) ?? 0;
    this.sampleLocal = (x, z) => this.elevation(this.project.toGeographic([x, 0, z]));
    this.points = world.nodes.map(p => this.project.toLocal(p));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(context ? '#152a34' : '#102337');
    this.renderer = new THREE.WebGLRenderer({canvas, antialias: true, alpha: false});
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera = terrainInspection ? new THREE.PerspectiveCamera(40, 1, 1, 100000)
      : new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 100000);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.minZoom = 0.5;
    this.controls.maxZoom = 100;
    this.controls.minDistance = terrainInspection ? 50 : 0;
    this.controls.maxDistance = terrainInspection ? 80000 : Infinity;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
    this.scene.add(new THREE.HemisphereLight('#edf6ff', '#758176', 1.7));
    this.sun = new THREE.DirectionalLight('#fff0db', 2.0);
    this.sun.position.set(-5500, 5200, 3500);
    this.scene.add(this.sun, this.sun.target);
    this.labels = [];
    this.reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    this.roadLayer = new THREE.Group();
    this.boundaryLayer = new THREE.Group();
    this.scenery = new THREE.Group();
    this.routeLayer = new THREE.Group();
    this.blockLayer = new THREE.Group();
    this.facilities = new THREE.Group();
    this.vehicleLayer = new THREE.Group();
    this.vehicles = new Map();
    this.followSnapshot = null;
    this.scene.add(this.roadLayer, this.boundaryLayer, this.scenery, this.routeLayer, this.blockLayer,
      this.facilities, this.vehicleLayer);
    this.buildGround();
    this.buildRoads();
    if (!terrainInspection && context?.buildings.features.length) this.buildBuildings(context.buildings);
    if (!terrainInspection && context?.texture) {
      const vegetation = buildVegetation(this.grid, context.texture.image, this.points, world.edges,
        this.buildingFootprints ?? [], this.sampleLocal, this.town);
      this.scenery.add(...vegetation.meshes);
      this.trees = vegetation.count;
    }
    this.setMapMode(terrainInspection ? 'inspection' : 'simulation');
    this.setView('iso');
    this.observe = new ResizeObserver(() => this.resize());
    this.observe.observe(canvas.parentElement);
    this.resize();
    canvas.addEventListener('pointerdown', event => {
      this.cameraMotion = null;
      this.down = onPick && event.isPrimary && event.button === 0 ? [event.clientX, event.clientY] : null;
    });
    const moved = event => this.down && Math.hypot(event.clientX - this.down[0], event.clientY - this.down[1]) > 5;
    canvas.addEventListener('pointermove', event => { if (moved(event)) this.down = null; });
    canvas.addEventListener('pointerup', event => {
      const pickOnRelease = this.down && event.isPrimary && event.button === 0 && !moved(event);
      this.down = null;
      if (!pickOnRelease) return;
      const selection = this.pick(event.clientX, event.clientY);
      if (selection || this.reportEmptyPicks) onPick(selection);
    });
    canvas.addEventListener('pointercancel', () => { this.down = null; });
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      const status = document.getElementById('sceneStatus') || document.getElementById('mapStatus');
      if (status) status.textContent = 'WebGL context lost. Reload the page to restore the scene.';
    });
    // OrbitControls damping emits changes until settled; idle views consume no frames.
    this.controls.addEventListener('change', () => this.requestRender());
    this.requestRender();
  }

  requestRender() {
    if (this.pendingRender) return;
    this.pendingRender = requestAnimationFrame(now => {
      this.pendingRender = null;
      if (this.cameraMotion) this.animateCamera(now);
      if (this.controls.enabled) this.controls.update();
      this.camera.updateMatrixWorld();
      this.updateLabels();
      this.renderer.render(this.scene, this.camera);
      this.frames = (this.frames || 0) + 1;
    });
  }

  buildGround() {
    const boundaryPoints = this.world.boundary.features.flatMap(f =>
      polygons(f.geometry).flatMap(p => p.flatMap(ring => ring.map(c => this.project.toLocal(c)))));
    const box = new THREE.Box3().setFromPoints([...this.points, ...boundaryPoints].map(vector));
    this.frameBounds = box.clone();
    if (this.context) this.buildTerrain(this.context.terrain);
    this.center = this.frameBounds.getCenter(new THREE.Vector3());
    const size = this.frameBounds.getSize(new THREE.Vector3());
    this.span = Math.max(size.x, size.z);
    if (!this.context) {
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(this.span * 2.8, this.span * 2.8),
        new THREE.MeshLambertMaterial({color: '#162f3b', side: THREE.DoubleSide}));
      ground.rotation.x = -Math.PI / 2;
      ground.position.set(this.center.x, -1, this.center.z);
      this.scene.add(ground);
      const gridSize = Math.ceil(this.span * 2 / 1000) * 1000;
      const grid = new THREE.GridHelper(gridSize, gridSize / 1000, '#34515e', '#294651');
      this.flatMapDetails = new THREE.Group();
      this.flatMapDetails.add(grid);
      this.scene.add(this.flatMapDetails);
    }
    for (const feature of this.world.boundary.features) {
      for (const polygon of polygons(feature.geometry)) {
        if (!this.context) {
          const rings = polygon.map(ring => ring.map(c => {
            const [x, , z] = this.project.toLocal(c);
            return new THREE.Vector2(x, -z);
          }));
          const shape = new THREE.Shape(rings[0]);
          for (const hole of rings.slice(1)) shape.holes.push(new THREE.Path(hole));
          const fill = new THREE.Mesh(new THREE.ShapeGeometry(shape),
            new THREE.MeshLambertMaterial({color: '#264b46', side: THREE.DoubleSide}));
          fill.rotation.x = -Math.PI / 2;
          fill.position.y = 0.4;
          this.flatMapDetails.add(fill);
        }
        for (const ring of polygon) {
          const points = [];
          ring.slice(1).forEach((b, i) => {
            const a = ring[i];
            const steps = Math.max(1, Math.ceil(Math.hypot(...[b[0]-a[0], b[1]-a[1]]) * 111200 / 25));
            for (let j = 0; j < steps; j++) {
              const c = [a[0] + (b[0]-a[0])*j/steps, a[1] + (b[1]-a[1])*j/steps];
              points.push(vector(this.project.toLocal(c, this.elevation(c) + 3)));
            }
          });
          points.push(vector(this.project.toLocal(ring.at(-1), this.elevation(ring.at(-1)) + 3)));
          const geometry = new THREE.BufferGeometry().setFromPoints(points);
          this.boundaryLayer.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({
            color: '#83ccc3', transparent: true, opacity: 0.72,
          })));
        }
      }
    }
    const north = box.min.z - 180;
    this.addLabel('N', new THREE.Vector3(this.center.x, this.sampleLocal(this.center.x, north) + 28, north),
      'north-label');
  }

  setFlatImagery(context) {
    if (!this.flatMapDetails) return;
    if (context && !this.flatImagery) {
      const {west, east, north, south} = context.terrain.bounds;
      const [left, , top] = this.project.toLocal([west, north]);
      const [right, , bottom] = this.project.toLocal([east, south]);
      const geometry = new THREE.PlaneGeometry(right - left, bottom - top);
      const material = new THREE.MeshBasicMaterial({map: context.texture});
      this.flatImagery = new THREE.Mesh(geometry, material);
      this.flatImagery.rotation.x = -Math.PI / 2;
      this.flatImagery.position.set((left + right) / 2, 0, (top + bottom) / 2);
      this.scene.add(this.flatImagery);
    }
    if (this.flatImagery) this.flatImagery.visible = Boolean(context);
    this.flatMapDetails.visible = !context;
    this.requestRender();
  }

  buildTerrain(data) {
    const {west, east, north, south} = data.bounds;
    const [xMin, , zMin] = this.project.toLocal([west, north]);
    const [xMax, , zMax] = this.project.toLocal([east, south]);
    const dx = (xMax - xMin) / (data.width - 1), dz = (zMax - zMin) / (data.height - 1);
    this.grid = {...data, x: xMin, z: zMin, dx, dz};
    const vertices = [], colors = [], indices = [], uv = [];
    const color = new THREE.Color();
    let low = Infinity, high = -Infinity;
    for (let y = 0; y < data.height; y++) for (let x = 0; x < data.width; x++) {
      const h = data.heights[y * data.width + x];
      low = Math.min(low, h);
      high = Math.max(high, h);
      vertices.push(xMin + x * dx, h, zMin + y * dz);
      uv.push(x / (data.width - 1), 1 - y / (data.height - 1));
      color.setHSL(0.33 - Math.max(0, h) / 2800 * 0.18, 0.24, 0.24 + Math.max(0, h) / 3300);
      colors.push(color.r, color.g, color.b);
      if (x < data.width - 1 && y < data.height - 1) {
        const a = y * data.width + x, b = a + 1, c = a + data.width, d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const map = this.context.texture;
    if (map) map.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    this.terrainMesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({map, vertexColors: !map}));
    this.terrainMaterial = this.terrainMesh.material;
    this.analysisMaterial = new THREE.MeshLambertMaterial({color: '#253d47'});
    this.terrainMesh.receiveShadow = true;
    this.terrainMesh.name = 'Mapzen terrain at 1× in metres';
    this.frameBounds.expandByPoint(new THREE.Vector3(xMin, low, zMin));
    this.frameBounds.expandByPoint(new THREE.Vector3(xMax, high, zMax));
    this.scene.add(this.terrainMesh);
  }

  buildBuildings(data) {
    const vertices = [], colors = [], cells = new Map();
    const walls = ['#b2afa2', '#cbc3ac', '#dad2be'].map(value => new THREE.Color(value));
    const roofs = ['#9d7464', '#a09f8d', '#b89a86', '#797e77'].map(value => new THREE.Color(value));
    const tagged = new THREE.Color('#82bbcb');
    this.buildingFootprints = [];
    for (const [index, feature] of data.features.entries()) {
      const rings = feature.geometry.coordinates;
      const local = rings.map(ring => ring.map(c => this.project.toLocal(c)));
      this.buildingFootprints.push(local[0]);
      const paths = local.map(ring => ring.map(([x, , z]) => new THREE.Vector2(x, -z)));
      const shape = new THREE.Shape(paths[0]);
      shape.holes = paths.slice(1).map(path => new THREE.Path(path));
      const {height, basis} = buildingHeight(feature.properties ?? {});
      const ground = rings[0].map(this.elevation);
      const base = Math.min(...ground) - 1;
      const depth = Math.max(...ground) + height - base;
      const geometry = new THREE.ExtrudeGeometry(shape, {depth, bevelEnabled: false, steps: 1});
      geometry.rotateX(-Math.PI / 2);
      geometry.translate(0, base, 0);
      const positions = geometry.getAttribute('position');
      const wall = walls[index % walls.length];
      const roof = basis.startsWith('OSM height') ? tagged : roofs[index % roofs.length];
      for (const {start, count, materialIndex} of geometry.groups) {
        const color = materialIndex === 1 ? wall : roof;
        for (let i = start; i < start + count; i++) {
          vertices.push(positions.getX(i), positions.getY(i), positions.getZ(i));
          colors.push(color.r, color.g, color.b);
        }
      }
      geometry.dispose();
      const [anchor] = local[0];
      const key = `${Math.floor(anchor[0] / 500)},${Math.floor(anchor[2] / 500)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(anchor);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({vertexColors: true}));
    mesh.name = 'OSM buildings with illustrative roofs';
    mesh.castShadow = true;
    this.scenery.add(mesh);

    const cluster = [...cells.values()].reduce((largest, cell) => cell.length > largest.length ? cell : largest, []);
    this.town = vector(cluster.reduce((sum, p) => sum.map((v, i) => v + p[i] / cluster.length), [0, 0, 0]));
    this.town.y = this.sampleLocal(this.town.x, this.town.z);
    this.addLabel('Ginatilan town centre', this.town.clone().add(new THREE.Vector3(0, 48, 0)), 'town-label');

    // Bake a compact town-centre shadow map once. Vehicle playback does not rerender it.
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.sun.target.position.copy(this.town);
    this.sun.position.set(-750, 1050, 410).add(this.town);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, {left: -725, right: 725, bottom: -725, top: 725, near: 10, far: 3000});
    this.sun.shadow.normalBias = 0.55;
  }

  focusBuildings() {
    if (!this.town) return;
    const from = this.cameraPose();
    this.setView('iso');
    this.view = 'town';
    this.camera.position.add(this.town.clone().sub(this.controls.target));
    this.controls.target.copy(this.town);
    this.camera.zoom = Math.min(18, this.fittedHalfHeight / 505);
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.startCameraMotion(from);
    this.requestRender();
  }

  setMapMode(mode) {
    if (mode === 'satellite' && !this.context?.texture) return;
    const simulation = mode === 'simulation';
    const roads = mode !== 'satellite';
    this.mapMode = mode;
    this.roadLayer.visible = this.boundaryLayer.visible = this.routeLayer.visible =
      this.blockLayer.visible = this.facilities.visible = roads;
    this.scenery.visible = this.vehicleLayer.visible = simulation;
    if (this.terrainMesh) {
      this.terrainMesh.material = mode === 'roads' ? this.analysisMaterial : this.terrainMaterial;
      this.terrainMesh.receiveShadow = simulation;
    }
    // If the first render was in another mode, bake the shadow map when scenery becomes visible.
    this.sun.castShadow = simulation && Boolean(this.town);
    if (this.sun.castShadow && !this.sun.shadow.map) this.renderer.shadowMap.needsUpdate = true;
    this.requestRender();
  }

  buildRoads() {
    const casing = [];
    for (const [type, style] of Object.entries(ROAD_STYLES)) {
      const segments = this.world.edges.filter(e => e[3] === type).map(e => [this.points[e[0]], this.points[e[1]]]);
      const outline = ribbonGeometry(segments, style.width + 5, this.grid);
      casing.push(outline.getAttribute('position').array);
      outline.dispose();
      const mesh = new THREE.Mesh(ribbonGeometry(segments, style.width, this.grid), roadMaterial(style.color, 2));
      mesh.name = `GIS roads: ${type}`;
      this.roadLayer.add(mesh);
    }
    const vertices = new Float32Array(casing.reduce((total, positions) => total + positions.length, 0));
    let offset = 0;
    for (const positions of casing) {
      vertices.set(positions, offset);
      offset += positions.length;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
    this.roadLayer.add(new THREE.Mesh(geometry, roadMaterial(ROAD_CASING, 1)));
  }

  overlay(group, segments, color, width, depthOrder) {
    removeContents(group);
    if (segments.length) {
      const mesh = new THREE.Mesh(ribbonGeometry(segments, width, this.grid), roadMaterial(color, depthOrder));
      mesh.renderOrder = depthOrder;
      group.add(mesh);
    }
    this.requestRender();
  }

  showRoute(nodes) {
    this.showRoutes([nodes]);
  }

  showRoutes(paths) {
    const segments = paths.flatMap(nodes => nodes.slice(1).map((node, i) =>
      [this.points[nodes[i]], this.points[node]]));
    this.overlay(this.routeLayer, segments, '#35dc9c', 15, 3);
  }

  showBlocks(blocks) {
    const segments = [...blocks].map(id => {
      const [a, b] = this.world.edges[id];
      return [this.points[a], this.points[b]];
    });
    this.overlay(this.blockLayer, segments, '#ff536e', 35, 4);
    // Every closed link remains red. Drawing the first 64 signs bounds geometry for large selections.
    const signs = [];
    for (const [[aX, , aZ], [bX, , bZ]] of segments.slice(0, 64)) {
      const x = (aX + bX) / 2, z = (aZ + bZ) / 2;
      const base = this.roadSurface(x, z);
      const angle = Math.atan2(bX - aX, bZ - aZ);
      const parts = [box('#e83e54', 25, 5, 2, 0, 7.5, 0)];
      for (const side of [-1, 1]) {
        parts.push(box('#fcdfbe', 3.5, 5.2, 2.1, side * 7, 7.5, 0),
          box('#303744', 1.7, 7, 2.5, side * 10, 3.5, 0));
      }
      for (const part of parts) {
        part[0].rotateY(angle).translate(x, base, z);
        signs.push(part);
      }
    }
    if (signs.length) this.blockLayer.add(paintedMesh(signs));
    this.closureCount = segments.length;
  }

  showFacilities(start, end, unreachable = false) {
    this.showSites([
      {node: start, name: 'Warehouse · illustrative', color: '#8fbcff'},
      {node: end, name: unreachable ? 'Receiving point · unreachable' : 'Receiving point · illustrative',
        color: unreachable ? '#ff7d92' : '#ffd278'},
    ]);
  }

  showSites(sites) {
    removeContents(this.facilities);
    for (const label of this.labels.filter(item => item.facility)) label.element.remove();
    this.labels = this.labels.filter(item => !item.facility);
    for (const {node, point, name, color, onSelect, shortName} of sites) {
      if (node === null && !point) continue;
      const [x, , z] = node === null ? this.project.toLocal(point) : this.points[node];
      const elevation = this.sampleLocal(x, z);
      const perimeter = Array.from({length: 24}, (_, i) => {
        const angle = i / 24 * Math.PI * 2;
        return [x + 34 * Math.cos(angle), 0, z + 34 * Math.sin(angle)];
      });
      const segments = perimeter.map((at, i) => [at, perimeter[(i + 1) % perimeter.length]]);
      // Keep the marker open so a parked truck can occupy the actual connected node.
      this.facilities.add(new THREE.Mesh(ribbonGeometry(segments, 7, this.grid), roadMaterial(color, 5)));
      const label = this.addLabel(name, new THREE.Vector3(x, elevation + 72, z), 'facility-label', true, onSelect);
      label.element.style.setProperty('--facility-color', color);
      if (shortName) {
        label.element.dataset.shortName = shortName;
        label.element.setAttribute('aria-label', name);
      }
    }
    this.requestRender();
  }

  setVehicles(fleet) {
    if (this.view === 'follow') this.setView('iso');
    removeContents(this.vehicleLayer);
    for (const {label} of this.vehicles.values()) label.element.remove();
    const vehicleLabels = new Set([...this.vehicles.values()].map(({label}) => label));
    this.labels = this.labels.filter(label => !vehicleLabels.has(label));
    this.vehicles.clear();
    for (const vehicle of fleet) {
      const color = VEHICLE_COLORS[(vehicle.id - 1) % VEHICLE_COLORS.length];
      const model = makeVehicle(vehicle.type, color);
      const label = this.addLabel(`V${vehicle.id}`, new THREE.Vector3(), 'vehicle-label');
      label.element.style.borderColor = color;
      label.element.style.color = color;
      label.vehicleId = vehicle.id;
      const phase = document.createElement('span');
      phase.className = 'vehicle-phase';
      const telemetry = document.createElement('span');
      telemetry.className = 'vehicle-telemetry';
      label.element.append(phase, telemetry);
      // Fan out the badges for vehicles sharing the same graph node.
      label.element.style.setProperty('--vehicle-offset', `${(vehicle.id - (fleet.length + 1) / 2) * 25}px`);
      this.vehicles.set(vehicle.id, {model, label, phase, telemetry});
      this.vehicleLayer.add(model);
    }
    this.requestRender();
  }

  updateVehicles(poses) {
    for (const [id, {x, z, heading, status, loading, cargo, speedKph = 0, fuelL = 0}] of poses) {
      const vehicle = this.vehicles.get(id);
      const {model, label, phase, telemetry} = vehicle;
      if (status === 'Outbound' || status === 'Returning') {
        const distance = Math.hypot(x - model.position.x, z - model.position.z);
        for (const wheel of model.userData.wheels) {
          wheel.rotation.x = (wheel.rotation.x
            + distance / (model.userData.wheelRadius * model.scale.z)) % (Math.PI * 2);
        }
      }
      vehicle.status = status;
      const amount = status === 'Loading' ? loading : cargo;
      const badge = amount ? `${status} · ${amount} packs` : status;
      if (phase.textContent !== badge) {
        phase.textContent = badge;
        label.element.dataset.phase = status.toLowerCase();
      }
      const telemetryText = `Speed ${speedKph.toFixed(1)} km/h · Fuel ${fuelL.toFixed(2)} L`;
      if (telemetry.textContent !== telemetryText) telemetry.textContent = telemetryText;
      const forwardX = Math.sin(heading), forwardZ = Math.cos(heading);
      const {axle, halfTrack} = model.userData;
      const wheelHeight = (side, end) => this.sampleLocal(x + forwardZ * side + forwardX * end,
        z - forwardX * side + forwardZ * end);
      const frontLeft = wheelHeight(-halfTrack, axle), frontRight = wheelHeight(halfTrack, axle);
      const rearLeft = wheelHeight(-halfTrack, -axle), rearRight = wheelHeight(halfTrack, -axle);
      const along = (frontLeft + frontRight - rearLeft - rearRight) / (4 * axle);
      const across = (frontRight + rearRight - frontLeft - rearLeft) / (4 * halfTrack);
      const road = this.roadSurface(x, z);
      // Clear the higher wheel pair at a grid break while staying on the rendered road.
      const front = along * axle, right = across * halfTrack;
      const support = Math.max(road, ROAD_LIFT + Math.max(frontLeft - front + right,
        frontRight - front - right, rearLeft + front + right, rearRight + front - right));
      model.position.set(x, support, z);
      model.rotation.set(-Math.atan(along), heading, Math.atan(across), 'YXZ');
      vehicle.heading = heading;
      label.position.copy(model.position);
      label.position.y += 20;
    }
    if (this.view === 'follow') this.updateChaseCamera();
    this.requestRender();
  }

  followVehicle(id) {
    if (!this.vehicles.has(id)) return;
    if (this.view !== 'follow') {
      this.controls.update();
      this.followSnapshot = {...this.cameraPose(), up: this.camera.up.clone(), view: this.view};
      this.controls.saveState();
    }
    this.cameraMotion = null;
    this.followed = id;
    this.view = 'follow';
    this.controls.enabled = false;
    this.camera.up.set(0, 1, 0);
    this.camera.zoom = Math.min(55, this.fittedHalfHeight / 300);
    this.camera.updateProjectionMatrix();
    this.chaseHeading = this.vehicles.get(id).heading;
    this.updateChaseCamera();
    this.requestRender();
  }

  updateChaseCamera() {
    const {model, heading} = this.vehicles.get(this.followed);
    const delta = heading - this.chaseHeading;
    this.chaseHeading += 0.16 * Math.atan2(Math.sin(delta), Math.cos(delta));
    const forward = new THREE.Vector3(Math.sin(this.chaseHeading), 0, Math.cos(this.chaseHeading));
    const right = new THREE.Vector3(Math.cos(this.chaseHeading), 0, -Math.sin(this.chaseHeading));
    const target = this.controls.target.copy(model.position);
    target.y += 20;
    this.camera.position.copy(model.position)
      .addScaledVector(forward, -230)
      .addScaledVector(right, 45);
    this.camera.position.y = Math.max(model.position.y + 150,
      this.sampleLocal(this.camera.position.x, this.camera.position.z) + 70);
    this.camera.lookAt(target);
  }

  stopFollowing() {
    if (this.view !== 'follow') return;
    const snapshot = this.followSnapshot;
    this.followSnapshot = null;
    this.followed = null;
    this.controls.enabled = true;
    if (snapshot) {
      this.camera.position.copy(snapshot.position);
      this.camera.up.copy(snapshot.up);
      this.controls.target.copy(snapshot.target);
      this.camera.zoom = snapshot.zoom;
      this.camera.lookAt(this.controls.target);
      this.camera.updateProjectionMatrix();
      const damping = this.controls.enableDamping;
      this.controls.enableDamping = false;
      this.controls.update();
      this.controls.enableDamping = damping;
      this.controls.saveState();
      this.view = snapshot.view;
    } else {
      this.view = 'orbit';
      this.controls.update();
    }
    this.requestRender();
  }

  freeOrbit() {
    this.cameraMotion = null;
    this.view = 'orbit';
    this.followed = null;
    this.followSnapshot = null;
    this.controls.enabled = true;
    this.controls.update();
    this.requestRender();
  }

  addLabel(text, position, className, facility = false, onSelect) {
    const element = document.createElement(onSelect ? 'button' : 'span');
    if (onSelect) {
      element.type = 'button';
      element.addEventListener('click', onSelect);
    }
    element.className = `scene-label ${className}`;
    element.textContent = text;
    this.labelLayer.append(element);
    const label = {element, position, facility};
    this.labels.push(label);
    return label;
  }

  updateLabels() {
    const width = this.canvas.clientWidth, height = this.canvas.clientHeight;
    for (const label of this.labels) {
      const p = label.position.clone().project(this.camera);
      label.element.hidden = p.z < -1 || p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1
        || label.facility && !this.facilities.visible
        || label.vehicleId && !this.vehicleLayer.visible
        || label.element.classList.contains('town-label') && (this.camera.zoom > 4 || !this.boundaryLayer.visible);
      if (label.element.hidden) continue;
      if (label.vehicleId) {
        label.element.classList.toggle('is-followed', label.vehicleId === this.followed);
        label.element.classList.toggle('show-phase',
          label.vehicleId === (this.followed ?? this.vehicles.keys().next().value));
      }
      label.element.style.left = `${(p.x + 1) / 2 * width}px`;
      label.element.style.top = `${(1 - p.y) / 2 * height}px`;
    }
  }

  cameraPose() {
    return {position: this.camera.position.clone(), target: this.controls.target.clone(), zoom: this.camera.zoom};
  }

  startCameraMotion(from) {
    if (this.reduceMotion.matches) return;
    this.cameraMotion = {from, to: this.cameraPose(), start: performance.now()};
    this.animateCamera(this.cameraMotion.start);
  }

  animateCamera(now) {
    const {from, to, start} = this.cameraMotion;
    const t = THREE.MathUtils.clamp((now - start) / 250, 0, 1);
    const ease = t * t * (3 - 2 * t);
    this.camera.position.lerpVectors(from.position, to.position, ease);
    this.controls.target.lerpVectors(from.target, to.target, ease);
    this.camera.zoom = THREE.MathUtils.lerp(from.zoom, to.zoom, ease);
    this.camera.lookAt(this.controls.target);
    this.camera.updateProjectionMatrix();
    if (t === 1) this.cameraMotion = null;
    else this.requestRender();
  }

  setView(mode, smooth = false) {
    const from = smooth ? this.cameraPose() : null;
    this.cameraMotion = null;
    this.followSnapshot = null;
    this.controls.enabled = true;
    this.followed = null;
    this.controls.reset();
    this.controls.target.copy(this.center);
    const offset = mode === 'top' ? new THREE.Vector3(0, 2, 0.000001)
      : mode === 'side' ? new THREE.Vector3(-1, 0.24, 0.72)
        : new THREE.Vector3(-0.86, 1.1, 0.93);
    this.camera.position.copy(this.center).addScaledVector(offset, this.span);
    this.camera.zoom = 1;
    this.camera.lookAt(this.center);
    this.controls.update();
    this.camera.updateMatrixWorld();
    const perspective = this.camera.isPerspectiveCamera;
    const distance = this.controls.getDistance();
    const aspect = Math.max(1, this.canvas.clientWidth) / Math.max(1, this.canvas.clientHeight);
    const verticalSlope = perspective ? Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) : 0;
    let halfWidth = 0, halfHeight = 0, fitDistance = 0;
    const {min, max} = this.frameBounds;
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
      const viewport = new THREE.Vector3(x, y, z).applyMatrix4(this.camera.matrixWorldInverse);
      if (perspective) {
        // Each corner has a different depth. Fit against both sides of its view frustum.
        const edge = Math.max(Math.abs(viewport.x) / aspect, Math.abs(viewport.y));
        fitDistance = Math.max(fitDistance, distance + viewport.z + edge * 1.08 / verticalSlope);
      } else {
        halfWidth = Math.max(halfWidth, Math.abs(viewport.x));
        halfHeight = Math.max(halfHeight, Math.abs(viewport.y));
      }
    }
    if (perspective) {
      this.camera.position.sub(this.center).setLength(fitDistance).add(this.center);
      this.controls.update();
    } else {
      this.fitExtents = {halfWidth, halfHeight};
    }
    this.resize();
    this.controls.saveState();
    this.view = mode;
    if (from) this.startCameraMotion(from);
    this.requestRender();
  }

  zoom(factor) {
    this.cameraMotion = null;
    if (this.camera.isPerspectiveCamera) {
      const distance = THREE.MathUtils.clamp(this.controls.getDistance() / factor,
        this.controls.minDistance, this.controls.maxDistance);
      const target = this.controls.target;
      this.camera.position.sub(target).setLength(distance).add(target);
      this.controls.update();
    } else {
      this.camera.zoom = THREE.MathUtils.clamp(this.camera.zoom * factor, 0.5, 100);
      this.camera.updateProjectionMatrix();
    }
    this.requestRender();
  }

  resize() {
    const width = Math.max(1, this.canvas.clientWidth), height = Math.max(1, this.canvas.clientHeight);
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    if (this.camera.isPerspectiveCamera) {
      this.camera.aspect = aspect;
    } else {
      const halfHeight = Math.max(this.fitExtents.halfHeight, this.fitExtents.halfWidth / aspect) * 1.055;
      this.fittedHalfHeight = halfHeight;
      this.camera.left = -halfHeight * aspect;
      this.camera.right = halfHeight * aspect;
      this.camera.top = halfHeight;
      this.camera.bottom = -halfHeight;
    }
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  roadSurface(x, z) {
    return this.sampleLocal(x, z) + ROAD_LIFT;
  }

  projectRoadPoint(point, rect) {
    const [x, , z] = point;
    const projected = vector([x, this.roadSurface(x, z), z]).project(this.camera);
    return [(projected.x + 1) / 2 * rect.width, (1 - projected.y) / 2 * rect.height, projected.z];
  }

  roadNodeScreen(node) {
    const rect = this.canvas.getBoundingClientRect();
    const [x, y] = this.projectRoadPoint(this.points[node], rect);
    return [rect.left + x, rect.top + y];
  }

  pick(clientX, clientY) {
    if (!this.roadLayer.visible || this.cameraMotion) return null;
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left, y = clientY - rect.top;
    const projected = this.points.map(point => this.projectRoadPoint(point, rect));
    let best = null, distance = 18;
    this.world.edges.forEach(([a, b], edge) => {
      const p = projected[a], q = projected[b];
      if (p[2] < -1 || p[2] > 1 || q[2] < -1 || q[2] > 1) return;
      const dx = q[0] - p[0], dy = q[1] - p[1];
      const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(x - p[0] - t * dx, y - p[1] - t * dy);
      if (d < distance) {
        distance = d;
        best = {edge, node: t < 0.5 ? a : b};
      }
    });
    return best;
  }
}
