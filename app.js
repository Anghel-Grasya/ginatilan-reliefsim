import {loadWorld, routeFromPython} from './web/api.js';
import {GISScene} from './web/scene.js';
import {ROAD_STYLES} from './web/geo.mjs';
import {setupPlayback} from './python-ui.js';
import {setupReference} from './lgu-ui.js';

const $ = id => document.getElementById(id);
let scene, world, start = null, end = null, mode = 'start', route = null;
const blocks = new Set();
let revision = 0;
let routeRevision = 0;
let clearPlayback;
let referenceActive = false;

function message(text) {
  const row = document.createElement('div');
  row.textContent = `${new Date().toLocaleTimeString()}: ${text}`;
  $('log').prepend(row);
}

function updatePreview() {
  $('distance').textContent = route ? `${(route.distance_m / 1000).toFixed(2)} km` : '—';
  const speed = {truck: 25, car: 35, motorcycle: 30}[$('vehicle').value];
  $('eta').textContent = route ? `${(route.distance_m / 1000 / speed * 60).toFixed(1)} min` : '—';
  $('blocks').textContent = blocks.size;
}

function invalidate() {
  revision++;
  clearPlayback();
  routeRevision++;
  route = null;
  scene.showRoute([]);
  scene.showBlocks(blocks);
  scene.showFacilities(start, end);
  $('pyDeliveries').textContent = '—';
  $('pyUnmet').textContent = '—';
  $('pyMakespan').textContent = '—';
  $('pythonStatus').textContent = 'Scenario changed. Run Python simulation to calculate results.';
  const describe = node => node === null ? 'Not selected' : `Node ${node} · ${world.nodes[node][0].toFixed(5)}° E, ${world.nodes[node][1].toFixed(5)}° N`;
  $('warehousePoint').textContent = describe(start);
  $('receivingPoint').textContent = describe(end);
  updatePreview();
}

async function calculateRoute() {
  if (start === null || end === null) {
    message('Select an illustrative warehouse and receiving point on roads, or load the connected demo.');
    return;
  }
  const current = ++routeRevision;
  route = null;
  scene.showRoute([]);
  updatePreview();
  $('routeStatus').textContent = 'Calculating in Python…';
  try {
    const result = await routeFromPython({start, end, blocked: [...blocks]});
    if (current !== routeRevision) return;
    route = result.route;
    scene.showRoute(route?.nodes || []);
    $('routeStatus').textContent = route
      ? `Python route · ${route.nodes.length} vertices · ${(route.distance_m / 1000).toFixed(2)} km`
      : 'No connected route. Destination is unreachable in this graph with these closures.';
    message($('routeStatus').textContent);
    updatePreview();
  } catch (error) {
    if (current !== routeRevision) return;
    $('routeStatus').textContent = `Route failed: ${error.message}`;
    message($('routeStatus').textContent);
  }
}

function pick(selection) {
  if (referenceActive) return;
  if (mode === 'block') {
    if (blocks.has(selection.edge)) blocks.delete(selection.edge);
    else blocks.add(selection.edge);
    message(`Illustrative closure toggled: Python edge ${selection.edge} (${world.edges[selection.edge][3]}).`);
  } else {
    if (mode === 'start') start = selection.node;
    else end = selection.node;
    message(`${mode === 'start' ? 'Warehouse' : 'Receiving point'} selected: node ${selection.node}; illustrative facility.`);
  }
  invalidate();
  $('routeStatus').textContent = 'Selection changed.';
  if (start !== null && end !== null) calculateRoute();
}

async function initialize() {
  try {
    world = await loadWorld();
    const terrainMode = new URLSearchParams(location.search).get('view') === 'terrain';
    let context = null;
    if (terrainMode) {
      try {
        const [terrain, buildings] = await Promise.all(['terrain.json', 'buildings.geojson'].map(async name => {
          const response = await fetch(`./assets/gis/${name}`);
          if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
          return response.json();
        }));
        context = {terrain, buildings};
      } catch (error) {
        message(`Terrain assets unavailable (${error.message}); using the flat map.`);
      }
    }
    scene = new GISScene($('map'), $('sceneLabels'), world, pick, context);
    const meta = world.metadata;
    $('featureCount').textContent = `${meta.road_features} road features`;
    $('datasetStatus').textContent = 'Bundled GIS · Python graph IDs';
    $('gisDetails').textContent = `${meta.graph_vertices.toLocaleString()} vertices · ${meta.graph_links.toLocaleString()} links · ${meta.component_sizes.length} connected components. ${meta.bounds.west.toFixed(4)}–${meta.bounds.east.toFixed(4)}° E / ${meta.bounds.south.toFixed(4)}–${meta.bounds.north.toFixed(4)}° N.`;
    for (const [name, style] of Object.entries(ROAD_STYLES)) {
      const row = document.createElement('span');
      const swatch = document.createElement('i');
      swatch.style.background = style.color;
      row.append(swatch, `${name} (${meta.road_classes[name] || 0})`);
      $('roadLegend').append(row);
    }
    $('sceneStatus').textContent = context
      ? `Offline terrain ready · vertical scale 1× · ${context.buildings.features.length} OSM building footprints`
      : `Three.js GIS ready · flat ground${terrainMode ? ' · terrain assets unavailable; see log' : ''}`;
    if (context) {
      $('viewBuildings').hidden = false;
      $('viewBuildings').onclick = () => scene.focusBuildings();
      $('mapNote').textContent = 'Mapzen / USGS terrain · metres · vertical scale 1×. OSM footprints: blue = tagged height, tan = assumed height. Road widths exaggerated.';
      $('mapMethod').textContent = 'Local east / north metre projection retained. Terrain is resampled public elevation, not a survey. Building foundations use mean footprint elevation; heights may be assumed. Terrain does not change Python distances or travel speeds.';
      $('terrainEvidence').textContent = 'Terrain and OSM footprints are bundled public secondary data. Local DEM accuracy, vertical datum, building heights and mapping completeness remain unvalidated.';
    }
    document.querySelectorAll('[data-scene-control]').forEach(button => { button.disabled = false; });
    $('runPython').disabled = false;
    window.ReliefSimState = () => ({start, end, blocks: [...blocks], revision});
    const playback = setupPlayback({scene, world, getState: window.ReliefSimState, message});
    clearPlayback = playback.clear;
    window.ReliefSimDiagnostics = (nodeIds = []) => ({
      frames: scene.frames || 0, calls: scene.renderer.info.render.calls,
      triangles: scene.renderer.info.render.triangles,
      geometries: scene.renderer.info.memory.geometries,
      pixelRatio: scene.renderer.getPixelRatio(),
      view: scene.view, followed: scene.followed,
      roadNodeScreen: nodeIds.map(node => scene.roadNodeScreen(node)),
      vehicles: [...scene.vehicles].map(([id, {model}]) => ({id, position: model.position.toArray(),
        heading: model.rotation.y, ground: scene.sampleLocal(model.position.x, model.position.z)})),
    });
    $('calc').onclick = calculateRoute;
    $('loadDemo').onclick = async () => {
      start = world.demo.start;
      end = world.demo.end;
      blocks.clear();
      invalidate();
      scene.setView('iso');
      message('Connected demo uses sample graph nodes, not confirmed facilities.');
      await calculateRoute();
    };
    $('reset').onclick = () => {
      blocks.clear();
      invalidate();
      message('All illustrative closures cleared.');
      if (start !== null && end !== null) calculateRoute();
    };
    for (const button of document.querySelectorAll('[data-mode]')) {
      button.onclick = () => {
        mode = button.dataset.mode;
        document.querySelectorAll('[data-mode]').forEach(b => {
          b.classList.toggle('selected', b === button);
          b.setAttribute('aria-pressed', b === button);
        });
      };
    }
    $('viewTop').onclick = () => scene.setView('top');
    $('viewIso').onclick = () => scene.setView('iso');
    $('viewOrbit').onclick = () => scene.freeOrbit();
    $('zoomIn').onclick = () => scene.zoom(1.3);
    $('zoomOut').onclick = () => scene.zoom(1 / 1.3);
    $('fit').onclick = () => scene.setView(scene.view === 'top' ? 'top' : 'iso');
    for (const id of ['vehicle', 'stock', 'demand', 'fleet', 'strategy']) {
      $(id).addEventListener('input', () => {
        revision++;
        clearPlayback();
        $('pyDeliveries').textContent = '—';
        $('pyUnmet').textContent = '—';
        $('pyMakespan').textContent = '—';
        $('pythonStatus').textContent = 'Inputs changed. Run Python simulation again.';
        updatePreview();
      });
    }
    updatePreview();
    setupReference({
      scene, playback, message,
      onScenarioChange(active) {
        referenceActive = active;
        invalidate();
        if (!active && start !== null && end !== null) calculateRoute();
      },
    });
    message(`Loaded ${meta.road_features} road features from the unchanged GIS files; Python supplies all graph IDs.`);
  } catch (error) {
    $('sceneStatus').textContent = `3D scene unavailable: ${error.message}. Use the Python server and a WebGL2-capable browser.`;
    message($('sceneStatus').textContent);
  }
}

initialize();
