import * as THREE from 'three';
import {OrbitControls} from '../vendor/OrbitControls.js';
import {projection, polygons, ROAD_STYLES} from './geo.mjs';

const vector = coordinates => new THREE.Vector3(...coordinates);

function ribbonGeometry(segments, width, height) {
  const vertices = [];
  for (const [a, b] of segments) {
    const dx = b[0] - a[0], dz = b[2] - a[2];
    const length = Math.hypot(dx, dz) || 1;
    const x = -dz / length * width / 2, z = dx / length * width / 2;
    const p = [a[0] + x, height, a[2] + z], q = [a[0] - x, height, a[2] - z];
    const r = [b[0] + x, height, b[2] + z], s = [b[0] - x, height, b[2] - z];
    vertices.push(...p, ...q, ...r, ...q, ...s, ...r);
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
  constructor(canvas, labelLayer, world, onPick) {
    this.canvas = canvas;
    this.labelLayer = labelLayer;
    this.world = world;
    this.project = projection(world.metadata.origin);
    this.points = world.nodes.map(p => this.project.toLocal(p));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#102337');
    this.renderer = new THREE.WebGLRenderer({canvas, antialias: true, alpha: false});
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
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
    this.scene.add(this.routeLayer, this.blockLayer, this.facilities);
    this.buildGround();
    this.buildRoads();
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
    this.renderer.setAnimationLoop(() => {
      this.controls.update();
      this.updateLabels();
      this.renderer.render(this.scene, this.camera);
    });
  }

  buildGround() {
    const boundaryPoints = this.world.boundary.features.flatMap(f =>
      polygons(f.geometry).flatMap(p => p.flatMap(ring => ring.map(c => this.project.toLocal(c)))));
    const box = new THREE.Box3().setFromPoints([...this.points, ...boundaryPoints].map(vector));
    this.center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    this.span = Math.max(size.x, size.z);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(this.span * 2.8, this.span * 2.8),
      new THREE.MeshLambertMaterial({color: '#162f3b', side: THREE.DoubleSide}));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(this.center.x, -1, this.center.z);
    this.scene.add(ground);
    const gridSize = Math.ceil(this.span * 2 / 1000) * 1000;
    const grid = new THREE.GridHelper(gridSize, gridSize / 1000, '#34515e', '#294651');
    grid.position.y = 0;
    this.scene.add(grid);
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
        this.scene.add(fill);
        for (const ring of polygon) {
          const geometry = new THREE.BufferGeometry().setFromPoints(ring.map(c => vector(this.project.toLocal(c, 3))));
          this.scene.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({color: '#70a49c'})));
        }
      }
    }
    this.addLabel('N', new THREE.Vector3(this.center.x, 20, box.min.z - 180), 'north-label');
    this.addLabel('Ginatilan · supplied municipal boundary',
      new THREE.Vector3(this.center.x, 20, box.max.z + 150), 'boundary-label');
  }

  buildRoads() {
    for (const [type, style] of Object.entries(ROAD_STYLES)) {
      const segments = this.world.edges.filter(e => e[3] === type).map(e => [this.points[e[0]], this.points[e[1]]]);
      const mesh = new THREE.Mesh(ribbonGeometry(segments, style.width, 5),
        new THREE.MeshBasicMaterial({color: style.color, side: THREE.DoubleSide}));
      mesh.name = `GIS roads: ${type}`;
      this.scene.add(mesh);
    }
  }

  overlay(group, segments, color, width, height) {
    removeContents(group);
    if (!segments.length) return;
    group.add(new THREE.Mesh(ribbonGeometry(segments, width, height),
      new THREE.MeshBasicMaterial({color, side: THREE.DoubleSide})));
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
    removeContents(this.facilities);
    for (const label of this.labels.filter(item => item.facility)) label.element.remove();
    this.labels = this.labels.filter(item => !item.facility);
    for (const [node, type, color] of [[start, 'Warehouse', '#64f4bd'], [end, 'Receiving point', '#ffd278']]) {
      if (node === null) continue;
      const [x, , z] = this.points[node];
      const material = new THREE.MeshLambertMaterial({color});
      const base = new THREE.Mesh(type === 'Warehouse'
        ? new THREE.BoxGeometry(95, 75, 75) : new THREE.CylinderGeometry(45, 45, 75, 16), material);
      base.position.set(x, 45, z);
      this.facilities.add(base);
      const pin = new THREE.Mesh(new THREE.ConeGeometry(38, 50, 4), material.clone());
      pin.position.set(x, 108, z);
      this.facilities.add(pin);
      this.addLabel(`${type} · illustrative`, new THREE.Vector3(x, 165, z), 'facility-label', true);
    }
  }

  addLabel(text, position, className, facility = false) {
    const element = document.createElement('span');
    element.className = `scene-label ${className}`;
    element.textContent = text;
    this.labelLayer.append(element);
    this.labels.push({element, position, facility});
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
  }

  zoom(factor) {
    this.camera.zoom = THREE.MathUtils.clamp(this.camera.zoom * factor, 0.5, 100);
    this.camera.updateProjectionMatrix();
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
  }

  pick(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left, y = clientY - rect.top;
    const projected = this.points.map(p => {
      const q = vector([p[0], 5, p[2]]).project(this.camera);
      return [(q.x + 1) / 2 * rect.width, (1 - q.y) / 2 * rect.height, q.z];
    });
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
