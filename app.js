import {loadWorld, routeFromPython} from './web/api.js';
import {GISScene} from './web/scene.js';
import {loadLandscape} from './web/landscape.js';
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
  $('runMapDemo').hidden = referenceActive || start !== null || end !== null;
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
    if (!referenceActive) scene.showFacilities(start, end, !route);
    $('routeStatus').textContent = route
      ? `Python route · ${route.nodes.length} vertices · ${(route.distance_m / 1000).toFixed(2)} km${blocks.size ? ' · avoids selected closures' : ''}`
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
    const requestedView = new URLSearchParams(location.search).get('view');
    const terrainMode = requestedView !== 'flat';
    const context = terrainMode ? await loadLandscape(world, message) : null;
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
    const footprints = context?.buildings.features.length ?? 0;
    $('sceneStatus').textContent = context
      ? `Offline terrain ready · elevation 1× · ${context.texture ? 'Sentinel-2 imagery' : 'shaded terrain'} · ${footprints} OSM footprints`
      : `Three.js GIS ready · flat ground${terrainMode ? ' · terrain assets unavailable (see log)' : ''}`;
    const mapButtons = [...document.querySelectorAll('[data-map-style]')];
    const mapNotes = {
      simulation: context
        ? `Elevation 1×${footprints ? ' · Illustrative building heights and roofs' : ''}${scene.trees ? ' · Illustrative trees' : ''}`
        : 'Flat ground · 1 km grid · Road widths and facility symbols are stylized',
      satellite: 'Sentinel-2 true colour on the 1× elevation surface',
      roads: 'Python road graph · Select a road to place a facility or toggle a hypothetical closure',
    };
    function selectMapMode(mode, smooth = true) {
      const previous = scene.mapMode;
      scene.setMapMode(mode);
      if (mode !== scene.mapMode) return;
      if (mode === 'roads' && previous !== mode) scene.setView('top', smooth);
      else if (previous === 'roads' && previous !== mode) scene.setView('iso', smooth);
      else if (mode === 'satellite' && scene.view === 'follow') scene.freeOrbit();
      for (const button of mapButtons) {
        button.setAttribute('aria-pressed', String(button.dataset.mapStyle === mode));
      }
      const hasImagery = Boolean(context?.texture && mode !== 'roads');
      $('mapImageryCredit').hidden = $('imageryAttribution').hidden = !hasImagery;
      $('mapNote').textContent = mapNotes[mode];
      $('roadLegend').hidden = mode !== 'roads';
      $('mapLegend').hidden = mode === 'satellite';
    }
    for (const button of mapButtons) {
      const mode = button.dataset.mapStyle;
      button.disabled = mode === 'satellite' && !context?.texture;
      button.onclick = () => selectMapMode(mode);
    }
    $('viewBuildings').hidden = !footprints;
    $('viewBuildings').onclick = () => {
      if (scene.mapMode === 'roads') selectMapMode('simulation', false);
      scene.focusBuildings();
    };
    $('terrainMapLink').hidden = terrainMode;
    if (context) {
      $('mapMethod').textContent = 'Roads and vehicles follow the display surface. Road widths are stylized. Terrain elevations do not change the distances, closures or travel times computed in Python.';
    }
    selectMapMode(requestedView === 'roads' ? 'roads' : 'simulation', false);
    document.querySelectorAll('[data-scene-control]').forEach(button => { button.disabled = false; });
    $('runPython').disabled = false;
    window.ReliefSimState = () => ({start, end, blocks: [...blocks], revision});
    const playback = setupPlayback({scene, world, getState: window.ReliefSimState, message,
      selectSimulationView: () => selectMapMode('simulation', false)});
    clearPlayback = playback.clear;
    window.ReliefSimDiagnostics = (nodeIds = []) => ({
      frames: scene.frames || 0, calls: scene.renderer.info.render.calls,
      triangles: scene.renderer.info.render.triangles,
      geometries: scene.renderer.info.memory.geometries,
      pixelRatio: scene.renderer.getPixelRatio(),
      view: scene.view, followed: scene.followed, mapMode: scene.mapMode,
      cameraMoving: Boolean(scene.cameraMotion), roadsVisible: scene.roadLayer.visible,
      sceneryVisible: scene.scenery.visible, vehiclesVisible: scene.vehicleLayer.visible, sites: scene.facilities.children.length,
      closures: scene.closureCount ?? 0, highlightedRoute: scene.routeLayer.children.length > 0,
      terrain: Boolean(context), imagery: Boolean(context?.texture), footprints, trees: scene.trees ?? 0,
      roadNodeScreen: nodeIds.map(node => scene.roadNodeScreen(node)),
      vehicles: [...scene.vehicles].map(([id, {model, heading, status}]) => ({id, position: model.position.toArray(),
        heading, status, wheelRoll: model.userData.wheels[0].rotation.x,
        pitch: model.rotation.x, roadSurface: scene.roadSurface(model.position.x, model.position.z)})),
    });
    $('calc').onclick = calculateRoute;
    async function loadConnectedDemo() {
      start = world.demo.start;
      end = world.demo.end;
      blocks.clear();
      invalidate();
      const selectedRevision = revision;
      scene.setView(scene.mapMode === 'roads' ? 'top' : 'iso');
      message('Connected demo uses sample graph nodes, not confirmed facilities.');
      await calculateRoute();
      return selectedRevision;
    }
    $('loadDemo').onclick = loadConnectedDemo;
    $('runMapDemo').onclick = async () => {
      $('runMapDemo').disabled = true;
      try {
        selectMapMode('simulation', false);
        const selectedRevision = await loadConnectedDemo();
        if (selectedRevision !== revision || referenceActive || !route || $('runPython').disabled) return;
        await $('runPython').onclick();
        if (selectedRevision !== revision || $('playStart').disabled) return;
        $('viewFollow').click();
        $('playStart').click();
      } finally {
        $('runMapDemo').disabled = false;
      }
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
    $('viewTop').onclick = () => scene.setView('top', true);
    $('viewIso').onclick = () => scene.setView('iso', true);
    $('viewOrbit').onclick = () => scene.freeOrbit();
    $('zoomIn').onclick = () => scene.zoom(1.3);
    $('zoomOut').onclick = () => scene.zoom(1 / 1.3);
    $('fit').onclick = () => scene.setView(scene.mapMode === 'roads' ? 'top' : 'iso', true);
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
