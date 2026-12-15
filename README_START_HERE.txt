GINATILAN RELIEFSIM — MILESTONE 3: PYTHON-DRIVEN VEHICLE PLAYBACK
Updated 25 November 2026. General-calamity academic demonstration, PC 212.

DECEMBER 9 LGU INTEGRATION
See DEMO_DEC9.md for local kit setup, the timed walkthrough and test commands.
Open http://127.0.0.1:8000/?scenario=odette for the Odette reference.
2021 affected-family counts and 2022 candidate facilities have distinct source
years. Demand, fleet operations and the closure are illustrative.

START (Windows PowerShell)
1. Open a terminal in this folder.
2. Run: python server.py
   If Python is not on PATH, run: .\run.ps1
   On the inspected school PC, this installed QGIS Python works:
   & 'C:/Program Files/QGIS 3.44.15/apps/Python312/python.exe' server.py
3. Open http://127.0.0.1:8000 in current Chrome or Edge (WebGL2 required).
   Do not double-click index.html. The Python APIs require the local server.
4. The home page opens Simulation Setup. Use the sidebar to reach Dashboard or GIS Road Network.
   For the standalone demo below, open http://127.0.0.1:8000/index.html and
   click Load connected GIS demo. A Python-generated 14.28 km route appears
   between two illustrative facilities on the actual Ginatilan GIS network.
5. Try Top-down / Isometric 3D, drag to orbit, right-drag to pan, scroll to zoom.
6. Select Warehouse / Receiving point, then click near a road to change a site.
7. Block / reopen road toggles a clicked graph link and recalculates in Python.
8. Start with 1 truck and 100 packs of starting stock and receiver demand.
   Click Run Python simulation, then Start. Use Pause/Resume, Reset playback,
   speed and Follow vehicle above the map. At 1x, one real second plays one
   simulated minute. The selected receiver gets all of the specified demand.
9. Block a link and run again with the same inputs. Compare Python runs below
   the map. An isolated receiver retains its unmet demand in the results.
10. Ctrl+C in the server terminal stops the server.

See docs/MILESTONE_3_PLAYBACK.md for the walkthrough and verification.

OFFLINE 3D TERRAIN
The standalone view at http://127.0.0.1:8000/index.html includes offline elevation,
Sentinel-2 imagery and OSM buildings. Choose Flat fallback for the grid.
Use Town centre for a close look at OSM footprints with illustrative heights.
Both views use the same Python graph IDs, routing and event results. The demo
runs with local files. Source terms and limitations are in assets/gis/ATTRIBUTION.md.
See docs/TECHNOLOGY_EVALUATION.md for the November renderer and provider comparison.

No package installation or build step is needed. Three.js r170 is stored in
vendor/ with its MIT license. All browser assets are local; runtime works offline.

VEHICLE PAYLOAD CONFIGURATION
Edit max_payload_kg and capacity in simulation.py's VEHICLES table to tune the
illustrative per-vehicle limits. The seven named models use the requested initial
payload assumptions; POST /api/simulate can override the selected vehicle's limit
with max_payload_kg. Payload and pack-count limits both apply, and a delivery is
split into legal trips. These values are simulation assumptions, not manufacturer
ratings. The API publishes current limits in /api/world vehicle_profiles.

WHAT IS VERIFIED / ASSUMED?
- Checked file contents: 161 road features, 5,602 nodes, 5,636 graph links,
  six connected components, geographic coordinate ranges and original checksums.
- Public secondary sources: supplied OSM roads / geoBoundaries attribution.
  GIS inspection does not establish survey accuracy, road safety or passability.
- Local LGU integration: DROMIC impact counts and a 2022 candidate facility list
  are available when the academic kit is present. The GIS sandbox uses sample sites.
- Illustrative: selected facilities, example API destinations, closures,
  supplies, fleet, speeds, capacities, demand and service times.
- Awaiting local validation: elevation accuracy, building heights, official
  facility use, fleet and demand history, and physical road access. The default
  view uses a public resampled elevation grid and 286 OSM footprints. Tree
  placement, roof colours and building heights are illustrative.

CHECKS
python -m unittest discover -v
node --test test_geo.mjs test_terrain.mjs test_playback.mjs
node tools/browser_review.mjs --playback (running local server and Chrome)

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

Current DES assumptions include simultaneous loading, constant travel speed,
fixed service times and undirected roads. The legacy summary caps events at 500.
The playback response includes every event through return and availability.

DATA ATTRIBUTION
OpenStreetMap contributors (ODbL) / geoBoundaries, per supplied documentation.
Preserve provider attribution and applicable redistribution terms.

