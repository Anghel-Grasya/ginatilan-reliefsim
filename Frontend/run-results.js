(() => {
  const $ = id => document.getElementById(id);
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
  const metric = (value, digits = 1) => Number.isFinite(value) ? value.toFixed(digits) : "N/A";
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

  function renderSidebar() {
    const items = [
      ["Dashboard", "Dashboard/dashboard.html"], ["Simulation Setup", "simulationSetup/simulation.html"],
      ["GIS Road Network", "GIS/gis.html"], ["Live 3D Simulation", "Live%20Simulation/live-simulation.html"],
      ["Results", "results.html"], ["Scenario Comparison", "comparison.html"],
    ];
    $("sidebar").innerHTML = `<div class="brand">Ginatilan<br><span>ReliefSim</span> 3D</div>
      <div class="nav-label">MAIN</div><div class="nav">${items.map(([name, href]) =>
        `<a href="${href}" class="${name === "Results" ? "active" : ""}">${name}</a>`).join("")}</div>
      <div class="nav-label">SYSTEM</div><div class="nav"><a href="/Frontend/about.html">About the Project</a><a href="#">Settings</a></div>`;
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
    if (result.trip_metrics !== undefined && !Array.isArray(result.trip_metrics)) {
      throw new Error("Python returned invalid per-trip vehicle metrics.");
    }
    const deliveries = events.filter(event => event.type === "DELIVER");
    const timelineTotal = deliveries.reduce((sum, event) => sum + (Number.isFinite(event.quantity) ? event.quantity : NaN), 0);
    if (!Number.isFinite(timelineTotal) || timelineTotal !== result.delivered ||
        deliveries.some(event => !Number.isFinite(event.minute) || event.minute < 0)) {
      throw new Error("The delivery timeline does not match Python’s delivered total.");
    }
    if (Array.isArray(result.trip_metrics)) {
      const metricPacks = result.trip_metrics.reduce((sum, trip) => sum + trip.packs, 0);
      if (metricPacks !== result.total_packs_carried ||
          result.fuel_consumed_l !== result.outbound_fuel_l + result.return_fuel_l) {
        throw new Error("Trip totals do not match the Python summary.");
      }
      for (const trip of result.trip_metrics) {
        const outbound = events.find(event => event.trip_id === trip.trip_id && event.type === "DEPART");
        const returning = events.find(event => event.trip_id === trip.trip_id && event.type === "RETURN_DEPART");
        if (!Number.isFinite(trip.cargo_weight_kg) || !Number.isFinite(trip.max_payload_kg) ||
            !Number.isFinite(trip.payload_utilization_pct) ||
            !Number.isFinite(trip.outbound_average_speed_kph) ||
            !Number.isFinite(trip.return_average_speed_kph) ||
            !Number.isFinite(trip.outbound_travel_min) || !Number.isFinite(trip.return_travel_min) ||
            !Number.isFinite(trip.outbound_fuel_l) || !Number.isFinite(trip.return_fuel_l) ||
            !outbound || !returning || outbound.cargo_weight_kg !== trip.cargo_weight_kg ||
            outbound.average_speed_kph !== trip.outbound_average_speed_kph ||
            Math.abs(trip.cargo_weight_kg / trip.max_payload_kg * 100 - trip.payload_utilization_pct) > 0.02 ||
            Math.abs(outbound.payload_utilization_pct - trip.payload_utilization_pct) > 0.02 ||
            returning.cargo_weight_kg !== 0 ||
            returning.average_speed_kph !== trip.return_average_speed_kph ||
            trip.total_fuel_l !== trip.outbound_fuel_l + trip.return_fuel_l) {
          throw new Error(`Trip ${trip.trip_id} does not match its Live 3D timeline metrics.`);
        }
      }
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
      svg += `<line x1="${left}" x2="${width - right}" y1="${yy}" y2="${yy}" stroke="#173246"/>`;
      svg += `<text x="${left - 6}" y="${yy + 3}" fill="#8aa4b3" font-size="9" text-anchor="end">${Math.round(value)}</text>`;
      svg += `<text x="${x(xv)}" y="${height - 8}" fill="#8aa4b3" font-size="9" text-anchor="middle">${xv.toFixed(maxX < 10 ? 1 : 0)}</text>`;
    }
    let path = `M ${x(points[0][0])} ${y(points[0][1])}`;
    for (let i = 1; i < points.length; i++) path += ` L ${x(points[i][0])} ${y(points[i - 1][1])} L ${x(points[i][0])} ${y(points[i][1])}`;
    svg += `<path d="${path}" fill="none" stroke="#19d9b5" stroke-width="2"/></svg>`;
    $("chart").innerHTML = svg;
    $("chartHint").textContent = `${number(delivered)} packs delivered · x axis uses simulated minutes`;
    if (cumulative !== delivered) throw new Error("Chart delivery total does not match the Python summary.");
  }

  function show(run) {
    const {result, scenario, events} = readResult(run);
    const strategy = result.strategy === "nearest" ? "Closest-first" : result.strategy === "priority" ? "Highest-need-first" : result.strategy;
    $("summary").innerHTML = [
      ["SCENARIO", scenario.name], ["VEHICLES", `${result.fleet} × ${result.vehicle_label || result.vehicle}`],
      ["VEHICLE PROFILE", `${result.vehicle_profile?.speed ?? "N/A"} km/h base · ${result.vehicle_profile?.capacity_packs ?? "N/A"} packs / ${metric(result.vehicle_profile?.max_payload_kg, 1)} kg rated payload`],
      ["AVAILABLE SUPPLY", `${number(result.stock)} food packs`], ["DELIVERY STRATEGY", strategy],
      ["ACTIVE DEPOT", scenario.depotName || `Illustrative warehouse · road node ${result.start}`],
    ].map(([label, value]) => `<div><div class="hint">${esc(label)}</div><b>${esc(value)}</b></div>`).join("") +
      `<span class="pill">✓ Run completed</span>`;

    const served = percent(result.delivered, result.demand);
    const fuelUsed = Number.isFinite(result.fuel_consumed_l) ? result.fuel_consumed_l : result.fuel_used_l;
    const deliveryTime = Number.isFinite(result.total_delivery_time_min)
      ? result.total_delivery_time_min : result.delivery_completed_min;
    const stats = [
      ["Food packs delivered", number(result.delivered), `${served} of demand satisfied`, ""],
      ["Unmet demand", number(result.unmet), `${percent(result.unmet, result.demand)} remaining`, "warn"],
      ["Total cargo carried", `${metric(result.total_cargo_weight_kg, 1)} kg`,
        `${number(result.total_packs_carried ?? result.delivered)} pack dispatches at ${metric(result.vehicle_profile?.pack_weight_kg, 1)} kg each`, ""],
      ["Outbound average speed", `${metric(result.outbound_average_speed_kph)} km/h`, "Payload- and route-adjusted", ""],
      ["Return average speed", `${metric(result.return_average_speed_kph)} km/h`, "Empty vehicle · route- and terrain-adjusted", ""],
      ["Outbound travel time", duration(result.outbound_travel_min), "Sum of loaded trip drive times", ""],
      ["Return travel time", duration(result.return_travel_min), "Sum of empty return drive times", ""],
      ["Outbound fuel", `${metric(result.outbound_fuel_l, 2)} L`, "Loaded trips", ""],
      ["Return fuel", `${metric(result.return_fuel_l, 2)} L`, "Empty return trips", ""],
      ["Total delivery time", duration(deliveryTime), "Time until the final delivery is unloaded", ""],
      ["Total trips", number(result.trips), "Python dispatch count", ""],
      ...(Number.isFinite(fuelUsed) ? [["Estimated fuel consumed", `${fuelUsed.toFixed(2)} L`,
        result.terrain_model?.enabled ? "Outbound and return · terrain-adjusted illustrative estimate" : "Outbound and return · flat-ground illustrative estimate", ""]] : []),
      ["Demand satisfied", served, "Delivered ÷ total demand", ""],
    ];
    $("stats").innerHTML = stats.map(([label, value, note, cls]) =>
      `<div class="stat ${cls}"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div><div class="note">${esc(note)}</div></div>`).join("");

    $("centerHint").textContent = `${number(result.destinations.length)} receiving point(s) · route estimates use rated vehicle capacity; trip metrics show actual load · unreachable sites remain unmet`;
    const rows = [["Receiving center / location", "Demand", "Delivered", "Remaining", "Served",
      "Route (one-way)", "Travel time (rated load)", "Avg speed (rated load)", "Outbound fuel (rated load)"]];
    for (const site of result.destinations) {
      const remaining = site.demand - site.delivered;
      rows.push([`${site.name || site.id || `Node ${site.node}`}${site.reachable === false ? " (unreachable)" : ""}` +
          `${site.dispatch_note ? ` · ${site.dispatch_note}` : ""}`,
        number(site.demand), number(site.delivered), number(remaining), percent(site.delivered, site.demand),
        Number.isFinite(site.distance_m) ? `${(site.distance_m / 1000).toFixed(2)} km` : "N/A",
        Number.isFinite(site.travel_min) ? `${site.travel_min.toFixed(1)} min` : "N/A",
        Number.isFinite(site.average_speed_kph) ? `${site.average_speed_kph.toFixed(1)} km/h` : "N/A",
        Number.isFinite(site.fuel_l) ? `${site.fuel_l.toFixed(2)} L` : "N/A"]);
    }
    rows.push(["Total", number(result.demand), number(result.delivered), number(result.unmet), served, "—", "—", "—", "—"]);
    $("centerTable").innerHTML = rows.map((row, index) => `<tr${index === rows.length - 1 ? ' class="total"' : ""}>${row.map((cell, col) =>
      index === 0 ? `<th>${esc(cell)}</th>` : `<td class="${col === 2 || col === 4 ? "teal" : col === 3 ? "amber" : ""}">${esc(cell)}</td>`).join("")}</tr>`).join("");

    const tripRows = [["Trip", "Vehicle model", "Destination", "Packs", "Cargo (kg)",
      "Maximum payload (kg)", "Payload utilization", "Outbound avg (km/h)", "Return avg (km/h)",
      "Outbound time", "Return time", "Outbound fuel", "Return fuel", "Total fuel"]];
    for (const trip of result.trip_metrics || []) {
      const destination = result.destinations.find(site => site.id === trip.destination_id);
      tripRows.push([
        number(trip.trip_id), trip.vehicle_label || result.vehicle_label || result.vehicle,
        destination?.name || trip.destination_id || "N/A", number(trip.packs),
        metric(trip.cargo_weight_kg, 1), metric(trip.max_payload_kg, 1),
        `${metric(trip.payload_utilization_pct, 1)}%`,
        metric(trip.outbound_average_speed_kph), metric(trip.return_average_speed_kph),
        duration(trip.outbound_travel_min), duration(trip.return_travel_min),
        `${metric(trip.outbound_fuel_l, 2)} L`, `${metric(trip.return_fuel_l, 2)} L`,
        `${metric(trip.total_fuel_l, 2)} L`,
      ]);
    }
    $("tripTable").innerHTML = tripRows.map((row, index) =>
      `<tr>${row.map(cell => index === 0 ? `<th scope="col">${esc(cell)}</th>` : `<td>${esc(cell)}</td>`).join("")}</tr>`).join("");

    renderChart(events, result.delivered);
    const chronological = [...events].sort((a, b) => a.minute - b.minute || (a.vehicle || 0) - (b.vehicle || 0));
    const eventRows = [];
    for (const event of chronological) {
      const vehicle = event.vehicle == null ? "" : `Vehicle ${event.vehicle} - `;
      eventRows.push({category: eventCategory(event.type), cells: [
        `${Number(event.minute).toFixed(2)} min`, phases[event.type] || event.type,
        `${vehicle}${event.destination || ""}${Number.isFinite(event.quantity) ? ` - ${number(event.quantity)} packs` : ""}` +
          `${Number.isFinite(event.cargo_weight_kg) ? ` · ${event.cargo_weight_kg.toFixed(1)} kg cargo` : ""}` +
          `${Number.isFinite(event.average_speed_kph) ? ` · ${event.average_speed_kph.toFixed(1)} km/h` : ""}` +
          `${Number.isFinite(event.outbound_fuel_l) ? ` · outbound ${event.outbound_fuel_l.toFixed(2)} L` : ""}` +
          `${Number.isFinite(event.return_fuel_l) ? ` · return ${event.return_fuel_l.toFixed(2)} L` : ""}`,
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
      [`${number(result.trips)} trips dispatched`, `Fleet: ${result.fleet} ${result.vehicle}${result.fleet === 1 ? "" : "s"}.`],
      [result.delivered > result.stock ? "Delivered exceeds stock" : `${number(result.stock - result.delivered)} packs unused`,
        `Python returned ${number(result.stock)} packs of available supply.`],
    ];
    $("findings").innerHTML = findings.map(([title, detail]) => `<li><b>${esc(title)}</b><span>${esc(detail)}</span></li>`).join("");
    $("assumptions").textContent = result.assumptions || "Metrics reflect the Python simulation response and its stated assumptions.";
    $("resultBadge").hidden = false;
    $("resultContent").hidden = false;
  }

  renderSidebar();
  try {
    const run = window.ReliefSimSimulationState.getPreviewRun();
    if (!run) $("emptyState").hidden = false;
    else show(run);
  } catch (error) {
    $("errorMessage").textContent = error.message || "The saved run could not be read.";
    $("errorState").hidden = false;
  }
})();
