(() => {
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
  const fmt = value => Number.isFinite(value) ? value.toLocaleString() : "N/A";
  const pct = (value, total) => total > 0 ? `${(value / total * 100).toFixed(1)}%` : "N/A";
  const mins = value => Number.isFinite(value) ? `${value.toFixed(2)} min` : "N/A";

  function renderSidebar() {
    const items = [["Dashboard", "Dashboard/dashboard.html", "house"], ["Simulation Setup", "simulationSetup/simulation.html", "sliders-horizontal"],
      ["GIS Road Network", "GIS/gis.html", "map"], ["Live 3D Simulation", "Live%20Simulation/live-simulation.html", "circle-play"],
      ["Results", "results.html", "chart-no-axes-column-increasing"], ["Scenario Comparison", "comparison.html", "layers"]];
    $("sidebar").innerHTML = `<a class="logo" href="Dashboard/dashboard.html"><i data-lucide="map" aria-hidden="true"></i><span><strong>Ginatilan</strong><small>ReliefSim 3D</small></span></a><p class="menu-title">MAIN</p>
      <nav aria-label="Main navigation">${items.map(([name, href, icon]) => `<a href="${href}" ${name === "Scenario Comparison" ? 'class="active" aria-current="page"' : ""}><i data-lucide="${icon}" aria-hidden="true"></i>${name}</a>`).join("")}</nav>
      <p class="menu-title system">SYSTEM</p><nav aria-label="System navigation"><a href="about.html"><i data-lucide="info" aria-hidden="true"></i>About the Project</a><a href="settings.html"><i data-lucide="settings" aria-hidden="true"></i>Settings</a></nav>`;
    if (window.lucide) window.lucide.createIcons();
  }

  function validRun(run) {
    const r = run?.result;
    if (!r || typeof run.scenario?.name !== "string" || !Array.isArray(r.destinations) ||
        !Array.isArray(r.playback?.events) || !Number.isFinite(r.delivered) || !Number.isFinite(r.unmet) ||
        !Number.isFinite(r.demand) || !Number.isFinite(r.stock) || !Number.isFinite(r.trips) ||
        !Number.isFinite(r.delivery_completed_min)) return false;
    const demand = r.destinations.reduce((sum, site) => sum + site.demand, 0);
    const delivered = r.destinations.reduce((sum, site) => sum + site.delivered, 0);
    const timeline = r.playback.events.filter(event => event.type === "DELIVER")
      .reduce((sum, event) => sum + event.quantity, 0);
    return demand === r.demand && delivered === r.delivered && timeline === r.delivered;
  }

  function label(run, index) {
    const r = run.result;
    const strategy = r.strategy === "nearest" ? "Closest-first" : r.strategy === "priority" ? "Highest-need-first" : r.strategy;
    return `${run.scenario.name} · ${strategy} · ${r.fleet} × ${r.vehicle} · ${fmt(r.delivered)} delivered · Run ${index + 1}`;
  }

  function chartSeries(a, b) {
    const series = run => {
      const events = run.result.playback.events.filter(event => event.type === "DELIVER").sort((x, y) => x.minute - y.minute);
      let sum = 0;
      return [[0, 0], ...events.map(event => { sum += event.quantity; return [event.minute, sum]; })];
    };
    const pointsA = series(a), pointsB = series(b);
    const endX = Math.max(1, ...pointsA.map(p => p[0]), ...pointsB.map(p => p[0]));
    const endY = Math.max(1, Math.ceil(Math.max(a.result.delivered, b.result.delivered) / 100) * 100);
    const W = 520, H = 190, L = 42, B = 30, T = 12, R = 12;
    const x = v => L + v / endX * (W - L - R), y = v => H - B - v / endY * (H - B - T);
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative Python deliveries for both selected runs">`;
    for (let i = 0; i <= 4; i++) {
      const amount = endY * i / 4, minute = endX * i / 4;
      svg += `<line x1="${L}" x2="${W - R}" y1="${y(amount)}" y2="${y(amount)}" stroke="var(--chart-grid)"/>`;
      svg += `<text x="${L - 6}" y="${y(amount) + 3}" fill="var(--chart-label)" font-size="9" text-anchor="end">${Math.round(amount)}</text>`;
      svg += `<text x="${x(minute)}" y="${H - 8}" fill="var(--chart-label)" font-size="9" text-anchor="middle">${minute.toFixed(endX < 10 ? 1 : 0)}</text>`;
    }
    for (const [points, color, dash] of [[pointsA, "var(--chart-series-a)", ""], [pointsB, "var(--chart-series-b)", ' stroke-dasharray="5 4"']]) {
      let d = `M ${x(points[0][0])} ${y(points[0][1])}`;
      for (let i = 1; i < points.length; i++) d += ` L ${x(points[i][0])} ${y(points[i - 1][1])} L ${x(points[i][0])} ${y(points[i][1])}`;
      svg += `<path d="${d}" fill="none" stroke="${color}" stroke-width="2"${dash}/>`;
    }
    $("chart").innerHTML = `${svg}</svg>`;
    $("chartHint").textContent = `Run A: ${fmt(a.result.delivered)} delivered · Run B: ${fmt(b.result.delivered)} delivered · simulated minutes`;
  }

  function render() {
    const runs = window.ReliefSimSimulationState.getPreviewRuns().filter(validRun);
    if (runs.length < 2) {
      $("emptyState").hidden = false;
      return;
    }
    $("comparisonContent").hidden = false;
    for (const [id, selected] of [["selA", 0], ["selB", 1]]) {
      $(id).innerHTML = runs.map((run, index) => `<option value="${index}" ${selected === index ? "selected" : ""}>${esc(label(run, index))}</option>`).join("");
      $(id).addEventListener("change", update);
    }
    update();

    function update() {
      const indexA = Number($("selA").value);
      let indexB = Number($("selB").value);
      if (indexA === indexB) {
        indexB = indexA === 0 ? 1 : 0;
        $("selB").value = String(indexB);
      }
      const a = runs[indexA]?.result ? runs[indexA] : runs[0];
      const b = runs[indexB]?.result ? runs[indexB] : runs[1];
      const A = a.result, B = b.result;
      const rows = [
        ["Metric", label(a, indexA), label(b, indexB)],
        ["Scenario", a.scenario.name, b.scenario.name],
        ["Strategy", A.strategy, B.strategy], ["Vehicles", `${A.fleet} × ${A.vehicle}`, `${B.fleet} × ${B.vehicle}`],
        ["Warehouse node", fmt(A.start), fmt(B.start)],
        ["Available supply", `${fmt(A.stock)} packs`, `${fmt(B.stock)} packs`], ["Total demand", `${fmt(A.demand)} packs`, `${fmt(B.demand)} packs`],
        ["Receiving points", fmt(A.destinations.length), fmt(B.destinations.length)],
        ["Delivered", `${fmt(A.delivered)} packs (${pct(A.delivered, A.demand)})`, `${fmt(B.delivered)} packs (${pct(B.delivered, B.demand)})`],
        ["Unmet demand", `${fmt(A.unmet)} packs`, `${fmt(B.unmet)} packs`],
        ["Delivery completion", mins(A.delivery_completed_min), mins(B.delivery_completed_min)],
        ["Completed trips", fmt(A.trips), fmt(B.trips)], ["Unreachable demand", `${fmt(A.unreachable_demand)} packs`, `${fmt(B.unreachable_demand)} packs`],
        ["Blocked road edge IDs", A.blocked?.length ? A.blocked.join(", ") : "None", B.blocked?.length ? B.blocked.join(", ") : "None"],
      ];
      $("perf").innerHTML = rows.map((row, index) => `<tr>${row.map((value, col) => index === 0 || col === 0
        ? `<th>${esc(value)}</th>` : `<td class="${col === 1 ? "teal" : "purple"}">${esc(value)}</td>`).join("")}</tr>`).join("");

      const sitesA = new Map(A.destinations.map(site => [site.id, site]));
      const sitesB = new Map(B.destinations.map(site => [site.id, site]));
      const ids = [...new Set([...sitesA.keys(), ...sitesB.keys()])];
      const centerRows = [["Receiver", "Run A demand / delivered", "Run B demand / delivered"]];
      ids.forEach(id => {
        const sa = sitesA.get(id), sb = sitesB.get(id);
        centerRows.push([`${sa?.name || sb?.name || id}${sa?.node !== undefined ? ` · node ${sa.node}` : sb?.node !== undefined ? ` · node ${sb.node}` : ""}`,
          sa ? `${fmt(sa.demand)} / ${fmt(sa.delivered)}${sa.reachable === false ? " (unreachable)" : ""}` : "No matching receiver",
          sb ? `${fmt(sb.demand)} / ${fmt(sb.delivered)}${sb.reachable === false ? " (unreachable)" : ""}` : "No matching receiver"]);
      });
      $("centers").innerHTML = centerRows.map((row, index) => `<tr>${row.map(value => index === 0 ? `<th>${esc(value)}</th>` : `<td>${esc(value)}</td>`).join("")}</tr>`).join("");
      chartSeries(a, b);

      const deliveredDelta = B.delivered - A.delivered;
      const completionDelta = B.delivery_completed_min - A.delivery_completed_min;
      $("diffText").textContent = `Run B minus Run A: delivered packs ${deliveredDelta >= 0 ? "+" : ""}${fmt(deliveredDelta)}; ` +
        `delivery completion time ${completionDelta >= 0 ? "+" : ""}${completionDelta.toFixed(2)} simulated minutes; ` +
        `completed trips ${B.trips - A.trips >= 0 ? "+" : ""}${B.trips - A.trips}. Differences describe these selected runs only.`;
    }
  }

  renderSidebar();
  render();
})();
