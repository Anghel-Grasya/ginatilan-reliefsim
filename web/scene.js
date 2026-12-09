import * as THREE from 'three';
import {OrbitControls} from '../vendor/OrbitControls.js';
import {projection, polygons, ROAD_STYLES} from './geo.mjs';
import {buildingHeight, drapePolygon} from './terrain.mjs';
import {buildVegetation} from './landscape.js';

const vector = coordinates => new THREE.Vector3(...coordinates);
const ROAD_LIFT = 0.9;
const ROAD_CASING = '#46413a';
const WHEEL_X = 5.2, AXLE_Z = 8;

function roadMaterial(color, depthOrder, opacity = 1) {
  return new THREE.MeshBasicMaterial({color, side: THREE.DoubleSide, transparent: opacity < 1,
    opacity, polygonOffset: true, polygonOffsetFactor: -depthOrder, polygonOffsetUnits: -depthOrder});
}
const VEHICLE_COLORS = ['#ffb64d', '#40d5ff', '#f378a4', '#a2ed71', '#b5a1ff',
  '#fff278', '#77d7c0', '#fa9475', '#c7e2ff', '#df9df0'];

function makeVehicle(type, color) {
  const model = new THREE.Group();
  const paint = new THREE.MeshLambertMaterial({color});
  const trim = new THREE.MeshLambertMaterial({color: '#172332'});
  const glass = new THREE.MeshLambertMaterial({color: '#a4e4f6'});
  const box = (material, width, height, length, y, z) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, length), material);
    mesh.position.set(0, y, z);
    model.add(mesh);
  };
  box(trim, 10, 2, 26, 3, 0);
  if (type === 'truck') {
    box(paint, 11, 9, 15, 8, -5);
    box(paint, 10, 7, 8, 7, 8);
    box(glass, 8, 2.2, 0.4, 8.4, 12.05);
  } else {
    box(paint, 11, 4, 25, 5, 0);
    box(glass, 8, 3, 11, 8, 1);
    if (type === 'motorcycle') model.scale.set(0.35, 0.72, 0.52);
    else model.scale.set(0.8, 0.75, 0.85);
  }
  for (const z of [-AXLE_Z, AXLE_Z]) for (const x of [-WHEEL_X, WHEEL_X]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.55, 1.9, 10), trim);
    wheel.position.set(x, 2.6, z);
    wheel.rotation.z = Math.PI / 2;
    model.add(wheel);
  }
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 12),
    new THREE.MeshBasicMaterial({color: '#111820', opacity: 0.24, transparent: true, depthWrite: false}));
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(7, 16, 1);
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
  constructor(canvas, labelLayer, world, onPick, context = null) {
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
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 100000);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.minZoom = 0.5;
    this.controls.maxZoom = 100;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
    this.scene.add(new THREE.HemisphereLight('#edf6ff', '#758176', 1.7));
    this.sun = new THREE.DirectionalLight('#fff0db', 2.0);
    this.sun.position.set(-5500, 5200, 3500);
    this.scene.add(this.sun, this.sun.target);
    this.labels = [];
    this.routeLayer = new THREE.Group();
    this.blockLayer = new THREE.Group();
    this.facilities = new THREE.Group();
    this.vehicleLayer = new THREE.Group();
    this.vehicles = new Map();
    this.scene.add(this.routeLayer, this.blockLayer, this.facilities, this.vehicleLayer);
    this.buildGround();
    this.buildRoads();
    if (context?.buildings.features.length) this.buildBuildings(context.buildings);
    if (context?.texture) {
      const vegetation = buildVegetation(this.grid, context.texture.image, this.points, world.edges,
        this.buildingFootprints ?? [], this.sampleLocal);
      this.scene.add(...vegetation.meshes);
      this.trees = vegetation.count;
    }
    this.setView('iso');
    this.observe = new ResizeObserver(() => this.resize());
    this.observe.observe(canvas.parentElement);
    this.resize();
    canvas.addEventListener('pointerdown', event => {
      if (event.button === 0) this.down = [event.clientX, event.clientY];
    });
    canvas.addEventListener('pointerup', event => {
      const down = this.down;
      this.down = null;
      if (!down || event.button !== 0 || Math.hypot(event.clientX - down[0], event.clientY - down[1]) > 5) return;
      const selection = this.pick(event.clientX, event.clientY);
      if (selection) onPick(selection);
    });
    canvas.addEventListener('pointercancel', () => { this.down = null; });
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      document.getElementById('sceneStatus').textContent = 'WebGL context lost. Reload the page to restore the scene.';
    });
    // OrbitControls damping emits changes until settled; idle views consume no frames.
    this.controls.addEventListener('change', () => this.requestRender());
    this.requestRender();
  }

  requestRender() {
    if (this.pendingRender) return;
    this.pendingRender = requestAnimationFrame(() => {
      this.pendingRender = null;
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
      this.scene.add(grid);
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
          this.scene.add(fill);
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
          this.scene.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({
            color: '#83ccc3', transparent: true, opacity: 0.72,
          })));
        }
      }
    }
    const north = box.min.z - 180;
    this.addLabel('N', new THREE.Vector3(this.center.x, this.sampleLocal(this.center.x, north) + 28, north),
      'north-label');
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
    this.scene.add(mesh);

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
    this.setView('iso');
    this.camera.position.add(this.town.clone().sub(this.controls.target));
    this.controls.target.copy(this.town);
    this.camera.zoom = Math.min(18, this.fittedHalfHeight / 505);
    this.camera.updateProjectionMatrix();
    this.controls.update();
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
      this.scene.add(mesh);
    }
    const vertices = new Float32Array(casing.reduce((total, positions) => total + positions.length, 0));
    let offset = 0;
    for (const positions of casing) {
      vertices.set(positions, offset);
      offset += positions.length;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
    this.scene.add(new THREE.Mesh(geometry, roadMaterial(ROAD_CASING, 1)));
  }

  overlay(group, segments, color, width, depthOrder, opacity) {
    removeContents(group);
    if (segments.length) {
      const mesh = new THREE.Mesh(ribbonGeometry(segments, width, this.grid), roadMaterial(color, depthOrder, opacity));
      mesh.renderOrder = depthOrder;
      group.add(mesh);
    }
    this.requestRender();
  }

  showRoute(nodes) {
    this.overlay(this.routeLayer, nodes.slice(1).map((n, i) => [this.points[nodes[i]], this.points[n]]),
      '#15f1ad', 15, 3, 0.83);
  }

  showBlocks(blocks) {
    this.overlay(this.blockLayer, [...blocks].map(id => {
      const [a, b] = this.world.edges[id];
      return [this.points[a], this.points[b]];
    }), '#ff536e', 35, 4, 1);
  }

  showFacilities(start, end) {
    this.showSites([
      {node: start, name: 'Warehouse · illustrative', color: '#64f4bd', depot: true},
      {node: end, name: 'Receiving point · illustrative', color: '#ffd278'},
    ]);
  }

  showSites(sites, keepVisible = false) {
    this.keepFacilities = keepVisible;
    this.facilities.visible = keepVisible || this.vehicles.size === 0;
    removeContents(this.facilities);
    for (const label of this.labels.filter(item => item.facility)) label.element.remove();
    this.labels = this.labels.filter(item => !item.facility);
    for (const {node, point, name, color, depot} of sites) {
      if (node === null && !point) continue;
      const [x, , z] = node === null ? this.project.toLocal(point) : this.points[node];
      const elevation = this.sampleLocal(x, z);
      if (keepVisible) {
        // Leave the graph node clear so a truck can occupy the marked site.
        const ring = new THREE.Mesh(new THREE.RingGeometry(43, 53, 24), new THREE.MeshBasicMaterial({color}));
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(x, elevation + 13, z);
        this.facilities.add(ring);
      } else {
        const material = new THREE.MeshLambertMaterial({color});
        const base = new THREE.Mesh(depot
          ? new THREE.BoxGeometry(95, 75, 75) : new THREE.CylinderGeometry(45, 45, 75, 16), material);
        base.position.set(x, elevation + 45, z);
        this.facilities.add(base);
        const pin = new THREE.Mesh(new THREE.ConeGeometry(38, 50, 4), material.clone());
        pin.position.set(x, elevation + 108, z);
        this.facilities.add(pin);
      }
      this.addLabel(name, new THREE.Vector3(x, elevation + (keepVisible ? 75 : 165), z), 'facility-label', true);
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
    this.facilities.visible = this.keepFacilities || fleet.length === 0;
    for (const vehicle of fleet) {
      const color = VEHICLE_COLORS[(vehicle.id - 1) % VEHICLE_COLORS.length];
      const model = makeVehicle(vehicle.type, color);
      const label = this.addLabel(`V${vehicle.id}`, new THREE.Vector3(), 'vehicle-label');
      label.element.style.borderColor = color;
      label.element.style.color = color;
      // Keep badges legible when trucks share a node, without moving the trucks.
      label.element.style.translate = `${(vehicle.id - (fleet.length + 1) / 2) * 22}px 9px`;
      this.vehicles.set(vehicle.id, {model, label});
      this.vehicleLayer.add(model);
    }
    this.requestRender();
  }

  updateVehicles(poses) {
    for (const [id, {x, z, heading}] of poses) {
      const vehicle = this.vehicles.get(id);
      const {model, label} = vehicle;
      const forwardX = Math.sin(heading), forwardZ = Math.cos(heading);
      const axle = AXLE_Z * model.scale.z, halfTrack = WHEEL_X * model.scale.x;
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
      label.position.y += 19 + 4 * (id - 1);
    }
    if (this.view === 'follow') this.updateChaseCamera();
    this.requestRender();
  }

  followVehicle(id) {
    if (!this.vehicles.has(id)) return;
    this.followed = id;
    this.view = 'follow';
    this.controls.enabled = false;
    this.camera.zoom = Math.min(85, this.fittedHalfHeight / 122);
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
    const target = this.controls.target.copy(model.position).addScaledVector(forward, 28);
    this.camera.position.copy(model.position).addScaledVector(forward, -140);
    this.camera.position.y = Math.max(model.position.y + 110,
      this.sampleLocal(this.camera.position.x, this.camera.position.z) + 55);
    this.camera.lookAt(target);
  }

  freeOrbit() {
    this.view = 'orbit';
    this.followed = null;
    this.controls.enabled = true;
    this.controls.update();
    this.requestRender();
  }

  addLabel(text, position, className, facility = false) {
    const element = document.createElement('span');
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
        || label.element.classList.contains('town-label') && this.camera.zoom > 4;
      label.element.style.left = `${(p.x + 1) / 2 * width}px`;
      label.element.style.top = `${(1 - p.y) / 2 * height}px`;
    }
  }

  setView(mode) {
    this.controls.enabled = true;
    this.followed = null;
    this.controls.reset();
    this.controls.target.copy(this.center);
    this.camera.position.copy(this.center).add(mode === 'top'
      ? new THREE.Vector3(0, this.span * 2, 0.01)
      : new THREE.Vector3(-this.span * 0.86, this.span * 1.1, this.span * 0.93));
    this.camera.zoom = 1;
    this.camera.lookAt(this.center);
    this.controls.update();
    this.camera.updateMatrixWorld();
    let halfWidth = 0, halfHeight = 0;
    const {min, max} = this.frameBounds;
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
      const viewport = new THREE.Vector3(x, y, z).applyMatrix4(this.camera.matrixWorldInverse);
      halfWidth = Math.max(halfWidth, Math.abs(viewport.x));
      halfHeight = Math.max(halfHeight, Math.abs(viewport.y));
    }
    this.fitExtents = {halfWidth, halfHeight};
    this.resize();
    this.controls.saveState();
    this.view = mode;
    this.requestRender();
  }

  zoom(factor) {
    this.camera.zoom = THREE.MathUtils.clamp(this.camera.zoom * factor, 0.5, 100);
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  resize() {
    const width = Math.max(1, this.canvas.clientWidth), height = Math.max(1, this.canvas.clientHeight);
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    const halfHeight = Math.max(this.fitExtents.halfHeight, this.fitExtents.halfWidth / aspect) * 1.055;
    this.fittedHalfHeight = halfHeight;
    this.camera.left = -halfHeight * aspect;
    this.camera.right = halfHeight * aspect;
    this.camera.top = halfHeight;
    this.camera.bottom = -halfHeight;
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
