import * as THREE from 'three';
import {OrbitControls} from '../vendor/OrbitControls.js';
import {projection, polygons, ROAD_STYLES} from './geo.mjs';
import {terrainSampler, buildingHeight} from './terrain.mjs';

const vector = coordinates => new THREE.Vector3(...coordinates);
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
  for (const z of [-8, 8]) for (const x of [-5.2, 5.2]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.55, 1.9, 10), trim);
    wheel.position.set(x, 2.6, z);
    wheel.rotation.z = Math.PI / 2;
    model.add(wheel);
  }
  return model;
}

function ribbonGeometry(segments, width, height, sample = () => 0) {
  const vertices = [];
  for (const [a, b] of segments) {
    const dx = b[0] - a[0], dz = b[2] - a[2];
    const length = Math.hypot(dx, dz) || 1;
    const x = -dz / length * width / 2, z = dx / length * width / 2;
    // Subdivide long graph links for draping; never create or renumber graph IDs.
    const steps = Math.ceil(length / 25);
    const point = (t, side) => {
      const px = a[0] + dx * t + x * side, pz = a[2] + dz * t + z * side;
      return [px, sample(px, pz) + height, pz];
    };
    for (let i = 0; i < steps; i++) {
      const p = point(i / steps, 1), q = point(i / steps, -1);
      const r = point((i + 1) / steps, 1), s = point((i + 1) / steps, -1);
      vertices.push(...p, ...q, ...r, ...q, ...s, ...r);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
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
    const sample = context ? terrainSampler(context.terrain) : () => 0;
    this.elevation = coordinate => sample(coordinate) ?? 0;
    this.sampleLocal = (x, z) => this.elevation(this.project.toGeographic([x, 0, z]));
    this.points = world.nodes.map(p => this.project.toLocal(p));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#102337');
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
    this.scene.add(new THREE.HemisphereLight('#e9f6ff', '#314d46', 2.3));
    const sun = new THREE.DirectionalLight('#ffe7bf', 2);
    sun.position.set(-5000, 9000, 3000);
    this.scene.add(sun);
    this.labels = [];
    this.routeLayer = new THREE.Group();
    this.blockLayer = new THREE.Group();
    this.facilities = new THREE.Group();
    this.vehicleLayer = new THREE.Group();
    this.vehicles = new Map();
    this.scene.add(this.routeLayer, this.blockLayer, this.facilities, this.vehicleLayer);
    this.buildGround();
    this.buildRoads();
    if (context) this.buildBuildings(context.buildings);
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
      this.updateLabels();
      this.renderer.render(this.scene, this.camera);
      this.frames = (this.frames || 0) + 1;
    });
  }

  buildGround() {
    const boundaryPoints = this.world.boundary.features.flatMap(f =>
      polygons(f.geometry).flatMap(p => p.flatMap(ring => ring.map(c => this.project.toLocal(c)))));
    const box = new THREE.Box3().setFromPoints([...this.points, ...boundaryPoints].map(vector));
    this.center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    this.span = Math.max(size.x, size.z);
    if (this.context) {
      this.buildTerrain(this.context.terrain);
    } else {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(this.span * 2.8, this.span * 2.8),
      new THREE.MeshLambertMaterial({color: '#162f3b', side: THREE.DoubleSide}));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(this.center.x, -1, this.center.z);
    this.scene.add(ground);
    const gridSize = Math.ceil(this.span * 2 / 1000) * 1000;
    const grid = new THREE.GridHelper(gridSize, gridSize / 1000, '#34515e', '#294651');
    grid.position.y = 0;
    this.scene.add(grid);
    }
    for (const feature of this.world.boundary.features) {
      for (const polygon of polygons(feature.geometry)) {
        const rings = polygon.map(ring => ring.map(c => {
          const [x, , z] = this.project.toLocal(c);
          return new THREE.Vector2(x, -z);
        }));
        const shape = new THREE.Shape(rings[0]);
        for (const hole of rings.slice(1)) shape.holes.push(new THREE.Path(hole));
        const fill = new THREE.Mesh(new THREE.ShapeGeometry(shape),
          new THREE.MeshLambertMaterial({color: '#264b46', side: THREE.DoubleSide}));
        fill.rotation.x = -Math.PI / 2;
        fill.position.y = 1;
        if (!this.context) this.scene.add(fill);
        else { fill.geometry.dispose(); fill.material.dispose(); }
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
          this.scene.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({color: '#70a49c'})));
        }
      }
    }
    this.addLabel('N', new THREE.Vector3(this.center.x, 20, box.min.z - 180), 'north-label');
    this.addLabel('Ginatilan · supplied municipal boundary',
      new THREE.Vector3(this.center.x, 20, box.max.z + 150), 'boundary-label');
  }

  buildTerrain(data) {
    const {west, east, north, south} = data.bounds;
    const vertices = [], colors = [], indices = [];
    const color = new THREE.Color();
    for (let y = 0; y < data.height; y++) for (let x = 0; x < data.width; x++) {
      const h = data.heights[y * data.width + x];
      vertices.push(...this.project.toLocal([
        west + (east - west) * x / (data.width - 1),
        north - (north - south) * y / (data.height - 1),
      ], h));
      color.setHSL(0.32 - Math.max(0, h) / 2200 * 0.18, 0.25, 0.24 + Math.max(0, h) / 3500);
      colors.push(color.r, color.g, color.b);
      if (x < data.width - 1 && y < data.height - 1) {
        const a = y * data.width + x, b = a + 1, c = a + data.width, d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    this.terrainMesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide}));
    this.terrainMesh.name = 'Mapzen terrain, real metres, vertical scale 1';
    this.scene.add(this.terrainMesh);
  }

  buildBuildings(data) {
    // Merge footprints into two draw calls: tagged height vs assumed height.
    const batches = [[], []];
    for (const feature of data.features) {
      const ring = feature.geometry.coordinates[0];
      const local = ring.map(c => this.project.toLocal(c));
      const shape = new THREE.Shape(local.map(([x, , z]) => new THREE.Vector2(x, -z)));
      const {height, basis} = buildingHeight(feature.properties);
      const geometry = new THREE.ExtrudeGeometry(shape, {depth: height, bevelEnabled: false, steps: 1});
      geometry.rotateX(-Math.PI / 2);
      // Flat foundations at mean footprint elevation are a display approximation.
      const base = ring.slice(0, -1).reduce((sum, c) => sum + this.elevation(c), 0) / (ring.length - 1);
      geometry.translate(0, base, 0);
      const positions = geometry.getAttribute('position');
      const batch = batches[basis.startsWith('OSM height') ? 0 : 1];
      for (let i = 0; i < positions.count; i++) batch.push(positions.getX(i), positions.getY(i), positions.getZ(i));
      geometry.dispose();
    }
    batches.forEach((vertices, i) => {
      if (!vertices.length) return;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({color: i ? '#c3b08a' : '#80c8e6'}));
      mesh.name = i ? 'OSM footprints, assumed building heights' : 'OSM footprints, tagged heights (unverified)';
      this.scene.add(mesh);
    });
  }

  focusBuildings() {
    if (!this.context?.buildings.features.length) return;
    const cells = new Map();
    for (const feature of this.context.buildings.features) {
      const coordinate = feature.geometry.coordinates[0][0];
      const local = this.project.toLocal(coordinate);
      const key = `${Math.floor(local[0] / 500)},${Math.floor(local[2] / 500)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(local);
    }
    const cluster = [...cells.values()].sort((a, b) => b.length - a.length)[0];
    const target = vector(cluster.reduce((sum, p) => sum.map((v, i) => v + p[i] / cluster.length), [0, 0, 0]));
    target.y = this.sampleLocal(target.x, target.z);
    this.setView('iso');
    this.camera.position.add(target.clone().sub(this.controls.target));
    this.controls.target.copy(target);
    this.camera.zoom = 7;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.requestRender();
  }

  buildRoads() {
    for (const [type, style] of Object.entries(ROAD_STYLES)) {
      const segments = this.world.edges.filter(e => e[3] === type).map(e => [this.points[e[0]], this.points[e[1]]]);
      const mesh = new THREE.Mesh(ribbonGeometry(segments, style.width, 5, this.sampleLocal),
        new THREE.MeshBasicMaterial({color: style.color, side: THREE.DoubleSide}));
      mesh.name = `GIS roads: ${type}`;
      this.scene.add(mesh);
    }
  }

  overlay(group, segments, color, width, height) {
    removeContents(group);
    this.requestRender();
    if (!segments.length) return;
    group.add(new THREE.Mesh(ribbonGeometry(segments, width, height, this.sampleLocal),
      new THREE.MeshBasicMaterial({color, side: THREE.DoubleSide})));
    this.requestRender();
  }

  showRoute(nodes) {
    this.overlay(this.routeLayer, nodes.slice(1).map((n, i) => [this.points[nodes[i]], this.points[n]]), '#15f1ad', 34, 9);
  }

  showBlocks(blocks) {
    this.overlay(this.blockLayer, [...blocks].map(id => {
      const [a, b] = this.world.edges[id];
      return [this.points[a], this.points[b]];
    }), '#ff536e', 44, 12);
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
      label.element.style.translate = `${(vehicle.id - (fleet.length + 1) / 2) * 22}px 0`;
      this.vehicles.set(vehicle.id, {model, label});
      this.vehicleLayer.add(model);
    }
    this.requestRender();
  }

  updateVehicles(poses) {
    for (const [id, {x, z, heading}] of poses) {
      const {model, label} = this.vehicles.get(id);
      model.position.set(x, this.sampleLocal(x, z) + 10, z);
      model.rotation.y = heading;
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
    this.camera.zoom = 46;
    this.camera.updateProjectionMatrix();
    this.chaseHeading = this.vehicles.get(id).model.rotation.y;
    this.updateChaseCamera();
    this.requestRender();
  }

  updateChaseCamera() {
    const {model} = this.vehicles.get(this.followed);
    const delta = model.rotation.y - this.chaseHeading;
    this.chaseHeading += 0.16 * Math.atan2(Math.sin(delta), Math.cos(delta));
    const forward = new THREE.Vector3(Math.sin(this.chaseHeading), 0, Math.cos(this.chaseHeading));
    const target = this.controls.target.copy(model.position).addScaledVector(forward, 28);
    this.camera.position.copy(model.position).addScaledVector(forward, -140);
    this.camera.position.y += 130;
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
      label.element.hidden = p.z < -1 || p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1;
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
      : new THREE.Vector3(this.span, this.span * 1.4, this.span * 1.2));
    this.camera.zoom = 1;
    this.camera.lookAt(this.center);
    this.camera.updateProjectionMatrix();
    this.controls.update();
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
    const halfHeight = this.span * 0.68 / Math.min(1, aspect);
    this.camera.left = -halfHeight * aspect;
    this.camera.right = halfHeight * aspect;
    this.camera.top = halfHeight;
    this.camera.bottom = -halfHeight;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  projectRoadPoint(point, rect) {
    const [x, , z] = point;
    const projected = vector([x, this.sampleLocal(x, z) + 5, z]).project(this.camera);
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
