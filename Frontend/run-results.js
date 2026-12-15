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
    const bannerMetrics = [
      ["Delivered", `${number(result.delivered)} packs`],
      ["Unmet demand", `${number(result.unmet)} packs`],
      ...(result.travel ? [["Fuel used", `${result.travel.fuel_l.toFixed(2)} L`]] : []),
    ];
    $("deliveryBanner").classList.toggle("fuel-infeasible", fuelInfeasible);
    $("deliveryBanner").innerHTML = `<div class="completion-banner-copy">
      <span class="completion-icon" aria-hidden="true">${fuelInfeasible ? "!" : "✓"}</span>
      <div><h2>${fuelInfeasible ? "Fuel feasibility warning" : "Simulation run completed"}</h2>
      <p>Python delivered ${number(result.delivered)} of ${number(result.demand)} requested food packs; ${number(result.unmet)} remain unmet.</p></div>
    </div><div class="completion-metrics">${bannerMetrics.map(([label, value]) =>
      `<div><span>${esc(label)}</span><b>${esc(value)}</b></div>`).join("")}</div>`;
    $("deliveryBanner").hidden = false;
    if (fuelInfeasible) {
      $("fuelFeasibilityWarning").hidden = false;
      $("resultBadge").textContent = "NOT FUEL-FEASIBLE";
      $("resultBadge").classList.add("fuel-infeasible");
      document.querySelector(".subtitle").textContent =
        "Model output only — this run is not a valid completed real-world delivery.";
    }
    $("summary").innerHTML = [
      ["SCENARIO", scenario.name], ["VEHICLES", `${result.fleet} × ${result.vehicle}`],
      ["AVAILABLE SUPPLY", `${number(result.stock)} food packs`], ["DELIVERY STRATEGY", strategy],
      ["ACTIVE DEPOT", scenario.depotName || `Illustrative warehouse · road node ${result.start}`],
      ["PACK MASS", `${result.pack_kg ?? 10} kg per pack`],
    ].map(([label, value]) => `<div><div class="hint">${esc(label)}</div><b>${esc(value)}</b></div>`).join("") +
      `<span class="pill${fuelInfeasible ? " fuel-infeasible" : ""}">${fuelInfeasible
        ? "NOT FUEL-FEASIBLE" : "✓ Run completed"}</span>`;

    const served = percent(result.delivered, result.demand);
    const stats = [
      ["Food packs delivered", number(result.delivered), `${served} of demand satisfied`, ""],
      ["Unmet demand", number(result.unmet), `${percent(result.unmet, result.demand)} remaining`, "warn"],
      ["Delivery completion time", duration(result.delivery_completed_min), "Python modeled unloading completion", ""],
      ["Total trips", number(result.trips), "Python dispatch count", ""],
      ["Demand satisfied", served, "Delivered ÷ total demand", ""],
    ];
    $("stats").innerHTML = stats.map(([label, value, note, cls]) =>
      `<div class="stat ${cls}"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div><div class="note">${esc(note)}</div></div>`).join("");

    if (result.travel) {
      const travel = result.travel;
      const metrics = [
        ["Total distance", `${travel.distance_km.toFixed(2)} km`, ""],
        ["Total driving time", `${travel.driving_min.toFixed(2)} min`, "Sum across vehicles"],
        ["Average driving speed", travel.average_speed_kph === null
          ? "—" : `${travel.average_speed_kph.toFixed(1)} km/h`, "Distance divided by driving time"],
        ["Estimated fuel", `${travel.fuel_l.toFixed(2)} L`,
          `${travel.outbound_fuel_l.toFixed(2)} L outbound · ${travel.return_fuel_l.toFixed(2)} L empty return`],
      ];
      $("travelStats").innerHTML = metrics.map(([label, value, note]) =>
        `<div class="stat"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div><div class="note">${esc(note)}</div></div>`).join("");
      $("travelMetrics").hidden = false;
    }

    if (Array.isArray(result.vehicles) && result.vehicles.length) {
      const rows = [["Vehicle", "Capacity", "Trips", "Distance", "Average speed", "Fuel used", "Fuel remaining"]];
      for (const vehicle of result.vehicles) {
        rows.push([
          `V${vehicle.id} · ${vehicle.label || vehicle.type}`,
          `${number(vehicle.capacity_packs)} packs`,
          number(vehicle.trips),
          `${vehicle.distance_km.toFixed(2)} km`,
          vehicle.average_speed_kph === null ? "—" : `${vehicle.average_speed_kph.toFixed(1)} km/h`,
          `${vehicle.fuel_used_l.toFixed(2)} L`,
          `${vehicle.remaining_fuel_l.toFixed(2)} L${vehicle.fuel_feasible === false ? " · insufficient" : ""}`,
        ]);
      }
      $("vehicleTable").innerHTML = rows.map((row, index) =>
        `<tr>${row.map((cell, col) =>
          index === 0 ? `<th>${esc(cell)}</th>` : `<td>${esc(cell)}</td>`).join("")}</tr>`).join("");
      $("vehicleMetrics").hidden = false;
    }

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
      [`${number(result.trips)} trips dispatched`, `Fleet: ${result.fleet} ${result.vehicle}${result.fleet === 1 ? "" : "s"}.`],
      [result.delivered > result.stock ? "Delivered exceeds stock" : `${number(result.stock - result.delivered)} packs unused`,
        `Python returned ${number(result.stock)} packs of available supply.`],
    ];
    $("findings").innerHTML = findings.map(([title, detail]) => `<li><b>${esc(title)}</b><span>${esc(detail)}</span></li>`).join("");
    $("assumptions").textContent = result.assumptions || "Metrics reflect the Python simulation response and its stated assumptions.";
    $("resultBadge").hidden = false;
    $("resultContent").hidden = false;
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
