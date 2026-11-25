GINATILAN RELIEFSIM — MILESTONE 2: THREE.JS GIS + PYTHON ENGINE
Updated 25 November 2026. General-calamity academic demonstration, PC 212.

START (Windows PowerShell)
1. Open a terminal in this folder.
2. Run: python server.py
   If Python is not on PATH, run: .\run.ps1
   On the inspected school PC, this installed QGIS Python works:
   & 'C:/Program Files/QGIS 3.44.15/apps/Python312/python.exe' server.py
3. Open http://127.0.0.1:8000 in current Chrome or Edge (WebGL2 required).
   Do not double-click index.html. The Python APIs require the local server.
4. Click Load connected GIS demo. A Python-generated 14.28 km route appears
   between two illustrative facilities on the actual Ginatilan GIS network.
5. Try Top-down / Isometric 3D, drag to orbit, right-drag to pan, scroll to zoom.
6. Select Warehouse / Receiving point, then click near a road to change a site.
7. Block / reopen road toggles a clicked graph link and recalculates in Python.
8. Run Python simulation retains the existing multi-destination engine.
9. Ctrl+C in the server terminal stops the server.

TERRAIN TECHNOLOGY EVALUATION (25 November 2026)
Open http://127.0.0.1:8000/?view=terrain for the free, offline terrain POC.
Use Inspect building cluster for OSM footprints with explicitly assumed heights.
The original flat map remains at /. Both views use unchanged Python graph IDs,
route distances and simulation logic. No API keys, accounts or billing needed.
Read docs/TECHNOLOGY_EVALUATION.md for the recommendation, four-option comparison,
December plan and observed browser screenshots. Source terms and limitations are
in assets/gis/ATTRIBUTION.md. Google coverage for Ginatilan is NOT verified.

No package installation or build step is needed. Three.js r170 is stored in
vendor/ with its MIT license. All browser assets are local; runtime works offline.

WHAT IS VERIFIED / ASSUMED?
- Checked file contents: 161 road features, 5,602 nodes, 5,636 graph links,
  six connected components, geographic coordinate ranges and original checksums.
- Public secondary sources: supplied OSM roads / geoBoundaries attribution.
  GIS inspection does not establish survey accuracy, road safety or passability.
- LGU-confirmed records: none supplied.
- Illustrative: selected facilities, synthetic additional destinations, closures,
  supplies, fleet, speeds, capacities, demand and service times.
- Missing: independently validated elevation, official facilities, fleet/demand
  history and access rules. The optional terrain view has public resampled DEM
  data and 286 OSM footprints; neither is field validated. All building heights
  include assumptions. The default map remains flat.

CHECKS
python -m unittest discover -v          (21 Python tests; 17 pre-existing)
node --test test_geo.mjs test_terrain.mjs (6 JS tests; 3 pre-existing)

The APIs, datasets and projection passed automated checks. Both views were also
checked in installed headless Chrome, including route/DES output, native mouse
selection, closure/reopen and idle rendering. See docs/evidence for screenshots
and metrics. Sustained performance on the target laptop remains to be measured.

FILES AND LIMITATIONS
AUDIT.md: complete architecture audit and known pre-existing engine issues.
MILESTONE_2.md: changed files, methods, demonstration, evidence and next work.
simulation.py: preserved Python routing / discrete-event model.
gis.py: read-only dataset metadata and presentation graph contract.
server.py: standard-library server, /api/world, /api/route, /api/simulate.
web/: projection, real Three.js scene and Python API client.
app.js / python-ui.js: dashboard and Python integration.
Original GeoJSON and data.js: preserved; data.js is no longer loaded by the UI.

Current DES limitations remain: simultaneous loading, synthetic destinations
chosen after closures, no explicit return events, final delivery excludes last
return, events truncated at 500. Vehicle animation, chase camera, event playback,
CSV, additional metrics and fixed-scenario comparisons belong to milestones 3–7.
No fake JavaScript dispatch animation is presented as simulated delivery.

DATA ATTRIBUTION
OpenStreetMap contributors (ODbL) / geoBoundaries, per supplied documentation.
Preserve provider attribution and applicable redistribution terms.

