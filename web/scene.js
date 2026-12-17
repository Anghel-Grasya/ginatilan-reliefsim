import {loadFinishes, finishMesh, CONCRETE, METAL} from './materials.js';
import {paintedMesh, box, makeVehicle, transferBuilding} from './models.js';
import * as THREE from 'three';
import {OrbitControls} from '../vendor/OrbitControls.js';
import {projection, polygons, ROAD_STYLES} from './geo.mjs';
import {buildingHeight, drapePolygon} from './terrain.mjs';
import {addHouse, buildVegetation} from './landscape.js';

const vector = coordinates => new THREE.Vector3(...coordinates);
const ROAD_LIFT = 0.24;
// Flat GIS fills sit 0.4 m above the grid. Keep the original flat overlay order.
const FLAT_ROAD_LIFT = 0.9;
const SITE_RADIUS = 8, SITE_STROKE = 1.5;
// Scale enlarged presentation symbols together. Graph coordinates stay in metres.
const LIVE_SCALE = .56;
const ROAD_CASING = '#46413a';

function roadMaterial(color, depthOrder) {
  return new THREE.MeshBasicMaterial({color, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -depthOrder, polygonOffsetUnits: -depthOrder});
}
const VEHICLE_COLORS = ['#ffb64d', '#40d5ff', '#f378a4', '#a2ed71', '#b5a1ff',
  '#fff278', '#77d7c0', '#fa9475', '#c7e2ff', '#df9df0'];

// A hypothetical transfer bay faces the selected road node. Never replace an
// OSM footprint or imply an access road. Omit the prop if we cannot fit it.
function stagingBay(view, node, depot) {
  const origin = vector(view.points[node]);
  const {grid, points, world, buildingBounds = [], treeSites = []} = view;
  if (!grid || !view.context.buildings.features.length) return null;
  const radius = depot ? 13 : 8;
  const nearby = world.edges.filter(([a,b]) => Math.min(points[a][0], points[b][0]) <= origin.x + 60
    && Math.max(points[a][0], points[b][0]) >= origin.x - 60
    && Math.min(points[a][2], points[b][2]) <= origin.z + 60
    && Math.max(points[a][2], points[b][2]) >= origin.z - 60);
  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI / 6;
    const center = origin.clone().addScaledVector(new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)), -radius - 10);
    const {x,z} = center;
    const bounds = new THREE.Box3().setFromCenterAndSize(center, new THREE.Vector3(2*radius, 2000, 2*radius));
    if (buildingBounds.some(box => box.intersectsBox(bounds)) || view.bayBounds.some(box => box.intersectsBox(bounds))
        || treeSites.some(([u,,v]) => Math.hypot(u-x,v-z) < radius + 4)) continue;
    if (nearby.some(([a,b]) => new THREE.Line3(vector(points[a]), vector(points[b]))
        .closestPointToPoint(center, true, new THREE.Vector3()).distanceTo(center) < radius + 8)) continue;
    const heights = [center, bounds.min, bounds.max, new THREE.Vector3(bounds.min.x,0,bounds.max.z),
      new THREE.Vector3(bounds.max.x,0,bounds.min.z)].map(p => view.context.sample(view.project.toGeographic(p)));
    const high = Math.max(...heights), low = Math.min(...heights);
    if (heights.includes(null) || low < 0 || high - low > 2.8) continue;
    const depth = high - low + .5;
    const stair = center.clone().lerp(origin, (depot ? 10 : 6) / (radius + 10));
    const drop = Math.max(.1, high + .1 - view.sampleLocal(stair.x, stair.z));
    const mesh = transferBuilding(depot, depth, view.finishes, drop, depot && view.models?.warehouse);
    mesh.rotation.y = angle;
    mesh.position.set(x, high + .1, z);
    mesh.name = depot ? 'Illustrative warehouse' : 'Illustrative receiving canopy';
    view.bayBounds.push(new THREE.Box3().setFromObject(mesh));
    view.facilities.add(mesh);
    return mesh.position;
  }
  return null;
}

// Join each chamfered pavement edge to the DEM with a sloping gravel apron.
// Interpolate the fall after clipping so the outer edge follows every DEM facet.
function addShoulder(shoulder, corners, a, b, width, grid) {
  const outer = corners.map(([x, z], i) => {
    const end = i < 4 ? a : b;
    return [x + (x - end[0]) * 3 / width, z + (z - end[2]) * 3 / width];
  });
  for (let i = 0; i < corners.length; i++) {
    const j = (i + 1) % corners.length;
    const [x, z] = corners[i], dx = corners[j][0] - x, dz = corners[j][1] - z;
    const across = (px, pz) => dx * (pz - z) - dz * (px - x);
    const span = across(...outer[i]);
    if (!span) continue;
    // Tuck the inside edge under the pavement. At a bend the next
    // segment crosses this apron, so coplanar gravel would show through.
    const inset = (p, q) => p.map((v, axis) => v + (v - q[axis]) * .04);
    const strip = drapePolygon([inset(corners[i], outer[i]), inset(corners[j], outer[j]),
      outer[j], outer[i]], grid, ROAD_LIFT);
    for (const [px, py, pz] of strip) {
      const t = THREE.MathUtils.clamp(across(px, pz) / span, 0, 1);
      shoulder.positions.push(px, py - .04 - t * (ROAD_LIFT - .06), pz);
      shoulder.uv.push(t, 0);
    }
  }
}

function ribbonGeometry(segments, width, grid, shoulder = null) {
  const uv = [], ends = [];
  const vertices = [];
  for (const [a, b] of segments) {
    const dx = b[0] - a[0], dz = b[2] - a[2];
    const length = Math.hypot(dx, dz);
    if (!length) continue;
    const half = width / (2 * length), cap = Math.min(width * 0.25, length / 2) / length;
    const x = -dz * half, z = dx * half;
    // Chamfer the enlarged road ends for close perspective views. The
    // original centreline and DEM triangle clipping are shared with GIS.
    const corners = shoulder ? [
      [a[0] + x, a[2] + z], [a[0] - z*.86 + x*.5, a[2] + x*.86 + z*.5],
      [a[0] - z*.86 - x*.5, a[2] + x*.86 - z*.5], [a[0] - x, a[2] - z],
      [b[0] - x, b[2] - z], [b[0] + z*.86 - x*.5, b[2] - x*.86 - z*.5],
      [b[0] + z*.86 + x*.5, b[2] - x*.86 + z*.5], [b[0] + x, b[2] + z],
    ] : [
      [a[0] - dx * cap + x, a[2] - dz * cap + z],
      [a[0] - dx * cap - x, a[2] - dz * cap - z],
      [b[0] + dx * cap - x, b[2] + dz * cap - z],
      [b[0] + dx * cap + x, b[2] + dz * cap + z],
    ];
    const surface = grid ? drapePolygon(corners, grid, ROAD_LIFT)
      : [corners[0], corners[1], corners[2], corners[0], corners[2], corners[3]].map(([x, z]) => [x, FLAT_ROAD_LIFT, z]);
    if (shoulder) addShoulder(shoulder, corners, a, b, width, grid);
    for (const point of surface) {
      vertices.push(...point);
      if (shoulder) {
        const lateral = ((point[0] - a[0]) * -dz + (point[2] - a[2]) * dx) / length;
        uv.push(lateral / (width / 2), width / 2);
        // Interpolate distance to each end independently, even on long DEM facets.
        const along = ((point[0] - a[0]) * dx + (point[2] - a[2]) * dz) / length;
        const start = shoulder.junctions.get(a), end = shoulder.junctions.get(b);
        ends.push(start ? along - start : 100, end ? length - along - end : 100);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  if (shoulder) {
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setAttribute('roadEnds', new THREE.Float32BufferAttribute(ends, 2));
  }
  return geometry;
}

function removeContents(group) {
  for (const child of [...group.children]) {
    child.traverse(object => {
      if (object.isInstancedMesh) object.dispose();
      object.geometry?.dispose();
      if (Array.isArray(object.material)) object.material.forEach(m => m.dispose());
      else object.material?.dispose();
    });
    group.remove(child);
  }
}

export class GISScene {
  constructor(canvas, labelLayer, world, onPick, context = null, {terrainInspection = false, perspective = terrainInspection, rural = false} = {}) {
    this.canvas = canvas;
    this.labelLayer = labelLayer;
    this.world = world;
    this.project = projection(world.metadata.origin);
    this.context = context;
    this.rural = rural;
    const sample = context?.sample ?? (() => 0);
    this.elevation = coordinate => sample(coordinate) ?? 0;
    this.sampleLocal = (x, z) => this.elevation(this.project.toGeographic([x, 0, z]));
    this.points = world.nodes.map(p => this.project.toLocal(p));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(context ? '#152a34' : '#102337');
    this.renderer = new THREE.WebGLRenderer({canvas, antialias: true, alpha: false});
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera = perspective ? new THREE.PerspectiveCamera(40, 1, 1, 100000)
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
    this.scene.add(this.roadLayer, this.boundaryLayer, this.scenery, this.routeLayer, this.blockLayer,
      this.facilities, this.vehicleLayer);
    if (rural) this.finishes = loadFinishes(this);
    this.buildGround();
    this.buildRoads();
    if (!terrainInspection && context?.buildings.features.length) this.buildBuildings(context.buildings);
    if (!terrainInspection && context?.texture) {
      const vegetation = buildVegetation(this.grid, context.texture, this.points, world.edges,
        this.buildingFootprints ?? [], this.sampleLocal, this.town, rural);
      if (rural) this.treeSites = vegetation.sites;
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
      const canPick = event.button === 0 ? onPick : event.button === 2 && this.onContextPick;
      this.down = canPick && event.isPrimary ? [event.clientX, event.clientY, event.button] : null;
    });
    const moved = event => this.down && Math.hypot(event.clientX - this.down[0], event.clientY - this.down[1]) > 5;
    canvas.addEventListener('pointermove', event => { if (moved(event)) this.down = null; });
    canvas.addEventListener('pointerup', event => {
      const pickOnRelease = this.down && event.isPrimary && event.button === this.down[2] && !moved(event);
      this.down = null;
      if (!pickOnRelease) return;
      if (event.button === 2) {
        const marker = this.pickSite(event.clientX, event.clientY);
        if (marker) return marker.onContext();
      }
      const selection = this.pick(event.clientX, event.clientY);
      if (event.button === 2) {
        if (selection) this.onContextPick(selection);
      } else if (selection || this.reportEmptyPicks) {
        onPick(selection);
      }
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
      this.prepareCamera?.();
      this.camera.updateMatrixWorld();
      this.updateLabels();
      if (this.placeLabels) this.updatePlaceLabels();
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
    this.terrainMesh.name = this.context.source + ' at 1× in metres';
    this.frameBounds.expandByPoint(new THREE.Vector3(xMin, low, zMin));
    this.frameBounds.expandByPoint(new THREE.Vector3(xMax, high, zMax));
    this.scene.add(this.terrainMesh);
  }

  buildBuildings(data) {
    const vertices = [], colors = [], surfaces = [], cells = new Map();
    const walls = ['#b2afa2', '#cbc3ac', '#dad2be'].map(value => new THREE.Color(value));
    const roofs = ['#9d7464', '#a09f8d', '#b89a86', '#797e77'].map(value => new THREE.Color(value));
    const tagged = new THREE.Color('#82bbcb');
    this.buildingFootprints = [];
    this.buildingBounds = [];
    this.roofHeights = new Map();
    for (const [index, feature] of data.features.entries()) {
      const rings = feature.geometry.coordinates;
      const local = rings.map(ring => ring.map(c => this.project.toLocal(c)));
      this.buildingFootprints.push(local[0]);
      const paths = local.map(ring => ring.map(([x, , z]) => new THREE.Vector2(x, -z)));
      const shape = new THREE.Shape(paths[0]);
      shape.holes = paths.slice(1).map(path => new THREE.Path(path));
      const {height, basis} = buildingHeight(feature.properties ?? {});
      const ground = rings[0].map(this.elevation);
      // Long walls can cross low terrain between their two mapped corners.
      if (this.rural) for (let i = 1; i < local[0].length; i++) {
        const [x, , z] = local[0][i - 1], [u, , v] = local[0][i];
        const steps = Math.ceil(Math.hypot(u - x, v - z) / 4);
        for (let j = 1; j < steps; j++) ground.push(this.sampleLocal(x + (u - x) * j / steps, z + (v - z) * j / steps));
      }
      const base = Math.min(...ground) - 1;
      const depth = Math.max(...ground) + height - base;
      const [anchor] = local[0];
      const key = `${Math.floor(anchor[0] / 500)},${Math.floor(anchor[2] / 500)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(anchor);
      if (this.rural) {
        const bounds = new THREE.Box3().setFromArray(local[0].flat());
        bounds.min.y = base;
        bounds.max.y = base + depth;
        this.roofHeights.set(feature.id, bounds.max.y);
        this.buildingBounds.push(bounds);
        if (local.length === 1 && local[0].length === 5 && !basis.startsWith('OSM height')
            && addHouse(local[0], base, base + depth, height, index, feature.properties, vertices, colors, surfaces)) continue;
      }
      const geometry = new THREE.ExtrudeGeometry(shape, {depth, bevelEnabled: false, steps: 1});
      geometry.rotateX(-Math.PI / 2);
      geometry.translate(0, base, 0);
      const positions = geometry.getAttribute('position');
      const wall = walls[index % walls.length];
      const roof = basis.startsWith('OSM height') ? tagged : roofs[index % roofs.length];
      for (const {start, count, materialIndex} of geometry.groups) {
        const color = materialIndex === 1 ? wall : roof;
        for (let i = start; i < start + count; i++) {
          surfaces.push(materialIndex === 1 ? CONCRETE : METAL);
          vertices.push(positions.getX(i), positions.getY(i), positions.getZ(i));
          colors.push(color.r, color.g, color.b);
        }
      }
      geometry.dispose();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const mesh = this.rural ? finishMesh(geometry, this.finishes, surfaces)
      : new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({vertexColors: true}));
    mesh.name = 'OSM buildings with illustrative roofs';
    mesh.castShadow = true;
    mesh.receiveShadow = this.rural;
    this.scenery.add(mesh);

    const cluster = [...cells.values()].reduce((largest, cell) => cell.length > largest.length ? cell : largest, []);
    this.town = vector(cluster.reduce((sum, p) => sum.map((v, i) => v + p[i] / cluster.length), [0, 0, 0]));
    this.town.y = this.sampleLocal(this.town.x, this.town.z);
    this.addLabel('Ginatilan town centre', this.town.clone().add(new THREE.Vector3(0, 48, 0)), 'town-label');

    // Live inspections can refocus this cached shadow map for nearby structures.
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
    const shoulder = this.rural && this.grid ? {positions: [], uv: [], junctions: new Map()} : null;
    if (shoulder) {
      const connections = new Map();
      for (const [a, b, , type] of this.world.edges) for (const node of [a, b]) {
        const point = this.points[node];
        const other = this.points[node === a ? b : a];
        const direction = vector(other).sub(vector(point)).normalize();
        const previous = connections.get(point);
        const radius = Math.max(previous?.radius ?? 0, ROAD_STYLES[type].width * LIVE_SCALE / 2);
        // Keep the verge through gentle bends. Blend only sharp turns and junctions.
        if (previous && (previous.count > 1 || previous.type !== type || previous.direction.dot(direction) > -.88)) {
          shoulder.junctions.set(point, radius);
        }
        connections.set(point, {direction, radius, type, count: (previous?.count ?? 0) + 1});
      }
    }
    const casing = [];
    for (const [type, style] of Object.entries(ROAD_STYLES)) {
      const segments = this.world.edges.filter(e => e[3] === type).map(e => [this.points[e[0]], this.points[e[1]]]);
      if (!shoulder) {
        const outline = ribbonGeometry(segments, style.width + 5, this.grid);
        casing.push(outline.getAttribute('position').array);
        outline.dispose();
      }
      const mesh = new THREE.Mesh(ribbonGeometry(segments, style.width * (this.rural ? LIVE_SCALE : 1), this.grid, shoulder), roadMaterial(style.color, 2));
      mesh.name = `GIS roads: ${type}`;
      this.roadLayer.add(mesh);
    }
    if (shoulder) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(shoulder.positions, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(shoulder.uv, 2));
      const gravel = roadMaterial(ROAD_CASING, 1);
      // A slope-dependent depth bias can pull the steep ends of a shoulder
      // through a neighbouring road at a junction, especially in Follow.
      gravel.polygonOffsetFactor = 0;
      this.roadLayer.add(new THREE.Mesh(geometry, gravel));
      return;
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
    this.overlay(this.blockLayer, segments, '#ff536e', this.rural ? 6 : 35, 6);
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
        if (this.rural) part[0].scale(.38,.38,.38);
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
    this.bayBounds = [];
    this.siteWays = new Set(sites.flatMap(site => site.facility ? [site.facility.id] : []));
    for (const label of this.labels.filter(item => item.facility)) label.element.remove();
    this.labels = this.labels.filter(item => !item.facility);
    for (const site of sites) {
      const {node, point, name, color, onSelect, onContext, shortName} = site;
      if (node === null && !point) continue;
      const [x, , z] = node === null ? this.project.toLocal(point) : this.points[node];
      const elevation = this.sampleLocal(x, z);
      if (this.rural) {
        // The dock stripes are symbols at the road stop, never a driveway to the building.
        const marks = [-1,1].flatMap(side => [-1,1].map(end =>
          [[x + end*1.6,0,z + side * 2], [x + end*2.15,0,z + side * 2]]));
        this.facilities.add(new THREE.Mesh(ribbonGeometry(marks, .16, this.grid), roadMaterial(color, 7)));
        if (!site.facility && !site.unresolved && site.kind !== 'Alternative depot') {
          site.bay = stagingBay(this, node, site.kind === 'Depot');
        }
      } else {
        const perimeter = Array.from({length: 24}, (_, i) => {
          const angle = i / 24 * Math.PI * 2;
          return [x + SITE_RADIUS * Math.cos(angle), 0, z + SITE_RADIUS * Math.sin(angle)];
        });
        const segments = perimeter.map((at, i) => [at, perimeter[(i + 1) % perimeter.length]]);
        // Keep the marker open so a parked truck can occupy the actual connected node.
        this.facilities.add(new THREE.Mesh(ribbonGeometry(segments, SITE_STROKE, this.grid), roadMaterial(color, 5)));
      }
      // Resolve the building by way ID. A manual receiver stays on its road
      // node even when there is space for an illustrative off-road canopy.
      let anchor = new THREE.Vector3(x, elevation + (this.camera.isPerspectiveCamera ? 6 : 72), z);
      if (site.facility) {
        const {id, point} = site.facility;
        const top = this.rural ? this.roofHeights?.get(id) ?? this.elevation(point) : this.elevation(point) + 72;
        anchor = vector(this.project.toLocal(point, top));
      } else if (this.rural) {
        anchor.y = this.roadSurface(x, z);
        if (site.bay && site.kind === 'Depot') anchor = site.bay.clone().add(new THREE.Vector3(0, 7, 0));
      }
      const label = this.addLabel(name, anchor, 'facility-label', true, onSelect, onContext);
      if (this.rural || (this.camera.isPerspectiveCamera && onSelect)) {
        const caption = document.createElement('span');
        caption.textContent = name;
        label.element.replaceChildren(caption);
        label.element.title = name;
      }
      if (this.rural) {
        const warehouse = site.bay && site.kind === 'Depot';
        const source = site.facility ? 'Mapped building' : warehouse ? 'Illustrative site' : 'Road node';
        const detail = site.facility ? site.facility.type + ' · ' + site.facility.metres.toFixed(1) + ' m to stop'
          : warehouse ? 'Illustrative warehouse' : site.unresolved ? 'Unconfirmed · node ' + node : 'Hypothetical · node ' + node;
        label.element.firstElementChild.dataset.detail = detail;
        label.element.dataset.source = source;
        label.element.title = [name, site.basis, detail, 'Road node ' + node].join(' · ');
      }
      label.node = node;
      label.element.style.setProperty('--facility-color', color);
      if (shortName) {
        label.element.dataset.shortName = shortName;
        label.element.setAttribute('aria-label', this.rural ? label.element.title : name);
      }
    }
    if (this.rural && this.models?.palm && this.grid) this.addSitePalms(sites);
    this.requestRender();
  }

  // A small instanced foreground layer. Test in plan view so a steep slope
  // cannot accidentally reduce the clearance from a building or road.
  addSitePalms(sites) {
    if (this.sitePalms) {
      this.scenery.remove(this.sitePalms);
      this.sitePalms.dispose();
    }
    const {geometry, material} = this.models.palm;
    const trees = new THREE.InstancedMesh(geometry, material, 8);
    trees.name = 'Illustrative coconut palms';
    trees.castShadow = true;
    trees.count = 0;
    const instance = new THREE.Object3D();
    const occupied = [...(this.buildingBounds ?? []), ...this.bayBounds];
    const locations = [];
    for (const site of sites) {
      if (trees.count === 8) break;
      const center = site.bay ?? (site.facility && vector(this.project.toLocal(site.facility.point)));
      if (!center) continue;
      const roads = this.world.edges.filter(([a,b]) => {
        const [x,,z] = this.points[a], [u,,v] = this.points[b];
        return Math.min(x,u) < center.x+55 && Math.max(x,u) > center.x-55
          && Math.min(z,v) < center.z+55 && Math.max(z,v) > center.z-55;
      }).map(([a,b]) => new THREE.Line3(vector(this.points[a]),vector(this.points[b])));
      const first = trees.count;
      for (let i=0; i<16 && trees.count < Math.min(first+4,8); i++) {
        const angle = 2.4*i + .6;
        const r = i < 8 ? 18 : 27;
        const x = center.x + r*Math.cos(angle), z = center.z + r*Math.sin(angle);
        const point = new THREE.Vector3(x,0,z);
        const height = this.context.sample(this.project.toGeographic(point));
        if (height == null || height < 1 || occupied.some(({min,max}) =>
          x > min.x-8 && x < max.x+8 && z > min.z-8 && z < max.z+8)) continue;
        if (roads.some(line => line.closestPointToPoint(point,true,new THREE.Vector3()).distanceTo(point)<18)
            || locations.some(p => p.distanceTo(point)<8)
            || this.treeSites?.some(([u,,v]) => Math.hypot(x-u,z-v)<8)) continue;
        locations.push(point);
        instance.position.set(x,height-.5,z);
        instance.rotation.y = angle;
        instance.scale.setScalar(9 + (i*3)%5);
        instance.updateMatrix();
        trees.setMatrixAt(trees.count++, instance.matrix);
      }
    }
    this.sitePalms = trees;
    this.scenery.add(trees);
  }

  setVehicles(fleet) {
    if (this.view === 'follow') this.setView('iso');
    removeContents(this.vehicleLayer);
    for (const {label} of this.vehicles.values()) label.element.remove();
    const vehicleLabels = new Set([...this.vehicles.values()].map(({label}) => label));
    this.labels = this.labels.filter(label => !vehicleLabels.has(label));
    this.vehicles.clear();
    const fleetWheels = new Map();
    for (const vehicle of fleet) {
      const color = VEHICLE_COLORS[(vehicle.id - 1) % VEHICLE_COLORS.length];
      const model = makeVehicle(vehicle.type, color, this.finishes, fleetWheels, this.models);
      if (this.rural) {
        model.scale.setScalar(.25);
        for (const key of ['axle','track','radius','badgeHeight']) model.userData[key] *= model.scale.x;
      }
      const label = this.addLabel(`V${vehicle.id}`, new THREE.Vector3(), 'vehicle-label');
      label.element.style.borderColor = color;
      label.element.style.color = color;
      label.vehicleId = vehicle.id;
      const phase = document.createElement('span');
      phase.className = 'vehicle-phase';
      label.element.append(phase);
      // Fan out the badges for vehicles sharing the same graph node.
      if (!this.rural) {
        label.element.style.setProperty('--vehicle-offset', `${(vehicle.id - (fleet.length + 1) / 2) * 25}px`);
      }
      this.vehicles.set(vehicle.id, {model, label, phase});
      this.vehicleLayer.add(model);
    }
    this.requestRender();
  }

  updateVehicles(poses) {
    for (const [id, {x, z, heading, status, loading, cargo, speedKph, liveFuelL, remainingFuelL}] of poses) {
      const vehicle = this.vehicles.get(id);
      const {model, label, phase} = vehicle;
      if (status === 'Outbound' || status === 'Returning') {
        const distance = Math.hypot(x - model.position.x, z - model.position.z);
        model.userData.roll?.(distance);
      }
      vehicle.status = status;
      const amount = status === 'Loading' ? loading : cargo;
      const metrics = [];
      if (Number.isFinite(speedKph)) metrics.push(`${speedKph.toFixed(1)} km/h`);
      if (Number.isFinite(liveFuelL)) metrics.push(`${liveFuelL.toFixed(2)} L spent`);
      if (Number.isFinite(remainingFuelL)) metrics.push(`${remainingFuelL.toFixed(2)} L remaining`);
      const badge = amount ? `${status} · ${amount} packs${metrics.length ? ` · ${metrics.join(' · ')}` : ''}`
        : `${status}${metrics.length ? ` · ${metrics.join(' · ')}` : ''}`;
      if (phase.textContent !== badge) {
        phase.textContent = badge;
        label.element.dataset.phase = status.toLowerCase();
      }
      const forwardX = Math.sin(heading), forwardZ = Math.cos(heading);
      const {axle, track: halfTrack} = model.userData;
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
    this.cameraMotion = null;
    if (this.view !== 'follow') {
      this.controls.update();
      this.followSnapshot = {...this.cameraPose(), view: this.view};
    }
    this.followed = id;
    this.view = 'follow';
    this.onFollowChange?.(true);
    this.controls.enabled = false;
    this.camera.zoom = Math.min(85, this.fittedHalfHeight / 148);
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
    const target = this.controls.target.copy(model.position).addScaledVector(forward, 40);
    this.camera.position.copy(model.position).addScaledVector(forward, -157);
    this.camera.position.x += Math.cos(this.chaseHeading) * 36;
    this.camera.position.z -= Math.sin(this.chaseHeading) * 36;
    this.camera.position.y = Math.max(model.position.y + 87,
      this.sampleLocal(this.camera.position.x, this.camera.position.z) + 55);
    this.camera.lookAt(target);
  }

  stopFollowing() {
    if (this.view !== 'follow') return;
    const snapshot = this.followSnapshot;
    this.followSnapshot = null;
    this.followed = null;
    this.controls.enabled = true;
    this.view = snapshot.view;
    this.camera.position.copy(snapshot.position);
    this.controls.target.copy(snapshot.target);
    this.camera.zoom = snapshot.zoom;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.controls.target);
    this.controls.update();
    this.onFollowChange?.(false);
    this.requestRender();
  }

  freeOrbit() {
    this.stopFollowing();
    this.cameraMotion = null;
    this.view = 'orbit';
    this.followed = null;
    this.controls.enabled = true;
    this.controls.update();
    this.requestRender();
  }

  addLabel(text, position, className, facility = false, onSelect, onContext) {
    const element = document.createElement(onSelect ? 'button' : 'span');
    if (onSelect) {
      element.type = 'button';
      element.addEventListener('click', onSelect);
    }
    if (onContext) {
      element.addEventListener('contextmenu', event => {
        event.preventDefault();
        onContext();
      });
    }
    element.className = `scene-label ${className}`;
    element.textContent = text;
    this.labelLayer.append(element);
    const label = {element, position, facility, onContext};
    this.labels.push(label);
    return label;
  }

  updateLabels() {
    const width = this.canvas.clientWidth, height = this.canvas.clientHeight;
    for (const label of this.labels) {
      const p = label.position.clone().project(this.camera);
      label.element.hidden = p.z < -1 || p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1
        || label.facility && !this.facilities.visible && label.node !== this.selectedSite
        || label.vehicleId && !this.vehicleLayer.visible
        || label.element.classList.contains('town-label') && (this.camera.zoom > 4 || !this.boundaryLayer.visible);
      if (label.facility) label.element.classList.toggle('place-selected',
        this.selectedSite != null && label.node === this.selectedSite);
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

  // Flat GIS preview only. The dashed offset never enters the route layer.
  previewBuilding(place, buildings) {
    if (!this.buildingPreview) {
      this.buildingPreview = new THREE.Group();
      this.scene.add(this.buildingPreview);
    }
    const preview = this.buildingPreview;
    removeContents(preview);
    const footprint = place?.id && buildings?.features?.find(f => f.id === place.id);
    if (!footprint) return;
    const local = p => vector(this.project.toLocal(p, 3));
    for (const ring of footprint.geometry.coordinates) {
      preview.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ring.map(local)),
        new THREE.LineBasicMaterial({color:'#80ffdc'})));
    }
    if (!place.eligible) return;
    const access = local(this.world.nodes[place.node]);
    const offset = new THREE.BufferGeometry().setFromPoints([local(place.point), access]);
    preview.add(new THREE.Line(offset, new THREE.LineDashedMaterial({
      color:'#ffd278', dashSize:3, gapSize:2,
    })).computeLineDistances());
    const stop = new THREE.Mesh(new THREE.RingGeometry(3,5,24), roadMaterial('#ffd278', 6));
    stop.rotation.x = -Math.PI / 2;
    stop.position.copy(access);
    preview.add(stop);
  }

  addPlaces(places, inspect) {
    this.placesVisible = true;
    this.placeLabels = [...places.areas, ...places.landmarks, ...places.schools].map(place => {
      const [x, , z] = this.project.toLocal(place.point);
      const position = new THREE.Vector3(x, this.sampleLocal(x, z) + (place.id ? 14 : 3), z);
      const element = document.createElement(inspect ? 'button' : 'span');
      element.className = place.id ? 'landmark-label' : 'area-label';
      element.textContent = place.name;
      element.title = place.name + (place.id ? ' · OpenStreetMap landmark' : ' · Indicative barangay');
      if (inspect) {
        element.type = 'button';
        element.onclick = () => inspect(place);
      }
      this.labelLayer.prepend(element);
      return {place, position, element};
    });
    if (inspect && this.camera.isOrthographicCamera) {
      // One dashed line object in the flat GIS, outside picking and route layers.
      const lines = [];
      for (const area of places.areas) for (const polygon of polygons(area.geometry)) {
        for (const ring of polygon) for (let i = 1; i < ring.length; i++) {
          lines.push(...this.project.toLocal(ring[i - 1], 1), ...this.project.toLocal(ring[i], 1));
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
      this.areaLines = new THREE.LineSegments(geometry, new THREE.LineDashedMaterial({
        color: '#b9ece0', transparent: true, opacity: .68, dashSize: 48, gapSize: 34,
      }));
      this.areaLines.computeLineDistances();
      this.areaLines.visible = false;
      this.scene.add(this.areaLines);
    }
    this.requestRender();
  }

  updatePlaceLabels() {
    const width = this.canvas.clientWidth, height = this.canvas.clientHeight;
    const distance = this.controls.getDistance();
    const perspective = this.camera.isPerspectiveCamera;
    const placed = this.labels.filter(l => !l.element.hidden).map(({element}) => ({
      x: parseFloat(element.style.left), y: parseFloat(element.style.top) - (parseFloat(element.style.getPropertyValue('--lift')) || 0) - 14,
      half: width < 600 ? 30 : 86,
    }));
    const zoom = perspective ? this.span / distance : this.camera.zoom;
    const overview = zoom < 1.7;
    const labels = this.focusedPlace ? [...this.placeLabels].sort((a, b) =>
      Number(b.place === this.focusedPlace) - Number(a.place === this.focusedPlace)) : this.placeLabels;
    for (const {place, position, element} of labels) {
      element.hidden = true;
      const selected = this.focusedPlace === place;
      element.classList.toggle('place-selected', selected);
      const preview = !perspective && zoom >= 8 && this.buildingPreview?.children.length;
      if (!selected) {
        if (preview || (place.type === 'School building' && (perspective || zoom < 8))) continue;
        if (this.facilities.visible && this.siteWays?.has(place.id)) continue;
        if (!this.placesVisible || (place.id ? this.landmarkNames : this.areaNames) === false) continue;
        if (perspective && distance < 400 && !place.id) continue;
        if (perspective && distance < 1200 && position.distanceTo(this.camera.position) > distance + 350) continue;
      }
      const p = position.clone().project(this.camera);
      let x = (1 + p.x) * width / 2;
      const y = (1 - p.y) * height / 2;
      const dot = place.id && overview && this.focusedPlace !== place;
      const half = dot ? 13 : place.name.length * (place.id ? 3.5 : 3.8) + 12;
      if (preview && selected) x += (x < width/2 + 1 ? 1 : -1) * (half + 30);
      if (Math.abs(p.z) > 1 || x < half || x > width - half || y < 18 || y > height - 18) continue;
      if (this.labelObstructed?.(x, y, half)) continue;
      if (!selected && placed.some(a => Math.abs(a.x - x) < a.half + half && Math.abs(a.y - y) < 31)) continue;
      element.classList.toggle('dot', Boolean(dot));
      element.hidden = false;
      element.style.left = x + 'px';
      element.style.top = y + 'px';
      placed.push({x, y, half});
    }
  }

  cameraPose() {
    return {position: this.camera.position.clone(), target: this.controls.target.clone(), zoom: this.camera.zoom};
  }

  restorePose({position, target, zoom}) {
    this.cameraMotion = null;
    this.controls.target.copy(target);
    this.camera.position.copy(position);
    this.camera.zoom = zoom;
    this.camera.lookAt(target);
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.requestRender();
  }

  startCameraMotion(from) {
    if (this.reduceMotion.matches || document.documentElement.dataset.motion === "reduced") return;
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
    this.controls.enabled = true;
    this.followed = null;
    this.followSnapshot = null;
    this.onFollowChange?.(false);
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
    return this.grid ? this.sampleLocal(x, z) + ROAD_LIFT : FLAT_ROAD_LIFT;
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

  // The 2D site rings sit on the canvas below the clickable name buttons.
  pickSite(clientX, clientY) {
    if (!this.camera.isOrthographicCamera || !this.facilities.visible) return null;
    const rect = this.canvas.getBoundingClientRect();
    const scale = rect.height * this.camera.zoom / (this.camera.top - this.camera.bottom);
    let distance = Math.max(12, (SITE_RADIUS + SITE_STROKE / 2) * scale);
    let nearest = null;
    for (const label of this.labels) {
      if (!label.facility || !label.onContext || label.element.hidden) continue;
      const point = label.position.clone().project(this.camera);
      const x = rect.left + (1 + point.x) * rect.width / 2;
      const y = rect.top + (1 - point.y) * rect.height / 2;
      const offset = Math.hypot(clientX - x, clientY - y);
      if (offset <= distance) {
        nearest = label;
        distance = offset;
      }
    }
    return nearest;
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
