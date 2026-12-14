import {loadReference} from './web/api.js';

const $ = id => document.getElementById(id);
const policy = {nearest: 'Nearest-first', priority: 'Highest-unmet-need-first'};
const display = value => value == null ? '—' : value.toLocaleString();
const km = metres => (metres / 1000).toFixed(2);

function tableRows(id, rows) {
  $(id).replaceChildren(...rows.map(fields => {
    const row = document.createElement('tr');
    for (const value of fields) row.insertCell().textContent = value;
    return row;
  }));
}

function downloadCsv(filename, headers, rows) {
  const field = value => {
    if (value == null) return '';
    if (typeof value !== 'string') return value;
    // Protect spreadsheet users if an edited local source contains a formula.
    const safe = /^\s*[=+\-@\t\r]/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  const csv = [headers, ...rows].map(row => row.map(field).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv, '\r\n'], {type: 'text/csv;charset=utf-8'}));
  const link = Object.assign(document.createElement('a'), {href: url, download: filename});
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function setupReference({scene, playback, onScenarioChange, message}) {
  let result = null;
  let requestId = 0;
  let busy = false;

  function updateRunButton() {
    $('runReference').disabled = busy || !result || !$('assumeDemand').checked;
  }

  function clearMapAndMetrics() {
    playback.clear();
    scene.showRoute([]);
    scene.showBlocks([]);
    scene.showSites([]);
    for (const id of ['distance', 'eta', 'pyDeliveries', 'pyUnmet', 'pyMakespan']) $(id).textContent = '—';
    $('blocks').textContent = '0';
  }

  function selectedRun() {
    return result.runs.find(run => run.strategy === $('referencePolicy').value);
  }

  function renderBarangays(run) {
    const byBarangay = new Map(result.receiving.map(site => [site.barangay,
      run?.destinations.find(destination => destination.id === site.id)]));
    tableRows('barangayRows', Object.entries(result.population).map(([barangay, history]) => {
      const site = byBarangay.get(barangay);
      return [barangay, display(history.affected_families_2021), display(site?.demand),
        display(site?.delivered), display(site?.unmet)];
    }));
  }

  function showSelectedRun() {
    const run = selectedRun();
    playback.showReference(run, result.assumptions.speed_kph);
    renderBarangays(run);
    message(`${policy[run.strategy]} · ${run.delivered} simulated packs delivered · ${run.unmet} unmet`);
  }

  function renderReference() {
    const {depot, receiving, blocked, max_snap_m, assumptions, totals, runs} = result;
    const {stock, fleet, capacity, speed_kph, packs_per_affected_family,
      loading_minutes_per_pack, unloading_minutes_per_pack} = assumptions;
    $('historicalTotals').textContent =
      `2021 DROMIC Forms 1 and 3 · ${display(totals.affected_families_2021)} affected families · ` +
      `${display(totals.affected_persons_2021)} people · ${display(totals.damaged_houses_totally_2021)} homes totally damaged · ` +
      `${display(totals.damaged_houses_partially_2021)} partly damaged across ${Object.keys(result.population).length} barangays.`;
    $('sourceYears').textContent =
      `Typhoon Odette occurred on ${result.event_date}. The depot and receiving candidates come from the ` +
      `${result.facility_year} LGU evacuation center list. Their role in 2021 deliveries is unverified. ` +
      'Road snapshot date and historical vehicle access are unverified.';
    const assumptionState = result.assume_demand ? 'Enabled' : 'Off';
    $('assumptionsSummary').textContent =
      `Demand modeling ${assumptionState.toLowerCase()} · ${packs_per_affected_family} assumed packs per affected family. ` +
      `Both strategies use ${stock} starting packs, ${fleet} trucks, ${capacity} packs per truck, ${speed_kph} km/h, ` +
      `${loading_minutes_per_pack} loading and ${unloading_minutes_per_pack} unloading minutes per pack, seed ${result.seed}. ` +
      'The model assumes constant speed, parallel loading and two-way access on available graph links.';
    $('assumeLabel').textContent = `Assume ${packs_per_affected_family} ${packs_per_affected_family === 1 ? 'pack' : 'packs'} per 2021 affected family`;
    const quality = result.facilities.filter(site => site.needs_verification || !site.has_coordinates);
    const notes = [`${result.facilities.length} listed sites · ${result.facilities.filter(site => site.has_coordinates).length} have decimal coordinates.`];
    for (const site of quality) {
      notes.push(`${site.name} · ${site.barangay_as_listed} · ${site.needs_verification ? 'needs verification (source name and address differ)' : 'source coordinates missing'}`);
    }
    $('facilityQuality').replaceChildren(...notes.map(note => {
      const item = document.createElement('li');
      item.textContent = note;
      return item;
    }));
    const closure = blocked.length ? `Hypothetical closure of graph link ${blocked[0]}.` :
      result.scenario === 'closure' ? 'No closure could be placed along a routable candidate path.' :
        'Baseline graph with no modeled closures.';
    $('connectionSummary').textContent =
      `${receiving.filter(site => site.reachable).length} of ${receiving.length} receiving sites reachable · ` +
      `nearest-node snap limit ${max_snap_m} m. ${closure} Roads are modeled only on existing graph links.`;
    tableRows('connectionRows', [depot, ...receiving].map(site => {
      const connection = site === depot ? (site.node === null ? 'Depot unavailable' : 'Provisional depot') :
        site.reachable ? `${km(site.distance_m)} km` : 'Unreachable';
      return [`${site.name}${site === depot ? ' (illustrative depot)' : ''}`,
        site.snap_distance_m == null ? '—' : `${site.snap_distance_m.toFixed(1)} m`,
        site.node == null ? '—' : `${site.node} / ${site.component}`,
        site.warning ? `${connection} · ${site.warning}` : connection];
    }));
    scene.showSites([depot, ...receiving].map(site => ({
      node: site.node, point: site.point, depot: site === depot,
      color: site === depot && site.node != null ? '#8fbcff' : site.reachable ? '#ffd278' : '#ff7d92',
      name: site === depot ? `Provisional depot${site.node === null ? ' · unavailable' : ''}` :
        `${site.barangay}${site.reachable ? '' : ' · unreachable'}`,
    })));
    scene.showBlocks(blocked);
    $('blocks').textContent = blocked.length;
    $('referenceResults').hidden = false;
    $('pairedResults').hidden = !runs.length;
    if (!runs.length) {
      renderBarangays();
      return;
    }
    tableRows('pairedRows', runs.map(run => [policy[run.strategy], run.delivered, run.unmet,
      run.unreachable_demand, run.trips, km(run.distance_driven_m),
      run.trips && Number.isFinite(run.fuel_used_l) ? run.fuel_used_l.toFixed(1) : '—',
      run.trips ? run.delivery_completed_min.toFixed(2) : '—']));
    showSelectedRun();
  }

  async function refresh(assumeDemand = false) {
    const scenario = $('scenarioSelect').value;
    const ticket = ++requestId;
    result = null;
    $('referenceResults').hidden = true;
    $('pairedResults').hidden = true;
    $('comparison').hidden = true;
    busy = false;
    if (scenario === 'example') return;
    clearMapAndMetrics();
    if (!$('maxSnap').reportValidity()) {
      $('lguStatus').textContent = 'Enter a snap limit between 1 and 1,000 m.';
      updateRunButton();
      return;
    }
    busy = true;
    updateRunButton();
    $('lguStatus').textContent = assumeDemand ? 'Running both strategies…' : 'Checking sources and road connectivity…';
    try {
      const output = await loadReference({
        scenario, max_snap_m: $('maxSnap').valueAsNumber, assume_demand: assumeDemand,
      });
      if (ticket !== requestId) return;
      result = output;
      renderReference();
      $('lguStatus').textContent = assumeDemand
        ? 'Both runs are ready. Pick a policy and press Start above the map.'
        : 'Source checks passed. Enable assumed demand to run both strategies.';
    } catch (error) {
      if (ticket !== requestId) return;
      result = null;
      $('lguStatus').textContent = error.message;
    } finally {
      if (ticket === requestId) {
        busy = false;
        updateRunButton();
      }
    }
  }

  function changeScenario() {
    const scenario = $('scenarioSelect').value;
    const example = scenario === 'example';
    $('referenceControls').hidden = example;
    document.querySelectorAll('[data-example]').forEach(element => { element.hidden = !example; });
    const query = example ? '' : `scenario=${scenario}`;
    $('flatMapLink').href = `/index.html?view=flat${query ? '&' + query : ''}`;
    $('terrainMapLink').href = query ? `/index.html?${query}` : '/index.html';
    onScenarioChange(!example);
    refresh();
  }

  $('scenarioSelect').onchange = changeScenario;
  $('maxSnap').onchange = () => refresh();
  $('assumeDemand').onchange = () => {
    updateRunButton();
    if (!$('assumeDemand').checked && (busy || result?.runs.length)) refresh();
  };
  $('runReference').onclick = () => refresh(true);
  $('referencePolicy').onchange = showSelectedRun;

  $('downloadResults').onclick = () => {
    const {scenario, seed, event_date, facility_year, runs, receiving, population, assumptions, max_snap_m} = result;
    downloadCsv(`reliefsim-${scenario}-results.csv`,
      ['scenario', 'event_date', 'facility_list_year', 'seed', 'road_sha256', 'strategy', 'snap_limit_m',
        'blocked_road_links', 'starting_stock', 'fleet', 'truck_capacity_packs', 'speed_kph',
        'loading_min_per_pack', 'unloading_min_per_pack', 'assumed_packs_per_family', 'barangay',
        'affected_families_2021', 'candidate_id', 'snap_distance_m', 'road_node', 'reachable',
        'assumed_demand_packs', 'simulated_delivered_packs', 'simulated_unmet_packs',
        'run_trips', 'run_round_trip_km', 'run_fuel_l', 'run_final_delivery_min'],
      runs.flatMap(run => Object.entries(population).map(([barangay, history]) => {
        const candidate = receiving.find(site => site.barangay === barangay);
        const site = run.destinations.find(dest => dest.id === candidate?.id);
        return [scenario, event_date, facility_year, seed, run.graph_sha256, policy[run.strategy], max_snap_m,
          run.blocked.join(' '), run.stock, run.fleet, assumptions.capacity, assumptions.speed_kph,
          assumptions.loading_minutes_per_pack, assumptions.unloading_minutes_per_pack,
          assumptions.packs_per_affected_family, barangay, history.affected_families_2021, site?.id,
          candidate?.snap_distance_m, site?.node, site?.reachable,
          site?.demand, site?.delivered, site?.unmet, run.trips, km(run.distance_driven_m),
          run.fuel_used_l ?? null,
          run.trips ? run.delivery_completed_min : null];
      })));
  };

  $('downloadEvents').onclick = () => {
    const run = selectedRun();
    downloadCsv(`reliefsim-${result.scenario}-${run.strategy}-events.csv`,
      ['scenario', 'seed', 'strategy', 'elapsed_simulation_min', 'event', 'vehicle', 'trip',
        'candidate_id', 'candidate_name', 'pack_quantity', 'traversal_nodes'],
      run.playback.events.map(event => {
        const route = run.playback.routes[event.destination_id];
        const nodes = event.type === 'DEPART' ? route.nodes :
          event.type === 'RETURN_DEPART' ? route.return_nodes : [];
        return [result.scenario, result.seed, policy[run.strategy], event.minute, event.type,
          event.vehicle, event.trip_id, event.destination_id, event.destination, event.quantity, nodes.join(' ')];
      }));
  };

  const requested = new URLSearchParams(location.search).get('scenario');
  $('scenarioSelect').disabled = false;
  if (requested === 'odette' || requested === 'closure') {
    $('scenarioSelect').value = requested;
    changeScenario();
  }
}
