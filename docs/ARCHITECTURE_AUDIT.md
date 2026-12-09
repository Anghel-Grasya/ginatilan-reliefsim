# Ginatilan ReliefSim architecture audit

Audited 25 November 2026. An authenticated, read-only `git ls-remote --symref origin HEAD refs/heads/main` confirmed GitHub `main` at `eb2db1ce65e49b4b5e024fbdb5652a25901f9447`, matching the local tracking ref. The planning branch starts from local terrain evaluation commit `7e94efe`, whose terrain work is absent from GitHub `main`. The two snapshots share the Python engine, API, projection, and original GIS files.

## What runs today

| Area | GitHub `main` | Local terrain evaluation |
| --- | --- | --- |
| Startup | `server.py` serves the dashboard, vendored Three.js r170, and same-origin JSON API on `127.0.0.1:8000`. Standard-library Python. | Same service. `run.ps1` also looks for the installed QGIS Python. |
| GIS and route | Python loads the bundled roads and boundary, publishes the graph, computes weighted shortest routes, and skips closed edge IDs per request. | Same graph, geometry, and IDs. |
| Map controls | Three.js orthographic scene. Flat ground, municipal boundary, seven styled road classes, orbit/pan/zoom, top and isometric views, route/closure overlays, illustrative facility markers. Road clicks return graph IDs. | Adds `/?view=terrain`, a bundled Mapzen-derived height grid, terrain-draped display geometry, 286 OSM footprints with assumed heights, and on-demand rendering. The bundled terrain predates the GLO-30 investigation. |
| Fleet model | Deterministic heap-based DES with homogeneous vehicles, finite packs, speed/capacity presets, outbound/return travel, loading/unloading delays, and nearest/priority dispatch. | Same model and API. |
| Results | Dashboard shows route distance, assumed driving estimate, delivery totals, trips, final delivery time, and a short log. It discards stale responses when scenario selections change. | Same outputs. Prior headless browser evidence covers both views, local resource use, and missing-terrain fallback. |
| Research work | No ML training, batch experiment export, operational LGU scenario dataset, event-driven vehicle playback, or timed hazard model. | Same research gaps. OSM buildings are public secondary data with unknown completeness and unverified height estimates. |

`app.js` owns map selections, closures and route requests, `web/scene.js` renders them, and `python-ui.js` submits the DES input and displays output. `web/api.js` wraps world and route reads. `gis.py` exposes graph metadata and validates selection IDs, and `simulation.py` owns routing and dispatch. The embedded `data.js` is a legacy snapshot outside the active UI. Existing POC evidence and assets are recorded in the [technology evaluation](TECHNOLOGY_EVALUATION.md).

## Road topology

Measured directly from `RoadGraph()` and the source files. The roads contain 159 LineStrings and two MultiLineStrings, with 2D longitude/latitude pairs. The boundary is one Ginatilan ADM3 MultiPolygon. Neither file declares a CRS. The app uses the GeoJSON WGS84 interpretation. Project documentation attributes the road file to OpenStreetMap and the boundary to geoBoundaries. Export date, boundary release, and field accuracy remain unconfirmed.

| Component (descending size) | Vertices | Edge links |
| --- | ---: | ---: |
| 1 | 5,379 | 5,417 |
| 2 | 138 | 138 |
| 3 | 35 | 34 |
| 4 | 30 | 29 |
| 5 | 11 | 10 |
| 6 | 9 | 8 |
| **Total** | **5,602** | **5,636** |

The largest component contains about 96% of vertices. Degrees 1/2/3/4 occur at 77/5,397/111/17 vertices. The snapshot has no isolated vertices or repeated unordered endpoint pairs. The sum of link lengths is 104,233.37 m, a graph geometry statistic. Road classes by source feature count and generated link count are trunk 3/127, secondary 9/906, tertiary 49/2,823, residential 41/461, service 17/53, unclassified 24/749, and track 18/517.

`RoadGraph` assigns IDs as vertices and edges are encountered in input order. It deduplicates vertices by lon/lat rounded to seven decimal places, uses consecutive vertices as undirected edges, skips collapsed links, and uses two-dimensional local distance as edge weight. Reordering or editing source geometry can change IDs. The graph does not infer intersections at arbitrary crossings or snap near misses. Source features carry some access, bridge, layer, incline, surface and one-way tags. Only `highway` reaches edge records. Component breaks could reflect clipping, mapping gaps or real separation. Inspect junctions and restrictions with evidence before proposing a versioned topology change.

| Source file | SHA-256 |
| --- | --- |
| `ginatilan_roads_clipped.geojson` | `ae71f5748117259b82831e4b79474d4f2fb61ce25682623da0b870653df51ac8` |
| `ginatilan_boundary.geojson` | `b300b2888cccb66b0b922afcf28366cc91b316390172f6cc96375fd517dd2908` |

## Geographic conversion in Three.js

Road longitude spans `123.30810599216629–123.38459815794012`° E and latitude spans `9.545929509540505–9.614311876183185`° N. `/api/world` publishes their midpoint `[123.3463520750532, 9.580120692861845]` as the local origin. `web/geo.mjs` uses a local equirectangular approximation. With `r = π/180`, `R = 6,371,000 m`, and all angles in decimal degrees before multiplication by `r`:

```text
x = (lon − lon0) × R × r × cos(lat0 × r)    east
z = −(lat − lat0) × R × r                   south
y = supplied display height in metres     up
```

The inverse uses x/z to recover lon/lat. North is negative z. The Python edge distance uses the pair's mean latitude instead of the shared origin latitude. The existing JS test compares every nonzero source segment against that distance to within 0.1%. On `main`, y consists of symbolic offsets on flat ground. On the terrain branch, the same x/z points are drawn at sampled height plus a display offset. Distances, closures, dispatch and graph coordinates remain two-dimensional. Road ribbons and facility markers have exaggerated display widths and sizes.

## Verified limitations and experiment impact

The table records behavior at the audited commit. The closure and replacement findings motivated the fixed-scenario implementation. See the [current simulation contract](API_CONTRACTS.md#fixed-scenarios) and [paired results](../experiments/README.md) for behavior after that change.

| Check | Observed result | Consequence |
| --- | --- | --- |
| Demo nodes `3215 → 2924` | 14,284.72 m, 780 vertices. Default DES delivers 500 packs in six trips, with 300 unmet and final delivery at 99 min. | Repeatable regression fixture. Facilities and inputs are illustrative. |
| Close edge `4654` | Route becomes 15,190.72 m with 787 vertices. DES sites change from `[2924,199,4033,2015]` to `[2924,4134,4624,2015]`. | Closure comparisons can change destinations and redistribute the same demand. Hold destination IDs and their demand fixed for paired experiments. |
| Close endpoint edges `2907,2908` | Route returns null, but DES substitutes four reachable synthetic sites and still delivers 500 packs. | The current DES does not count the selected isolated site as unmet. This is a demonstrated limitation for fixed-scenario experiments. |
| Demo with stock and demand of 50,000 | DES returns 50,000 delivered across 502 trips. The 500 returned events account for only 16,600 delivered packs. | Use aggregate results for metrics. Complete playback and per-event analysis need a fuller event contract. |
| Stock input `3.9` | Python accepts and normalizes it to `3`. | UI and experiments should send whole numbers. A future validation change should explicitly cover compatibility. |

Loading starts simultaneously when vehicles are ready and demand is reserved at dispatch. Arrival counts as delivery before the unloading delay. The engine models return travel internally and reports final delivery time. Without explicit return events, stable trip identifiers, and path per trip, the frontend has too little information for accurate replay. Routing ignores one-way, turn, and vehicle restrictions. Tone down claims about actual disaster response until independent data and site verification are available.

## Dependencies and evaluation decisions

- **Copernicus GLO-30.** Public S3 `HEAD` returned HTTP 200 for the `N09_00_E123_00` GeoTIFF covering the study bounds, reported 19,451,817 bytes and supports byte ranges. No raster body was downloaded or sampled during this audit. GLO-30 is a roughly 30 m digital surface model, including vegetation and structures. The handbook specifies WGS84 horizontal coordinates and EGM2008 vertical heights. Inspect the actual GeoTIFF metadata before cropping. Verify nodata, shoreline, roads and vertical reference, and carry the provider's modified-product notice into any derivative and credits. See the [exact public tile](https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N09_00_E123_00_DEM/Copernicus_DSM_COG_10_N09_00_E123_00_DEM.tif), [AWS Open Data listing](https://registry.opendata.aws/copernicus-dem/), [product handbook](https://dataspace.copernicus.eu/sites/default/files/media/files/2024-06/geo1988-copernicusdem-spe-002_producthandbook_i5.0.pdf), and [attribution requirements](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM).
- **SimPy.** Keep the working heap queue for December. SimPy's process model and capacity resources become useful if a measured loading-bay or vehicle contention requirement needs explicit queues. If approved, compare a tiny resource example against the same fixed scenarios, with timing and conservation parity. SimPy would add a dependency and migration would require checking event order, timing and reservation semantics. [SimPy documentation](https://simpy.readthedocs.io/en/latest/)
- **NetworkX.** Keep `RoadGraph` as authority. If approved, use a separate diagnostic `MultiGraph` with Python edge IDs as keys and metre weights for component and weighted route parity. Dropping one parallel edge must not remove another if a future snapshot contains them. Compare distances and reachability since equal-cost node order may differ. No routing dependency is needed for the current size or features. [NetworkX multigraph](https://networkx.org/documentation/stable/reference/classes/multigraph.html) and [shortest paths](https://networkx.org/documentation/stable/reference/algorithms/shortest_paths.html)
- **scikit-learn.** Plan an optional offline regression experiment. Keep the dashboard and server standard-library-only. Compare the existing policy rules directly in paired scenarios, then test an ML surrogate under held-out scenario groups if dependencies are approved. The experiment protocol and claim limits are in the [team plan](../TEAM_IMPLEMENTATION_PLAN.md).

## Test results on 25 November 2026

| Snapshot | Python `unittest discover -v` | JS test runner |
| --- | --- | --- |
| Verified GitHub `main` commit, tested from a fresh local archive | 17 passed, 0 failed | 3 passed, 0 failed (`test_geo.mjs`) |
| Local terrain evaluation, planning branch base | 21 passed, 0 failed | 6 passed, 0 failed (`test_geo.mjs`, `test_terrain.mjs`) |

The test environment used the installed QGIS CPython 3.12.15 and Node 26.13.0. The Windows `python` entry on PATH is a Store alias on this PC. Node was run with `--experimental-test-isolation=none` to avoid a sandboxed subprocess; normal contributor instructions and the fallback command are in the team plan. Prior browser evidence for the terrain branch is preserved. This planning audit did not recapture browser results or benchmark the target laptop.
