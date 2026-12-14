# Milestone 3 vehicle playback

The map plays an authoritative Python trip timeline on the same Ginatilan graph used for route selection. This implementation starts from `bdb9e0f`, which includes the fixed-scenario work, the team audit, and the offline terrain proof of concept. The baseline dashboard could calculate and draw a route and show a short simulation log. It did not render vehicles or expose return phases. The baseline passed 32 Python tests and six JavaScript tests.

## Demo

Start `python server.py` or use `run.ps1`, then open `http://127.0.0.1:8000/?view=terrain`. Use a server started from this branch. A previously running Python server can still have the older API loaded.

1. Load the connected demo, or select an illustrative warehouse and receiving point by clicking roads in the corresponding selection mode.
2. Choose one truck, set both starting stock and receiver demand to 100, and run the Python simulation. The dashboard uses that one fixed receiver. The API still accepts a list of fixed receivers.
3. Choose **Start** and **Follow vehicle**. At 1×, one wall-clock second advances one simulated minute. Pause or resume, choose 1×, 2×, 5× or 10×, and reset to replay the same timeline. Switching the camera does not change simulation time or results.
4. Clear or close roads and run again with the same warehouse, receiver, stock, demand and fleet. **Compare Python runs** keeps the last two distinct policy or closure variants for the current inputs in this tab. The table reports already computed final outcomes. The playback logistics panel shows totals and vehicle states at the current simulated time.

For the demo warehouse `3215` and receiving point `2924`, the one-truck run travels along 780 graph vertices. It loads from minutes 0 to 4, arrives at 38.28, finishes unloading at 41.28 and becomes available at the warehouse again at 75.57. Until unloading completes the cargo remains on the truck and the demand remains outstanding. A returned trip counts at warehouse arrival. [API contract](API_CONTRACTS.md#vehicle-playback-timeline)

## Verification

| Acceptance check | Evidence |
| --- | --- |
| Real map, route and terrain-following vehicle | Headless Chrome used the local terrain view and real `/api/simulate`. Native road clicks selected the warehouse and fixed receiver. A moving truck's position lay on the independently fetched Python route. Its elevation matched the rendered terrain plus the display offset. |
| Load, depart, unload, deliver and return | One truck reached 75.57 minutes with 100 delivered, one returned trip and the original warehouse position. It showed zero deliveries while unloading. |
| Start, pause, resume, reset and speed | Chrome froze the clock and vehicle position during pause, resumed the run, and restored the original stock and time on reset. JavaScript tests confirmed identical event order and final totals at all four speeds. |
| Camera and simultaneous vehicles | Chrome showed two outbound trucks with separate color-coded IDs, followed vehicle 2, and switched to free orbit, isometric, and top-down views. Both trucks delivered and returned for a total of 200 packs and two trips. |
| Closure rerun with fixed locations | Native clicks on edge `4654` changed the demo route from 14.28 km to 15.19 km. The comparison displayed both variants under warehouse `3215` and receiver `2924`. The detour completed unloading at minute 43.46. |
| Unreachable receiver | Native clicks on edges `2907` and `2908` isolated node `2924`. The view reported 200 packs unmet, retained 200 in supply, and recorded zero deliveries and zero trips. |
| Flat map and terrain fallback | Chrome obtained the expected 500 packs and five trips in the flat view with the default fixed scenario. Blocking the terrain file still opened the flat fallback. |
| Conservation, deterministic results and regressions | 38 Python tests and 11 JavaScript tests passed. Tests cover complete trip phases, repeated runs, graph-compatible routes, fixed demand, full event lists above the legacy cap and stock conservation during playback. Source GIS and terrain checksum tests pass. |

To reproduce the browser checks, use installed Chrome and Node 26 with the Python server running.

```powershell
node tools/browser_review.mjs --playback-single
node tools/browser_review.mjs --playback
```

The script prints results and a temporary chase-view screenshot path. It uses port 8000 by default. If that port has an older server running, start a review instance on a free port and set `RELIEFSIM_REVIEW_URL` in the Node terminal.

```powershell
python -c "from server import Handler, ThreadingHTTPServer; ThreadingHTTPServer(('127.0.0.1', 8123), Handler).serve_forever()"
# In a second terminal:
$env:RELIEFSIM_REVIEW_URL = 'http://127.0.0.1:8123'
node tools/browser_review.mjs --playback
```

Use an installed CPython path if the Windows Store alias is on `PATH`. For JS tests in a sandbox that blocks subprocesses, add `--experimental-test-isolation=none` before `--test`.

## Model and display scope

Facilities, quantities, speeds and service times are illustrative. Stock is reserved at loading start, delivery counts after unloading, and returns follow the reverse path on the static undirected graph. All vehicles may load simultaneously, including multiple departures at the same location and time. Trucks that share a modeled location also share it on the map, with separate color-coded badges. Models are enlarged and clearance above the terrain is for rendering. At this milestone terrain height did not change simulation travel time; later versions add grade-based speed and fuel use (see `API_CONTRACTS.md`, Terrain speed and fuel). The legacy arrival-based measure remains available as `makespan_min`. A sustained hardware performance benchmark is separate from the headless functional browser checks.
