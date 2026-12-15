import {loadWorld} from "../web/api.js";
import {GISScene} from "../web/scene.js";
import {projection} from "../web/geo.mjs";

(() => {
  const $ = id => document.getElementById(id);
  let routeScene = null;
  const phases = {
    REQUEST: "Demand recorded", LOAD: "Loading started", LOAD_COMPLETE: "Loading completed",
    DEPART: "Vehicle departed", ARRIVE: "Vehicle arrived", DELIVER: "Packs delivered",
    RETURN_DEPART: "Vehicle began return", RETURN_ARRIVE: "Vehicle returned to warehouse",
    AVAILABLE: "Vehicle available",
  };
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
  const number = value => Number.isFinite(value) ? value.toLocaleString() : "N/A";
  const percent = (part, total) => total > 0 ? `${(part / total * 100).toFixed(1)}%` : "N/A";
  const duration = minutes => {
    if (!Number.isFinite(minutes) || minutes < 0) return "N/A";
    const seconds = Math.round(minutes * 60);
    return `${String(Math.floor(seconds / 3600)).padStart(2, "0")}:${String(Math.floor(seconds % 3600 / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  };
  const eventCategory = type => {
    if (type === "DELIVER") return "delivery";
    if (["DEPART", "ARRIVE", "RETURN_DEPART", "RETURN_ARRIVE", "AVAILABLE"].includes(type)) return "vehicle";
    if (["REQUEST", "LOAD", "LOAD_COMPLETE"].includes(type)) return "loading";
    return "other";
  };

  function applyEventFilter(category) {
    const rows = [...$("events").tBodies[0].rows];
    let visible = 0;
    for (const row of rows) {
      const show = category === "all" || row.dataset.eventCategory === category;
      row.hidden = !show;
      if (show) visible++;
    }
    $("eventHint").textContent = `Showing ${number(visible)} of ${number(rows.length)} events`;
    document.querySelectorAll("[data-event-filter]").forEach(button => {
      const selected = button.dataset.eventFilter === category;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
  }

  function activateResultTab(tabName, focus = false) {
    const tabs = [...document.querySelectorAll("[data-result-tab]")];
    for (const tab of tabs) {
      const selected = tab.dataset.resultTab === tabName;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected && focus) tab.focus();
    }
    document.querySelectorAll("[data-result-panel]").forEach(panel => {
      panel.hidden = panel.dataset.resultPanel !== tabName;
    });
  }

  function renderRouteMap(result, scenario) {
    const status = $("routeMapStatus");
    if (routeScene) return;
    const routes = Object.values(result.playback.routes || {})
      .filter(route => Array.isArray(route.nodes) && route.nodes.length > 1)
      .map(route => route.nodes);
    if (!routes.length) {
      status.textContent = "No route geometry was included in this run.";
      return;
    }
    loadWorld().then(world => {
      const graphId = world.metadata.sha256?.["ginatilan_roads_clipped.geojson"];
      if (result.graph_sha256 && graphId !== result.graph_sha256) {
        throw new Error("The saved route does not match the currently loaded road network.");
      }
      if (routes.some(nodes => nodes.some(node => !Number.isInteger(node) || node < 0 || node >= world.nodes.length))) {
        throw new Error("The saved route contains an invalid road-network node.");
      }
      const canvas = $("routeMapCanvas");
      const mapProjection = projection(world.metadata.origin);
      const boundaryCoordinates = world.boundary.features.flatMap(feature => collectCoordinates(feature.geometry.coordinates));
      const mapCoordinates = [...world.nodes, ...boundaryCoordinates].map(point => mapProjection.toLocal(point));
      const bounds = mapCoordinates.reduce((box, [x, , z]) => ({
        minX: Math.min(box.minX, x), maxX: Math.max(box.maxX, x),
        minZ: Math.min(box.minZ, z), maxZ: Math.max(box.maxZ, z),
      }), {minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity});
      const mapWidth = 1000, mapHeight = 600, padding = 28;
      const scale = Math.min((mapWidth - padding * 2) / (bounds.maxX - bounds.minX),
        (mapHeight - padding * 2) / (bounds.maxZ - bounds.minZ));
      const offsetX = (mapWidth - (bounds.maxX - bounds.minX) * scale) / 2;
      const offsetY = (mapHeight - (bounds.maxZ - bounds.minZ) * scale) / 2;
      const mapPoint = node => {
        const [x, , z] = mapProjection.toLocal(world.nodes[node]);
        return [offsetX + (x - bounds.minX) * scale, offsetY + (z - bounds.minZ) * scale];
      };
      const pathMarkup = routes.map(nodes => {
        const points = nodes.map(mapPoint);
        const path = points.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
        return `<path class="route-outline" d="${path}"/><path class="route-line" d="${path}"/>`;
      }).join("");
      const depot = Number.isInteger(result.start) && result.start >= 0 && result.start < world.nodes.length
        ? mapPoint(result.start) : null;
      const receivers = result.destinations.filter(destination =>
        Number.isInteger(destination.node) && destination.node >= 0 && destination.node < world.nodes.length)
        .map(destination => mapPoint(destination.node));
      const marker = ([x, y], kind) => `<circle class="route-marker ${kind}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="10"/>`;
      $("routeMapOverlay").innerHTML = `${pathMarkup}${depot ? marker(depot, "depot") : ""}${receivers.map(point => marker(point, "receiver")).join("")}`;
      routeScene = new GISScene(canvas, $("routeMapLabels"), world, () => {});
      routeScene.controls.enableRotate = false;
      routeScene.setView("top");
      routeScene.setMapMode("roads");
      routeScene.showRoutes(routes);
      const sites = [];
      const themeColors = getComputedStyle(document.documentElement);
      const depotColor = themeColors.getPropertyValue("--color-accent-bright").trim();
      const receiverColor = themeColors.getPropertyValue("--chart-series-b").trim();
      if (Number.isInteger(result.start) && result.start >= 0 && result.start < world.nodes.length) {
        sites.push({node: result.start, name: scenario.depotName || "Active depot", shortName: "Depot", color: depotColor});
      }
      for (const [index, destination] of result.destinations.entries()) {
        if (Number.isInteger(destination.node) && destination.node >= 0 && destination.node < world.nodes.length) {
          sites.push({node: destination.node, name: destination.name || `Receiving center ${index + 1}`,
            shortName: `Receiver ${index + 1}`, color: receiverColor});
        }
      }
      routeScene.showSites(sites);
      status.textContent = `North-up road map · ${number(routes.length)} route(s) · ${number(result.destinations.length)} receiver(s).`;
    }).catch(error => {
      status.textContent = `Route map unavailable. ${error.message}`;
    });
  }

  function collectCoordinates(value, coordinates = []) {
    if (!Array.isArray(value)) return coordinates;
    if (value.length >= 2 && Number.isFinite(value[0]) && Number.isFinite(value[1])) {
      coordinates.push(value);
      return coordinates;
    }
    for (const child of value) collectCoordinates(child, coordinates);
    return coordinates;
  }

  function downloadRun(run, scenarioName) {
    const fileName = (scenarioName || "simulation-results")
      .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "simulation-results";
    const url = URL.createObjectURL(new Blob([JSON.stringify(run, null, 2)], {type: "application/json"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${fileName}-results.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  for (const tab of document.querySelectorAll("[data-result-tab]")) {
    tab.addEventListener("click", () => activateResultTab(tab.dataset.resultTab));
    tab.addEventListener("keydown", event => {
      const tabs = [...document.querySelectorAll("[data-result-tab]")];
      const index = tabs.indexOf(tab);
      let next = null;
      if (event.key === "ArrowRight") next = tabs[(index + 1) % tabs.length];
      else if (event.key === "ArrowLeft") next = tabs[(index - 1 + tabs.length) % tabs.length];
      else if (event.key === "Home") next = tabs[0];
      else if (event.key === "End") next = tabs[tabs.length - 1];
      if (!next) return;
      event.preventDefault();
      activateResultTab(next.dataset.resultTab, true);
    });
  }

  function readResult(run) {
    const result = run?.result;
    if (!result || !run.scenario || typeof run.scenario.name !== "string") throw new Error("The saved run is missing its scenario details.");
    for (const key of ["stock", "demand", "delivered", "unmet", "trips", "fleet"]) {
      if (!Number.isFinite(result[key]) || result[key] < 0) throw new Error(`Python result field “${key}” is missing or invalid.`);
    }
    if (!Number.isFinite(result.delivery_completed_min) || !Array.isArray(result.destinations) ||
        !Array.isArray(result.playback?.events) || result.playback.version !== 1) {
      throw new Error("The Python response does not include receiver totals and a version 1 delivery timeline.");
    }
    const siteDemand = result.destinations.reduce((sum, site) => sum + (Number.isFinite(site.demand) ? site.demand : NaN), 0);
    const siteDelivered = result.destinations.reduce((sum, site) => sum + (Number.isFinite(site.delivered) ? site.delivered : NaN), 0);
    if (!Number.isFinite(siteDemand) || !Number.isFinite(siteDelivered) || siteDemand !== result.demand ||
        siteDelivered !== result.delivered || result.delivered + result.unmet !== result.demand) {
      throw new Error("The aggregate totals do not match the receiving center data.");
    }
    const events = result.playback.events;
    const deliveries = events.filter(event => event.type === "DELIVER");
    const timelineTotal = deliveries.reduce((sum, event) => sum + (Number.isFinite(event.quantity) ? event.quantity : NaN), 0);
    if (!Number.isFinite(timelineTotal) || timelineTotal !== result.delivered ||
        deliveries.some(event => !Number.isFinite(event.minute) || event.minute < 0)) {
      throw new Error("The delivery timeline does not match Python’s delivered total.");
    }
    return {result, scenario: run.scenario, events};
  }

  function renderChart(events, delivered) {
    const deliveries = events.filter(event => event.type === "DELIVER")
      .sort((a, b) => a.minute - b.minute);
    let cumulative = 0;
    const points = [[0, 0]];
    for (const event of deliveries) {
      cumulative += event.quantity;
      points.push([event.minute, cumulative]);
    }
    const maxX = Math.max(1, ...points.map(point => point[0]));
    const maxY = delivered > 0 ? Math.ceil(delivered / 100) * 100 : 1;
    const width = 520, height = 190, left = 42, right = 12, top = 12, bottom = 30;
    const x = value => left + value / maxX * (width - left - right);
    const y = value => height - bottom - value / maxY * (height - top - bottom);
    const steps = 4;
    let svg = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Cumulative packs delivered over simulated minutes">`;
    for (let i = 0; i <= steps; i++) {
      const value = maxY * i / steps, yy = y(value), xv = maxX * i / steps;
      svg += `<line x1="${left}" x2="${width - right}" y1="${yy}" y2="${yy}" class="chart-grid"/>`;
      svg += `<text x="${left - 6}" y="${yy + 3}" class="chart-label" font-size="9" text-anchor="end">${Math.round(value)}</text>`;
      svg += `<text x="${x(xv)}" y="${height - 8}" class="chart-label" font-size="9" text-anchor="middle">${xv.toFixed(maxX < 10 ? 1 : 0)}</text>`;
    }
    let path = `M ${x(points[0][0])} ${y(points[0][1])}`;
    for (let i = 1; i < points.length; i++) path += ` L ${x(points[i][0])} ${y(points[i - 1][1])} L ${x(points[i][0])} ${y(points[i][1])}`;
    svg += `<path d="${path}" fill="none" class="chart-series-a" stroke-width="2"/></svg>`;
    $("chart").innerHTML = svg;
    $("chartHint").textContent = `${number(delivered)} packs delivered · x axis uses simulated minutes`;
    if (cumulative !== delivered) throw new Error("Chart delivery total does not match the Python summary.");
  }

  function show(run) {
    const {result, scenario, events} = readResult(run);
    const strategy = result.strategy === "nearest" ? "Closest-first" : result.strategy === "priority" ? "Highest-need-first" : result.strategy;
    const fuelInfeasible = result.travel?.fuel_feasible === false
      || (Array.isArray(result.vehicles) && result.vehicles.some(vehicle => vehicle.fuel_feasible === false));
    const vehicles = Array.isArray(result.vehicles) ? result.vehicles : [];
    const travel = result.travel;
    // Flat runs record real trips in the timeline but leave terrain counters at their defaults.
    const departures = new Map();
    for (const event of events) {
      if (event.type === "DEPART" && Number.isInteger(event.vehicle)) {
        departures.set(event.vehicle, (departures.get(event.vehicle) ?? 0) + 1);
      }
    }
    const tripsFor = vehicle => travel ? vehicle.trips : departures.get(vehicle.id) ?? 0;
    const vehiclesUsed = vehicles.length
      ? vehicles.filter(vehicle => tripsFor(vehicle) > 0).length
      : departures.size;
    const remainingFuelKnown = travel && vehicles.length > 0 && vehicles.every(vehicle => Number.isFinite(vehicle.remaining_fuel_l));
    const remainingFuel = remainingFuelKnown
      ? `${vehicles.reduce((total, vehicle) => total + vehicle.remaining_fuel_l, 0).toFixed(2)} L` : "Not reported";
    const servedPercent = result.demand > 0 ? Math.max(0, Math.min(100, result.delivered / result.demand * 100)) : null;
    const fuelText = travel && Number.isFinite(travel.fuel_l) ? `${travel.fuel_l.toFixed(2)} L` : "Not reported";
    const vehicleLabel = vehicles[0]?.label || result.vehicle || "vehicle";
    const vehicleName = vehicleLabel.replace(/_/g, " ");
    const simulatedAt = run.savedAt ? new Date(run.savedAt) : null;
    const hasDate = simulatedAt && Number.isFinite(simulatedAt.getTime());

    $("runStamp").hidden = false;
    $("resultBadge").hidden = false;
    $("resultBadge").textContent = fuelInfeasible ? "NOT FUEL-FEASIBLE" : result.unmet ? "PARTIALLY COMPLETED" : "COMPLETED";
    $("resultBadge").classList.toggle("fuel-infeasible", fuelInfeasible);
    $("simulatedAt").textContent = hasDate
      ? `Simulated on ${new Intl.DateTimeFormat(undefined, {dateStyle: "medium", timeStyle: "short"}).format(simulatedAt)}`
      : "";
    $("fuelFeasibilityWarning").hidden = !fuelInfeasible;
    document.querySelector(".subtitle").textContent = fuelInfeasible
      ? "Model output only — this run is not a valid completed real-world delivery."
      : "Delivery outcomes, travel performance, and resource utilization for the configured scenario.";

    const bannerMetrics = [
      ["Delivered", `${number(result.delivered)} packs`],
      ["Unmet demand", `${number(result.unmet)} packs`],
      ["Fuel used", fuelText],
    ];
    $("deliveryBanner").classList.toggle("fuel-infeasible", fuelInfeasible);
    $("deliveryBanner").innerHTML = `<div class="completion-banner-copy">
      <span class="completion-icon" aria-hidden="true">${fuelInfeasible ? "!" : "✓"}</span>
      <div><h2>${fuelInfeasible ? "Fuel feasibility warning" : result.unmet ? "Delivery Partially Completed" : "Delivery Completed"}</h2>
      <p>${number(result.delivered)} of ${number(result.demand)} requested packs were delivered; ${number(result.unmet)} remain unmet.</p></div>
    </div><div class="completion-metrics">${bannerMetrics.map(([label, value]) =>
      `<div><span>${esc(label)}</span><b>${esc(value)}</b></div>`).join("")}</div>`;
    $("deliveryBanner").hidden = false;
    const stats = [
      ["Total Distance", travel ? `${travel.distance_km.toFixed(2)} km` : "Not reported", "Across dispatched trips", "map-pin", "violet"],
      ["Average Speed", travel?.average_speed_kph === null ? "—" : travel ? `${travel.average_speed_kph.toFixed(1)} km/h` : "Not reported", "Terrain-aware average", "gauge", "blue"],
      ["Driving Time", travel ? `${travel.driving_min.toFixed(1)} min` : "Not reported", "Driving only · excludes handling", "clock-3", "aqua"],
      ["Fuel Used", fuelText, "Outbound and empty return", "fuel", "purple"],
      ["Fuel Remaining", remainingFuel, "Python vehicle total", "battery-charging", "green"],
      ["Vehicles Used", `${number(vehiclesUsed)} / ${number(result.fleet)}`, "Vehicles with a dispatched trip", "truck", "blue"],
    ];
    $("stats").innerHTML = stats.map(([label, value, note, icon, tone]) =>
      `<div class="stat ${tone}"><i data-lucide="${icon}" aria-hidden="true"></i><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div><div class="note">${esc(note)}</div></div>`).join("");

    const served = percent(result.delivered, result.demand);
    const vehicleDisplay = `${number(result.fleet)} × ${vehicleName}`;
    const scenarioRows = [
      ["Scenario", scenario.name],
      ["Strategy", strategy],
      ["Travel Model", travel?.model === "terrain-v1" ? "Terrain-aware" : "Flat baseline"],
      ["Road Condition", scenario.condition || "Not reported"],
      ["Depot", scenario.depotName || `Illustrative warehouse · road node ${result.start}`],
      ["Receivers", `${number(result.destinations.length)} selected (${number(result.demand)} packs demand)`],
      ["Fleet", vehicleDisplay],
      ["Available Supply", `${number(result.stock)} food packs`],
    ];
    $("summary").innerHTML = scenarioRows.map(([label, value]) =>
      `<div class="scenario-row"><span>${esc(label)}</span><b>${esc(value)}</b></div>`).join("");

    $("deliveryRing").style.setProperty("--completion", `${servedPercent ?? 0}%`);
    $("deliveryRing").setAttribute("aria-label", servedPercent === null
      ? "No demand reported" : `${servedPercent.toFixed(1)}% of demand delivered`);
    $("deliveryPercent").textContent = servedPercent === null ? "N/A" : `${servedPercent.toFixed(0)}%`;
    $("deliveryLegend").innerHTML = [
      ["Delivered", `${number(result.delivered)} packs`, "delivered"],
      ["Unmet Demand", `${number(result.unmet)} packs`, "unmet"],
      ["Fuel Used", fuelText, "fuel"],
    ].map(([label, value, tone]) =>
      `<div class="delivery-legend-row ${tone}"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join("");
    $("deliveryDetails").innerHTML = [
      ["Demand satisfied", served],
      ["Completion time", duration(result.delivery_completed_min)],
      ["Total trips", number(result.trips)],
    ].map(([label, value]) =>
      `<div><span>${esc(label)}</span><b>${esc(value)}</b></div>`).join("");

    const travelMetrics = [
      ["Total distance", travel ? `${travel.distance_km.toFixed(2)} km` : "Not reported", ""],
      ["Total driving time", travel ? `${travel.driving_min.toFixed(2)} min` : "Not reported", "Sum across vehicles"],
      ["Average driving speed", travel?.average_speed_kph === null ? "—" : travel ? `${travel.average_speed_kph.toFixed(1)} km/h` : "Not reported", "Distance divided by driving time"],
      ["Estimated fuel", fuelText, travel ? `${travel.outbound_fuel_l.toFixed(2)} L outbound · ${travel.return_fuel_l.toFixed(2)} L empty return` : ""],
    ];
    $("travelStats").innerHTML = travelMetrics.map(([label, value, note]) =>
      `<div class="stat"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div><div class="note">${esc(note)}</div></div>`).join("");
    $("travelMetrics").hidden = !travel;

    const renderTable = (headers, rows) => `<thead><tr>${headers.map(cell => `<th scope="col">${esc(cell)}</th>`).join("")}</tr></thead><tbody>${rows.map(row =>
      `<tr>${row.map(cell => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody>`;
    const renderEmptyTable = (headers, message) => `<thead><tr>${headers.map(cell => `<th scope="col">${esc(cell)}</th>`).join("")}</tr></thead><tbody><tr><td class="table-empty" colspan="${headers.length}">${esc(message)}</td></tr></tbody>`;
    if (vehicles.length) {
      const metric = (value, decimals, unit) => travel && Number.isFinite(value)
        ? `${value.toFixed(decimals)} ${unit}` : "—";
      const vehicleTitle = vehicle => `V${number(vehicle.id)} · ${vehicle.label || vehicle.type}`;
      const fuelUsed = vehicle => metric(vehicle.fuel_used_l, 2, "L");
      const fuelLeft = vehicle => metric(vehicle.remaining_fuel_l, 2, "L");
      const performance = (vehicle, detailed = false) => [
        number(tripsFor(vehicle)),
        metric(vehicle.distance_km, 2, "km"),
        metric(vehicle.driving_min, 1, "min"),
        metric(vehicle.average_speed_kph, 1, "km/h"),
        fuelUsed(vehicle),
        detailed && vehicle.fuel_feasible === false ? `${fuelLeft(vehicle)} · insufficient` : fuelLeft(vehicle),
      ];
      $("vehicleTable").innerHTML = renderTable(
        ["Vehicle", "Trips", "Distance", "Driving Time", "Avg. Speed", "Fuel Used", "Fuel Remaining"],
        vehicles.map(vehicle => [vehicleTitle(vehicle), ...performance(vehicle)]));
      $("vehicleDetailTable").innerHTML = renderTable(
        ["Vehicle", "Capacity", "Trips", "Distance", "Driving Time", "Avg. Speed", "Fuel Used", "Fuel Remaining"],
        vehicles.map(vehicle => [
          vehicleTitle(vehicle), `${number(vehicle.capacity_packs)} packs`, ...performance(vehicle, true),
        ]));
      $("vehicleFuelTable").innerHTML = renderTable(
        ["Vehicle", "Tank Capacity", "Fuel Used", "Fuel Remaining", "Fuel Feasibility"],
        vehicles.map(vehicle => [
          vehicleTitle(vehicle),
          `${number(vehicle.tank_litres)} L`,
          fuelUsed(vehicle),
          fuelLeft(vehicle),
          vehicle.fuel_feasible === false ? "Insufficient"
            : travel && vehicle.fuel_feasible === true ? "Feasible" : "Not reported",
        ]));
    } else {
      $("vehicleTable").innerHTML = renderEmptyTable(
        ["Vehicle", "Trips", "Distance", "Driving Time", "Avg. Speed", "Fuel Used", "Fuel Remaining"],
        "Per-vehicle detail was not included in this Python result.");
      $("vehicleDetailTable").innerHTML = renderEmptyTable(
        ["Vehicle", "Capacity", "Trips", "Distance", "Driving Time", "Avg. Speed", "Fuel Used", "Fuel Remaining"],
        "Per-vehicle detail was not included in this Python result.");
      $("vehicleFuelTable").innerHTML = renderEmptyTable(
        ["Vehicle", "Tank Capacity", "Fuel Used", "Fuel Remaining", "Fuel Feasibility"],
        "Per-vehicle fuel detail was not included in this Python result.");
    }
    if (!travel) {
      $("panel-vehicles").querySelector(".hint").textContent =
        "Trips come from Python departures. Flat mode omits per-vehicle travel and fuel estimates.";
    }
    $("vehicleMetrics").hidden = false;
    $("vehicleFuelMetrics").hidden = false;

    $("centerHint").textContent = `${number(result.destinations.length)} receiving point(s) · unreachable sites remain unmet`;
    const rows = [["Receiving center / location", "Demand", "Delivered", "Remaining", "Served"]];
    for (const site of result.destinations) {
      const remaining = site.demand - site.delivered;
      rows.push([`${site.name || site.id || `Node ${site.node}`}${site.reachable === false ? " (unreachable)" : ""}`,
        number(site.demand), number(site.delivered), number(remaining), percent(site.delivered, site.demand)]);
    }
    rows.push(["Total", number(result.demand), number(result.delivered), number(result.unmet), served]);
    $("centerTable").innerHTML = rows.map((row, index) => `<tr${index === rows.length - 1 ? ' class="total"' : ""}>${row.map((cell, col) =>
      index === 0 ? `<th>${esc(cell)}</th>` : `<td class="${col === 2 || col === 4 ? "teal" : col === 3 ? "amber" : ""}">${esc(cell)}</td>`).join("")}</tr>`).join("");

    renderChart(events, result.delivered);
    const chronological = [...events].sort((a, b) => a.minute - b.minute || (a.vehicle || 0) - (b.vehicle || 0));
    const eventRows = [];
    for (const event of chronological) {
      const vehicle = event.vehicle == null ? "" : `Vehicle ${event.vehicle} - `;
      eventRows.push({category: eventCategory(event.type), cells: [
        `${Number(event.minute).toFixed(2)} min`, phases[event.type] || event.type,
        `${vehicle}${event.destination || ""}${Number.isFinite(event.quantity) ? ` - ${number(event.quantity)} packs` : ""}`,
      ]});
    }
    $("events").innerHTML = `<thead><tr>${["Time (sim)", "Event", "Details"].map(cell => `<th scope="col">${cell}</th>`).join("")}</tr></thead><tbody>${eventRows.map(({category, cells}) =>
      `<tr data-event-category="${category}">${cells.map(cell => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody>`;
    document.querySelectorAll("[data-event-filter]").forEach(button => {
      button.addEventListener("click", () => applyEventFilter(button.dataset.eventFilter));
    });
    applyEventFilter("all");

    const findings = [
      [`${served} of demand satisfied`, `${number(result.delivered)} of ${number(result.demand)} requested packs were delivered.`],
      [`${number(result.unmet)} packs unmet`, result.unreachable_demand > 0
        ? `${number(result.unreachable_demand)} packs of demand were unreachable.` : "This is the remaining demand reported by Python."],
      [`${number(result.trips)} trips dispatched`, `Fleet: ${vehicleDisplay}.`],
      [result.delivered > result.stock ? "Delivered exceeds stock" : `${number(result.stock - result.delivered)} packs unused`,
        `Python returned ${number(result.stock)} packs of available supply.`],
    ];
    $("findings").innerHTML = findings.map(([title, detail]) => `<li><b>${esc(title)}</b><span>${esc(detail)}</span></li>`).join("");
    $("assumptions").textContent = result.assumptions || "Metrics reflect the Python simulation response and its stated assumptions.";
    $("resultContent").hidden = false;
    activateResultTab("overview");
    renderRouteMap(result, scenario);
    $("downloadReport").disabled = false;
    $("downloadReport").onclick = () => downloadRun(run, scenario.name);
    window.lucide?.createIcons?.();
  }

  try {
    const run = window.ReliefSimSimulationState.getPreviewRun();
    if (!run) $("emptyState").hidden = false;
    else show(run);
  } catch (error) {
    $("errorMessage").textContent = error.message || "The saved run could not be read.";
    $("errorState").hidden = false;
  }
})();
