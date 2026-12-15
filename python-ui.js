import {simulateFromPython} from './web/api.js';
import {Playback} from './web/playback.mjs';

const $ = id => document.getElementById(id);
const format = value => value.toLocaleString();
const phases = {
  REQUEST: 'Assumed demand requested',
  LOAD: 'Loading started', LOAD_COMPLETE: 'Loading complete', DEPART: 'Departed',
  ARRIVE: 'Arrived and began unloading', DELIVER: 'Unloading and delivery complete',
  RETURN_DEPART: 'Began return', RETURN_ARRIVE: 'Returned', AVAILABLE: 'Available',
};

export function setupPlayback({scene, world, getState, message, selectSimulationView, onFrame}) {
  let player = null;
  let previousFrame = null;
  let pendingFrame = null;
  let comparisonKey = null;
  let comparisonRuns = [];
  let vehicleRows = new Map();
  let mapRoutes = false;
  let routeShown = null;
  let firstTrips = new Map();
  const graphHash = world.metadata.sha256['ginatilan_roads_clipped.geojson'];

  const text = (id, value) => {
    // The compact legacy player does not include the Live 3D fuel panel.
    const element = $(id);
    if (element && element.textContent !== value) element.textContent = value;
  };

  function updateControls() {
    const mode = player?.mode ?? 'empty';
    $('playbackStatus').dataset.mode = mode;
    text('playbackStatus', {
      empty: 'Run a simulation to load a timeline.', ready: 'Ready to play',
      running: 'Playing', paused: 'Paused', finished: 'Playback complete',
    }[mode]);
    $('playStart').disabled = mode !== 'ready';
    $('playPause').disabled = mode !== 'running' && mode !== 'paused';
    text('playPause', mode === 'paused' ? 'Resume' : 'Pause');
    for (const id of ['playReset', 'playSpeed']) $(id).disabled = !player;
    for (const id of ['followVehicle', 'viewFollow']) $(id).disabled = !player?.vehicles.size;
  }

  function renderVehicleRoute() {
    if (!mapRoutes) return;
    const id = Number($('followVehicle').value);
    const site = player.vehicles.get(id)?.destinationId ?? firstTrips.get(id);
    const route = player.timeline.routes[site];
    if (route === routeShown) return;
    routeShown = route;
    scene.showRoute(route?.nodes ?? []);
    text('distance', route ? `${(route.distance_m / 1000).toFixed(2)} km` : '—');
    const outbound = route?.outbound_cumulative_min?.at(-1)
      ?? route?.distance_m / 1000 / player.result.speed_kph * 60;
    text('eta', route ? `${outbound.toFixed(1)} min` : '—');
  }

  function render() {
    updateControls();
    if (!player) return;
    const poses = [];
    let cargo = 0;
    let loading = 0;
    let liveFuelUsed = 0;
    let liveFuelRemaining = 0;
    for (const vehicle of player.vehicles.values()) {
      const pose = player.pose(vehicle);
      poses.push([vehicle.id, {...pose, status: vehicle.status,
        loading: vehicle.loading, cargo: vehicle.cargo}]);
      liveFuelUsed += pose.liveFuelL;
      liveFuelRemaining += pose.remainingFuelL;
      cargo += vehicle.cargo;
      loading += vehicle.loading;
      const row = vehicleRows.get(vehicle.id);
      const load = vehicle.loading ? `${format(vehicle.loading)} packs loading` : `${format(vehicle.cargo)} packs on board`;
      const vehicleLabel = vehicle.label && vehicle.label.toLowerCase() !== vehicle.type ? ` · ${vehicle.label}` : '';
      const liveFuelL = vehicle.liveFuelSpentL ?? vehicle.liveFuelL ?? 0;
      const liveRemainingL = Math.max(0, (vehicle.tank_litres ?? 0) - liveFuelL);
      const fuel = Number.isFinite(vehicle.tank_litres)
        ? ` · ${liveFuelL.toFixed(2)} L used · ${liveRemainingL.toFixed(2)} L remaining${vehicle.fuel_feasible === false ? ' · insufficient fuel' : ''}`
        : '';
      const distance = Number.isFinite(vehicle.distance_km) ? ` · ${vehicle.distance_km.toFixed(2)} km total` : '';
      const description = `${vehicle.status} · ${load}${vehicle.destination ? ` · ${vehicle.destination}` : ''}${vehicleLabel}${player.result.travel ? fuel + distance : ''}`;
      if (row.textContent !== description) row.textContent = description;
    }
    scene.updateVehicles(poses);
    renderVehicleRoute();
    text('simClock', `${player.minute.toFixed(2)} min`);
    text('liveCargo', format(cargo));
    text('liveLoading', format(loading));
    text('liveDelivered', format(player.delivered));
    text('liveSupply', format(player.supply));
    text('liveDemand', format(player.demand));
    text('liveTrips', format(player.completedTrips));
    onFrame?.(player);
    text('liveFuelUsed', `${liveFuelUsed.toFixed(2)} L`);
    text('liveFuelRemaining', `${liveFuelRemaining.toFixed(2)} L`);
    if (player.result.travel) {
      const travel = player.result.travel;
      text('liveDistance', `${travel.distance_km.toFixed(2)} km`);
      text('liveAverageSpeed', travel.average_speed_kph === null
        ? 'No driving' : `${travel.average_speed_kph.toFixed(1)} km/h`);
    }
  }

  function reportEvents(events) {
    for (const event of events.slice(-12)) {
      const row = document.createElement('li');
      const vehicle = event.vehicle === null ? '' : ` · V${event.vehicle}`;
      row.textContent = `${event.minute.toFixed(2)} min${vehicle} · ${phases[event.type]} · ${event.destination} · ${event.quantity} packs`;
      $('playbackEvents').prepend(row);
      text('mapEvent', row.textContent);
    }
    while ($('playbackEvents').children.length > 12) $('playbackEvents').lastElementChild.remove();
  }

  function advance(now) {
    if (player?.mode !== 'running' || now <= previousFrame) return;
    reportEvents(player.advance((now - previousFrame) / 1000));
    previousFrame = now;
  }

  function tick(now) {
    pendingFrame = null;
    advance(now);
    render();
    if (player?.mode === 'running') pendingFrame = requestAnimationFrame(tick);
  }

  function stopFrames() {
    if (pendingFrame !== null) cancelAnimationFrame(pendingFrame);
    pendingFrame = null;
    previousFrame = null;
  }

  function startFrames() {
    if (player.mode !== 'running') return;
    previousFrame = performance.now();
    pendingFrame = requestAnimationFrame(tick);
  }

  function clearPlayback() {
    stopFrames();
    if (player) scene.setVehicles([]);
    player = null;
    if (mapRoutes) scene.showRoute([]);
    mapRoutes = false;
    routeShown = null;
    firstTrips.clear();
    vehicleRows.clear();
    for (const id of ['vehicleRows', 'followVehicle', 'playbackEvents']) $(id).replaceChildren();
    text('mapEvent', '');
    for (const id of ['simClock', 'liveCargo', 'liveLoading', 'liveDelivered', 'liveSupply', 'liveDemand',
      'liveTrips', 'liveFuelUsed', 'liveFuelRemaining', 'liveDistance', 'liveAverageSpeed',
      'unreachableDestinations']) text(id, '—');
    updateControls();
  }

  function loadPlayback(output, showVehicleRoute = false) {
    if (output.graph_sha256 !== graphHash) throw new Error('Timeline road graph does not match the map');
    player = new Playback(output, scene.points);
    mapRoutes = showVehicleRoute;
    if (mapRoutes) {
      for (const event of player.timeline.events) {
        if (event.type === 'DEPART' && !firstTrips.has(event.vehicle)) {
          firstTrips.set(event.vehicle, event.destination_id);
        }
      }
    }
    player.setSpeed(Number($('playSpeed').value));
    scene.setVehicles(player.timeline.vehicles);
    vehicleRows = new Map(player.timeline.vehicles.map(vehicle => {
      const item = document.createElement('li');
      const label = document.createElement('b');
      const detail = document.createElement('span');
      const performance = output.vehicles?.find(item => item.id === vehicle.id);
      const liveVehicle = player.vehicles.get(vehicle.id);
      if (performance) Object.assign(liveVehicle, performance);
      label.textContent = `V${vehicle.id} · ${vehicle.type}`;
      label.style.color = scene.vehicles.get(vehicle.id).label.element.style.color;
      const vehicleLabel = liveVehicle.label ? ` · ${liveVehicle.label}` : '';
      detail.textContent = `${vehicleLabel.replace(/^ · /, '')}${Number.isFinite(liveVehicle.fuel_used_l)
        ? ` · ${liveVehicle.fuel_used_l.toFixed(2)} L used · ${liveVehicle.remaining_fuel_l.toFixed(2)} L remaining${liveVehicle.fuel_feasible === false ? ' · insufficient fuel' : ''}`
        : ''}${Number.isFinite(liveVehicle.distance_km) ? ` · ${liveVehicle.distance_km.toFixed(2)} km` : ''}`;
      item.append(label, detail);
      $('vehicleRows').append(item);
      const option = new Option(`V${vehicle.id} · ${vehicle.type}`, vehicle.id);
      $('followVehicle').add(option);
      return [vehicle.id, detail];
    }));
    const unreachable = output.destinations.filter(site => !site.reachable);
    text('unreachableDestinations', unreachable.length
      ? unreachable.map(site => `${site.name} · ${format(site.unmet)} packs unmet`).join(' · ')
      : 'None');
    render();
  }

  function updateComparison(output) {
    if (comparisonKey !== output.scenario_id) comparisonRuns = [];
    comparisonKey = output.scenario_id;
    const variant = JSON.stringify([output.strategy, output.blocked]);
    const {strategy, blocked, delivered, unmet, unreachable_demand, trips, delivery_completed_min} = output;
    const summary = {strategy, blocked, delivered, unmet, unreachable_demand, trips, delivery_completed_min};
    comparisonRuns = [summary, ...comparisonRuns.filter(run =>
      JSON.stringify([run.strategy, run.blocked]) !== variant)].slice(0, 2);
    text('comparisonScenario', `Warehouse ${output.start} · receiver ${output.destinations[0].node} · ${output.stock} packs supply · ${output.demand} packs demand · ${output.fleet} × ${output.vehicle}`);
    $('comparisonRows').replaceChildren(...comparisonRuns.map(run => {
      const row = document.createElement('tr');
      const fields = [run.strategy === 'nearest' ? 'Closest first' : 'Highest need first',
        run.blocked.join(', ') || 'Open', run.delivered, run.unmet, run.unreachable_demand,
        run.trips, run.delivery_completed_min.toFixed(2)];
      for (const field of fields) row.insertCell().textContent = field;
      return row;
    }));
    $('comparison').hidden = false;
  }

  $('playStart').onclick = () => {
    reportEvents(player.start());
    render();
    startFrames();
  };
  $('playPause').onclick = () => {
    if (player.mode === 'paused') {
      player.resume();
      startFrames();
    } else {
      advance(performance.now());
      player.pause();
      stopFrames();
    }
    render();
  };
  $('playReset').onclick = () => {
    stopFrames();
    player.reset();
    // Reset creates fresh timeline entries. Restore the Python tank and vehicle metadata too.
    for (const stats of player.result.vehicles ?? []) {
      if (player.vehicles.has(stats.id)) Object.assign(player.vehicles.get(stats.id), stats);
    }
    $('playbackEvents').replaceChildren();
    text('mapEvent', '');
    render();
  };
  $('playSpeed').onchange = () => {
    advance(performance.now());
    player.setSpeed(Number($('playSpeed').value));
    render();
  };
  const followLabel = $('viewFollow').textContent;
  scene.onFollowChange = active => {
    text('viewFollow', active ? 'Stop following' : followLabel);
  };
  $('viewFollow').onclick = () => {
    selectSimulationView();
    if (scene.view === 'follow') scene.stopFollowing();
    else scene.followVehicle(Number($('followVehicle').value));
  };
  $('followVehicle').onchange = () => {
    if (scene.view === 'follow') scene.followVehicle(Number($('followVehicle').value));
    renderVehicleRoute();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && player?.mode === 'running') $('playPause').click();
  });

  const runButton = $('runPython');
  if (runButton) runButton.onclick = async () => {
    const origin = getState();
    if (origin.start === null || origin.end === null) {
      text('pythonStatus', 'Select a warehouse and a fixed receiving point, or load the connected demo.');
      return;
    }
    for (const id of ['stock', 'demand', 'fleet']) if (!$(id).reportValidity()) return;
    const stock = Number($('stock').value);
    const demand = Number($('demand').value);
    const fleet = Number($('fleet').value);
    const vehicle = $('vehicle').value;
    const payload = {
      scenario_id: `map-${origin.start}-${origin.end}-${stock}-${demand}-${fleet}-${vehicle}`,
      seed: 0, facility_source: 'synthetic', graph_sha256: graphHash, include_playback: true,
      start: origin.start, blocked: origin.blocks, vehicle, strategy: $('strategy').value, stock, fleet,
      pack_kg: Number($('packKg').value),
      destinations: [{node: origin.end, demand}],
    };
    clearPlayback();
    $('runPython').disabled = true;
    text('pythonStatus', 'Running Python simulation…');
    try {
      const output = await simulateFromPython(payload);
      if (origin.revision !== getState().revision) return;
      if (!output.playback) throw new Error('Python did not return a timeline. Restart the server from the current branch.');
      loadPlayback(output);
      updateComparison(output);
      text('pythonStatus', `Timeline ready · ${format(output.unmet)} packs unmet in the final result.`);
      showSummary(output);
      message(`Python run · ${output.delivered} delivered · ${output.unmet} unmet · ${output.blocked_links} closures`);
    } catch (error) {
      if (origin.revision !== getState().revision) return;
      clearPlayback();
      text('pythonStatus', `Python simulation failed: ${error.message}`);
      message($('pythonStatus').textContent);
    } finally {
      $('runPython').disabled = false;
    }
  };

  function showSummary(output) {
    text('pyDeliveries', `${format(output.delivered)} packs / ${output.trips} ${output.trips === 1 ? 'trip' : 'trips'}`);
    text('pyUnmet', format(output.unmet));
    text('pyMakespan', output.trips ? `${output.delivery_completed_min.toFixed(2)} min` : 'No deliveries');
  }

  function showRun(output, speed_kph) {
    clearPlayback();
    loadPlayback({...output, speed_kph}, true);
    showSummary(output);
  }

  return {clear: clearPlayback, showRun, showReference: showRun};
}
