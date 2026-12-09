const MOCK = {
  scenario: "Baseline · R-001 test", vehicles: "2 relief trucks",
  supply: "400 food packs", strategy: "Closest-first",
  delivered: 400, unmet: 200, totalDemand: 600, time: "00:42:18", trips: 4, utilization: 85,
  centers: [
    { name: "Center A", demand: 180, delivered: 120 },
    { name: "Center B", demand: 160, delivered: 100 },
    { name: "Center C", demand: 140, delivered: 100 },
    { name: "Center D", demand: 120, delivered: 80 }
  ],
  // [minutes, cumulative packs]
  cumulative: [[0,0],[10,100],[20,200],[30,300],[42.3,400]],
  events: [
    ["00:00:00","Simulation started","600 packs demanded; 400 available"],
    ["00:02:15","Vehicles departed","2 trucks · 100 packs each · reloads"],
    ["00:08:41","Road interruption","R-001 blocked · illustrative test"],
    ["00:09:02","Route updated","Alternative route: R-002 → R-003"],
    ["00:42:18","Run completed","400 delivered; 200 demand unmet"]
  ],
  findings: [
    ["66.7% of demand met","All four centers received a partial allocation."],
    ["Supply shortfall: 200 packs","All 400 available packs were distributed."],
    ["Road closure handled","An illustrative R-001 interruption test."]
  ],
  // Scenario comparison
  runA: { name: "A — Baseline · all roads open", delivered: 400, unmet: 200, completion: "00:36:12", trips: 4, distance: 22.8, util: 82,
          waits: ["10:00","20:00","28:00","36:12"], cumulative: [[0,0],[10,100],[20,200],[30,300],[36.2,400]] },
  runB: { name: "B — Road interruption · R-001 interrupted", delivered: 400, unmet: 200, completion: "00:42:18", trips: 4, distance: 24.6, util: 85,
          waits: ["12:00","22:00","32:00","42:18"], cumulative: [[0,0],[12,100],[24,200],[34,300],[42.3,400]] }
};

// Helper: draw a step line chart as SVG. series = [{points, color, dashed}]
function stepChart(series, maxX, maxY){
  const W=520,H=190,L=34,B=24,T=10,R=10;
  const x = v => L + (v/maxX)*(W-L-R);
  const y = v => H-B - (v/maxY)*(H-B-T);
  let out = `<svg viewBox="0 0 ${W} ${H}" width="100%">`;
  for(let g=0; g<=maxY; g+=100){
    out += `<line x1="${L}" x2="${W-R}" y1="${y(g)}" y2="${y(g)}" stroke="var(--chart-grid)"/>`;
    out += `<text x="${L-6}" y="${y(g)+3}" fill="var(--chart-label)" font-size="9" text-anchor="end">${g}</text>`;
  }
  for(let t=0; t<=maxX; t+=10){
    out += `<text x="${x(t)}" y="${H-8}" fill="var(--chart-label)" font-size="9" text-anchor="middle">${t}</text>`;
  }
  series.forEach(s=>{
    let d = `M ${x(s.points[0][0])} ${y(s.points[0][1])}`;
    for(let i=1;i<s.points.length;i++){            // step shape: go across, then up
      d += ` L ${x(s.points[i][0])} ${y(s.points[i-1][1])} L ${x(s.points[i][0])} ${y(s.points[i][1])}`;
    }
    out += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" ${s.dashed?'stroke-dasharray="5 4"':''}/>`;
  });
  return out + `</svg>`;
}

// Helper: the sidebar is the same on both pages, so we build it once here.
function renderSidebar(active){
  const items = [
    ["Dashboard","Dashboard/dashboard.html"],["Simulation Setup","simulationSetup/simulation.html"],
    ["GIS Road Network","GIS/gis.html"],["Live 3D Simulation","Live%20Simulation/live-simulation.html"],
    ["Results","results.html"],["Scenario Comparison","comparison.html"]
  ];
  document.getElementById("sidebar").innerHTML =
    `<div class="brand">Ginatilan<br><span>ReliefSim</span> 3D</div>
     <div class="nav-label">MAIN</div>
     <div class="nav">` + items.map(([n,h]) =>
       `<a href="${h}" class="${n===active?'active':''}">${n}</a>`).join("") + `</div>
     <div class="nav-label">SYSTEM</div>
     <div class="nav"><a href="/Frontend/about.html">About the Project</a><a href="settings.html">Settings</a></div>`;
}
