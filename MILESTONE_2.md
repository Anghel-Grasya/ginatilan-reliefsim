# Milestone 2 — actual Three.js GIS scene

Implemented 25 November 2026. Read `AUDIT.md` for the existing architecture,
dataset inspection and engine limitations. This is a general-calamity academic
demonstration, not a reconstruction of a historical disaster.

## Files changed and why

| File | Change |
| --- | --- |
| `gis.py` | Read-only GIS metadata, provenance, components, checksums, connected demo selections and graph-ID validation. |
| `server.py` | Keep the standard-library server and simulation endpoint; add `GET /api/world` and `POST /api/route`, validate selections, serve JavaScript module MIME types. |
| `web/geo.mjs` | Geographic-to-metre conversion and seven distinct road styles. |
| `web/scene.js` | Real Three.js/WebGL scene, boundary polygon, road ribbons, grid, facility meshes, projected labels, orbit/pan/zoom, isometric and top-down views. |
| `web/api.js` | Small client for Python world/route endpoints. |
| `app.js` | Bind the existing dashboard to the scene and Python routes. Remove the duplicate JavaScript graph and fixed-duration decorative dispatch. |
| `python-ui.js` | Preserve Python DES runs; discard stale responses when inputs change and label outputs accurately. |
| `index.html`, `style.css` | Camera and demo controls, facility coordinates, road legend, evidence statuses, accessible status messages and a stable WebGL viewport. |
| `vendor/` | Pinned local Three.js 0.170.0 + OrbitControls and MIT license. No package installation or CDN dependency at runtime. |
| `test_gis.py`, `test_server.py`, `test_geo.mjs` | Dataset integrity, graph contract, real HTTP requests, closure handling, original engine behavior and geographic proportions. |
| `run.ps1`, readmes, audit and this record | Startup with the installed Python even when PATH is incomplete, methodology and reproducible verification. |

`simulation.py`, `test_simulation.py`, `data.js` and the original GeoJSON files
are unchanged. `data.js` is retained for reference; the active UI now obtains
the authoritative graph from Python. Browser-only GIS replacement is removed
because it could silently use different node/edge IDs from the backend.

## Geographic method

Scene origin: the midpoint of the road longitude/latitude bounds. With radians
per degree `r`, mean origin latitude `lat0`, and Earth radius 6,371,000 m:

```
x = (longitude - longitude0) * r * R * cos(lat0)   # east
z = -(latitude - latitude0) * r * R               # south
y = symbolic display layer / marker height       # never observed elevation
```

This local equirectangular approximation preserves geographic proportions for
this municipal footprint. It is not a surveyed projected CRS. Tests compare
every nonzero supplied road segment with the engine's geographic distance and
require less than 0.1% relative display error. The grid spacing is 1 km. Road
widths and facility sizes are deliberately exaggerated for visibility and are
not observed physical dimensions. Top-down uses an orthographic camera;
isometric 3D uses the same real scene with an angled camera.

No DEM or elevation is available. The flat plane and display offsets are clearly
labeled. The geographic boundary and roads are supplied public secondary data.
Selected warehouse/receiving markers and closures are explicitly illustrative.
No real facility designation or LGU confirmation is implied.

## Local demonstration

1. Start `python server.py` (or `.\run.ps1` if your existing PowerShell execution
   policy allows local scripts; otherwise run the Python executable directly as
   shown in `README_START_HERE.txt`).
2. Open <http://127.0.0.1:8000> in a current Chrome or Edge with WebGL2 support.
   All scripts are local. Internet access is not required after checkout.
3. Click **Load connected GIS demo**. It chooses illustrative warehouse node
   **3215** and receiving node **2924**, then calls Python routing. Expect
   **14.28 km**, **780 vertices** and two labeled facility meshes.
4. Switch **Top-down** / **Isometric 3D**; drag to orbit, right-drag to pan,
   scroll/pinch or use +/− to zoom, and use **Fit all** to restore the view.
5. Select **Warehouse** or **Receiving point**, then click near a road. Confirm
   that displayed node coordinates and facility labels change. No confirmed
   real-world warehouse or receiving center is claimed.
6. Select **Block / reopen road**, zoom in and click a green route segment.
   The segment turns red and Python recalculates. Depending on topology,
   distance changes or an unreachable message appears. Click again to reopen;
   **Clear road closures** removes all illustrative blocks.
7. Reload the connected demo (clears closures), then **Run Python simulation**.
   Defaults: 500 supply, 800 demand, two trucks, closest first. Expect 500 packs,
   six trips, 300 unmet and 99.00 minutes to the final delivery. Change strategy
   to highest remaining need first and run: five trips and 91.91 minutes.
   These are calculated illustrative outcomes, not historical findings or
   evidence that one strategy is generally superior.

## Verification evidence

Story: load the supplied GIS → obtain the exact Python graph → select a connected
sample pair → calculate Python routes → render overlays → run the existing DES.

| Boundary | Evidence |
| --- | --- |
| Baseline engine | All five original tests passed before changes. |
| API → original GIS | 161 features; 5,602 nodes; 5,636 links; six components. Both original SHA-256 checksums match. |
| Python graph → response | HTTP tests compare all returned nodes/edges with the engine, including ordering. |
| Selections → route | Real HTTP demo route equals Python `RoadGraph.shortest`; live server returns 14,284.72 m / 780 vertices. |
| Closures → route | Closing secondary-road edge 4654 changes the demo route from 14,284.72 m to 15,190.72 m and excludes the closed link. Closing edge 5211, or all origin incident links, makes it unreachable. Reopening restores the baseline. Invalid IDs return HTTP 400. |
| Simulation → response | Both strategies exercised over real HTTP, stock/demand conserved, quantities equal delivery events. |
| Projection | All nonzero source segments pass the <0.1% display-distance tolerance; axis direction and round trips pass. |
| Local assets | HTML import map and all rendering modules return HTTP 200 with JavaScript MIME types. Syntax checks pass. |
| Browser rendering/interactions | **Not visually verified in this session.** Browser connector returned “No browser is available”; native Computer Use returned “native pipe is unavailable.” Follow the manual demonstration above to complete this boundary. |

Commands run successfully:

```
python -m unittest -v        # 17 tests, including all five original tests
node --test test_geo.mjs    # 3 tests; Node is for development checks only
node --check app.js
node --check python-ui.js
node --check web/scene.js
```

The working interpreter in this session was
`C:\Users\A S U S\AppData\Local\Python\pythoncore-3.14-64\python.exe`.
No Python packages were installed. The MSYS interpreter was incomplete and was
not modified. No GPU/browser render or screenshot is claimed as verified.

## Unresolved limitations / next milestones

- Milestones 3–4: actual truck/car/motorcycle geometry, wheels, route-leg and
  event-driven motion, simulation clock, play/pause/reset and chase camera.
  No decorative motion is substituted for those requirements.
- Milestones 4–5: serialized/limited loading resources, explicit service/return
  events, complete timelines, fixed requested destinations under closures and
  vehicle restrictions. The existing engine still chooses reachable synthetic
  destinations after closures and may omit an unreachable selected point.
- Milestone 6: fixed-scenario comparisons, CSV, total return completion time,
  utilization, destination waiting metrics, mixed fleet and additional controls.
- Milestone 7: LGU data validation/import contracts and provenance, then future
  ML experiments only when adequate observed training/validation data exist.
- Graph topology remains based on shared coordinates; road crossings, direction,
  safety, surface and access rules are not validated or inferred.

Technical references: [Three.js](https://threejs.org/) and
[OrbitControls](https://threejs.org/docs/#examples/en/controls/OrbitControls).
