# Ginatilan ReliefSim: technology evaluation

Decision date: **25 November 2026**. Target: December 2026 academic submission.
Review branch: `feature/real-terrain-evaluation`. Baseline commit: `eb2db1c`.

## Recommendation

Use **the existing Three.js renderer with a bounded, bundled terrain grid and
OSM building footprints for December**. This branch implements that option,
retains the flat view at `/`, and adds the POC at `/?view=terrain`. It requires
no accounts, keys, npm packages or billing and operates with the local Python
server while disconnected from the internet. This is a recommendation based on
the remaining schedule, existing working interfaces and bounded scene size;
it does not mean Three.js has better GIS capabilities than Cesium.

CesiumJS is the preferred later migration if the project needs large-area LOD,
globe coordinates, streaming 3D Tiles or independently managed GIS layers.
MapLibre is a credible choice for a map-centered dashboard. Do not adopt Google
Photorealistic 3D Tiles for this deadline: **Ginatilan-specific photorealistic
mesh coverage remains unverified**, and direct API access requires billing.
No Google project, API request with a key, paid dependency or billing was created.

## Repository inspection and preserved contract

Inspected `simulation.py`, `server.py`, `gis.py`, `web/scene.js`, `web/geo.mjs`,
`web/api.js`, `app.js`, `python-ui.js`, HTML/CSS, legacy `data.js`, both original
GeoJSONs, existing tests, readmes, `AUDIT.md`, `MILESTONE_2.md`, handoff and Git hook.
No `AGENTS.md` was found in the checkout. Existing audit documents describe
earlier versions; inspect the current source when applying their findings.

| Available evidence | Finding |
| --- | --- |
| Road geometry | 161 features: 159 LineStrings, 2 MultiLineStrings; seven highway classes |
| Graph | 5,602 nodes, 5,636 undirected links; components 5,379 / 138 / 35 / 30 / 11 / 9 |
| Longitude extent | 123.30810599216629–123.38459815794012° E |
| Latitude extent | 9.545929509540505–9.614311876183185° N |
| Coordinates | Two-dimensional GeoJSON lon/lat; no explicit CRS member; interpreted as WGS84 under GeoJSON convention |
| Existing elevation/buildings | Neither supplied in the baseline |
| Boundary | One supplied Ginatilan ADM3 polygon feature; geoBoundaries attribution in project documentation |
| Simulation | Deterministic Python routing and fleet DES using standard library only |
| Current rendering | Locally vendored Three.js 0.170.0, orthographic camera, flat ground, local metre projection |

The engine and API files are unchanged. `/api/world` still owns node/edge ordering.
No OSM IDs replace graph IDs. `world.nodes` remain `[longitude, latitude]` pairs;
no Z values are inserted. The local origin is the road-bounds midpoint, with
x east, z south, units metres. Elevation only supplies scene y. The new building
way IDs are in a separate layer and never sent to Python routing. Original GIS
checksums and graph equality remain enforced by the existing tests.

Geographic placement is feasible with these coordinates and downloaded terrain.
Its independent accuracy is a separate question. The local projection already
passes a <0.1% segment-distance difference test against the engine. An eventual
Cesium adapter must use `Cartesian3.fromDegrees(lon, lat)` and attach explicit
`pythonNodeId` / `pythonEdgeId` properties; never rebuild a browser graph.
A MapLibre adapter should create one GeoJSON feature per Python edge with its
array index as feature ID and read that ID from map picks.

## Technology comparison

Estimates below are engineering estimates for one developer familiar with this
repo, including integration and basic verification. They are not vendor claims
or measured comparative benchmarks. Data validation and academic writing add time.

| Option | Geographic/visual capability | Dependencies and access | Offline and restrictions | Estimated effort from baseline |
| --- | --- | --- | --- | --- |
| **CesiumJS + World Terrain + OSM Buildings** | Geocentric globe, terrain LOD, terrain-clamped roads, streamed building tiles; OSM geometry is not photogrammetry | Apache-2.0 client plus workers/assets; typical curated-content workflow uses free ion account and scoped browser token; own data can be served without ion | Hosted ion content needs internet and its own content terms; free client license does not grant bulk offline export; offline requires separately licensed local terrain/buildings and tiling pipeline | Medium: 5–8 working days online adapter; add 3–5 for a reproducible offline pipeline |
| **Google Photorealistic 3D Tiles** | Potential textured city mesh where covered; does not provide a routable graph or verified facilities | Compatible 3D Tiles renderer; direct Google API needs key, API enablement and billing | Required attribution; restricted caching/extraction; unsuitable as an offline dataset; local coverage unverified | High uncertainty: 5–10 days after coverage, licensing and access are resolved; exclude from December critical path |
| **Improved Three.js (implemented)** | Real elevation mesh, draped existing roads and route, georeferenced OSM footprints; manual projection, draping and scene management | Existing MIT vendor files; standard-library preparation tool; two free public DEM tiles and one bounded OSM extract; no runtime external services | Small licensed local extracts work offline; retain OSM/terrain attribution; new data regions require source checks | Low–medium: 2–4 days for this POC-level scope; 3–5 more for data review, target-laptop QA and presentation |
| **MapLibre GL JS terrain** | Geospatial camera, raster DEM terrain, hillshade, terrain-draped lines and fill extrusions; good map dashboard | BSD-3-Clause client, CSS/worker assets; own DEM + GeoJSON require no key; styles/glyphs/basemaps have separate licenses | Offline feasible with local DEM tiles, styles and footprints; public demo servers are not production/offline entitlements | Medium: 4–7 days to replace renderer and verify interactions/offline packaging |

Cesium's official [terrain description](https://cesium.com/platform/cesium-ion/content/cesium-world-terrain)
describes global quantized-mesh terrain and regional source resolutions, not a
Ginatilan accuracy guarantee. Its [OSM Buildings page](https://cesium.com/platform/cesium-ion/content/cesium-osm-buildings/)
describes global OSM-derived tiles, not complete local mapping. The
[ion pricing page](https://cesium.com/platform/cesium-ion/pricing/) currently lists
Community as free for personal/non-commercial evaluation, individual-only, with
10 GB storage and 15 GB/month streaming. Academic team access and any later
operational LGU use must fit the applicable account/content terms; do not assume
the client license grants unrestricted hosted content. No ion account was opened.

[Google's API guide](https://developers.google.com/maps/documentation/tile/3d-tiles)
requires billing setup and a key for direct tile access. Its
[coverage table](https://developers.google.com/maps/coverage) provides country-level
availability, which cannot confirm a detailed photogrammetric mesh at
123.35° E, 9.58° N. Satellite imagery, terrain, Street View, Cebu City imagery and
a country-level availability flag are insufficient evidence for Ginatilan.
The [tile policies](https://developers.google.com/maps/documentation/tile/policies)
restrict storage, extraction and derived content and require visible attribution.
Coverage and permission for this use are therefore **not verified**. If reconsidered
later, use an already authorized account to inspect the exact municipal bounds,
record dated native-renderer views at close range, distinguish textured mesh from
flat imagery, and review applicable terms with the school before any commitment.

MapLibre's [official terrain example](https://maplibre.org/maplibre-gl-js/docs/examples/3d-terrain/)
and [source specification](https://maplibre.org/maplibre-style-spec/sources/)
support raster DEM terrain. This is a renderer capability, not a free production
basemap entitlement. Local Terrarium tiles plus GeoJSON would avoid external
style dependencies. Standard [OSM raster tile policy](https://operations.osmfoundation.org/policies/tiles/)
does not permit offline prefetching from `tile.openstreetmap.org`; this POC never
uses that service. Vector data extraction is separate from raster tile access.

## Implemented data and scene

`tools/prepare_gis.py` is a bounded one-time acquisition tool. It downloaded
zoom-12 Mapzen Terrarium tiles `3450/1938` and `3451/1938` from the
[AWS public terrain registry](https://registry.opendata.aws/terrain-tiles/),
decoded PNG filters and RGB heights using Python's standard library, then
resampled a 161×161 grid over the boundary plus 0.003° context margin.
All source pixels are retained, with URLs/checksums. The source tiles occupy
58,742 bytes; runtime terrain and building JSON together occupy 243,141 bytes.

The grid spans **123.304510312–123.389273642° E,
9.537777862–9.617333498° N**, with 25,921 samples, range **−2.88–879.31 m**.
Sample spacing is roughly 58×55 m. Source pixels at zoom 12 are about 38 m here;
the resampled grid does not improve source detail. Terrain is rendered at
**1× vertical scale**, without imagery, land classification or a water surface.
The extended rectangular patch includes offshore area; green tint does not mean
land or vegetation. Vertical datum, error and acquisition epoch are unverified.
It is suitable for regional terrain context, not flood depth or slope safety analysis.

The bounded [Overpass](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html)
query returned **286 closed OSM building ways**, preserved with original IDs,
tags and geometry. Database timestamp: **2026-11-25T10:52:25Z**. Relations and
building parts are omitted. Coverage completeness is unknown. There are no
height tags; three storey counts use assumed 3 m/storey, and 283 other footprints
use assumed 6 m. All currently use the tan assumed-height material. Buildings
have flat roofs and a mean-corner-elevation base, which can intersect slopes.
This establishes footprint availability, not complete or accurate 3D buildings.

See [attribution and source terms](../assets/gis/ATTRIBUTION.md) and preserved
source assets. OSM raw/derived database extracts retain ODbL obligations;
USGS/NOAA terrain terms and credits are separate from software licenses.
Original road/boundary provenance remains as documented; the exact geoBoundaries
release/license needs confirmation before public redistribution.

Road surfaces, closures and routes are subdivided at at most 25 m for display
and sampled against the rendered terrain triangles. Graph IDs never subdivide.
Facility markers use terrain elevation plus symbolic offsets. Road widths and
markers remain deliberately exaggerated; buildings do not represent official
warehouses or receiving centers. The browser keeps the original Python route
distance, fixed assumed speeds and DES results; terrain does not add slope costs.

Road meshes are batched by seven classes, buildings by height provenance, and
pixel ratio capped at 1.5. Rendering happens on camera/scene/resize changes with
damping; no permanent idle animation loop. The default flat view stays available.
Missing terrain assets produce a logged flat fallback. Missing building assets
also fall back to the flat view for this minimal all-or-nothing POC.

## Visual and technical comparison

Browser evidence was captured with installed headless Chrome 158, 1600×1200,
device pixel ratio 1. Screenshots are observations of this implementation;
Cesium, Google and MapLibre were researched, not benchmarked or visually tested.
The flat comparator is the retained flat mode on this branch, with the same new
on-demand renderer and road subdivision, rather than an unmodified baseline
performance measurement.

| Same connected demo | Flat mode | Terrain POC |
| --- | --- | --- |
| View | Planar boundary and roads on a grid | Shaded relief and roads following height; building cluster visible on zoom |
| Graph selections | Warehouse 3215; receiving 2924 | Identical |
| Route | 14.28 km, 780 vertices | Identical |
| DES | 500 packs / 6 trips; 300 unmet; final delivery 99 min | Identical |
| Render calls after demo | 16 | 15 |
| Rendered triangles | 16,631 | 71,324 |
| Geometries | 16 | 15 |
| Frames over 0.5 s idle check | 0 | 0 |
| External runtime requests | 0 | 0 |

![Retained flat view](evidence/flat.png)

![Terrain POC, same camera framing and graph selections](evidence/terrain.png)

![OSM building cluster, assumed heights](evidence/buildings.png)

[Machine-readable browser evidence](evidence/browser-review.json) records the
browser, scene metrics, JS heap snapshots, selected edge and outputs. JS heap
snapshots are garbage-collection dependent and exclude GPU/total browser memory;
they are not a RAM benchmark or proof of a 16 GB laptop's frame rate. The bounded
geometry and idle rendering support a low resource expectation, but a sustained
target-device test is still required. Keep the dataset bounded and avoid
simultaneous globe viewers or high-resolution textures on the target laptop.

## Verification and reproduction

All **17 pre-existing Python tests** pass; **21 Python tests** pass after adding
PNG decoding, source checksum and footprint preservation checks. All **3 existing
JS tests** pass; **6 JS tests** pass with terrain triangle interpolation, complete
road-vertex coverage, and height-assumption checks. `git diff --check` and Node
syntax checks pass. Existing engine and original GIS integrity tests remain intact.

The browser harness verifies both views loading, native mouse road picking,
closure/reopen, camera controls, Python route and DES output, missing-terrain
fallback, no runtime JS
exceptions, zero external resource requests, and idle rendering. HTTPS resources
are blocked and browser cache disabled during initial loading; the views use local
assets. A final network-offline camera check passes; Python API use still requires
the local loopback server, even while the laptop has no internet connection.

On this PC, `python` is a Microsoft Store alias. The installed QGIS CPython
3.12.15 works; no packages were installed. Use:

```powershell
& 'C:/Program Files/QGIS 3.44.15/apps/Python312/python.exe' server.py
# Or any working standard CPython 3.11+: python server.py
# run.ps1 now also detects this installed QGIS Python as a fallback.
```

Open `http://127.0.0.1:8000/?view=terrain`, load the connected demo, inspect the
building cluster, switch camera views, toggle closures and run Python simulation.
The original flat view is `http://127.0.0.1:8000/`.

```powershell
& 'C:/Program Files/QGIS 3.44.15/apps/Python312/python.exe' -m unittest discover -v
node --test test_geo.mjs test_terrain.mjs
# Optional browser evidence refresh; server must already be running:
node tools/browser_review.mjs
# Optional source regeneration; cached original downloads are reused:
& 'C:/Program Files/QGIS 3.44.15/apps/Python312/python.exe' tools/prepare_gis.py
```

Node is only needed for development checks. The browser harness uses installed
Chrome and Node's built-in DevTools WebSocket support, not Playwright/npm. It
creates an isolated temporary Chrome profile, writes local screenshots/JSON and
terminates its Chrome process. A future online data refresh must deliberately
replace the cached originals, update acquisition dates/checksums and review counts;
tests intentionally pin this snapshot. Public Overpass can fail or rate-limit;
the initial POST returned 502, while the GET query succeeded. No runtime request
depends on Overpass availability. Do not schedule repeated bulk refreshes.

## December plan and academic claims

Because the exact December due date is unspecified, target a reviewable freeze
by **4 December**, leaving any later December time as buffer. Suggested sequence:

1. **26–27 November, 1–2 days:** review this branch; validate terrain/coastal
   alignment at 5–10 known locations using independent trusted elevation or LGU
   control points; record horizontal and vertical error and datum. Confirm
   boundary release/license. If that evidence cannot be obtained, retain the
   unvalidated secondary-data label and avoid quantitative terrain conclusions.
2. **28–30 November, 2–3 days:** confirm actual facilities and road restrictions
   with sources; inspect graph component gaps, bridges, near-miss intersections
   and one-way rules. Keep original IDs until an explicitly versioned migration.
   Preserve the engine in this branch; propose model corrections separately.
3. **1–2 December, 1–2 days:** for defensible closure experiments, address the
   existing engine's selection of synthetic destinations after closures in a
   separate reviewed change. Freeze demand/site IDs before scenarios and report
   unreachable demand. Until then, do not claim causal strategy superiority from
   closure comparisons. Add model-focused tests with expected outcomes.
4. **3–4 December, 1–2 days:** run a 10-minute orbit/pan/zoom/closure session on
   the actual 16 GB laptop; record CPU/GPU model, viewport, JS/total process RAM,
   interaction frame times and context loss. Proposed acceptance: no context
   loss, >=30 FPS during typical interaction, <1 GB browser working set and no
   unexpected external requests. These are targets, not measured achievements.
   Test unplugged internet with the local server and submit screenshots, exact
   dataset hashes, assumptions, limitations and test logs with the paper.

No new renderer migration is needed to complete this bounded GIS POC. For a
later Cesium spike, allow 1–2 days to test actual Ginatilan terrain and local OSM
coverage with an eligible free account, then decide whether 5–8 integration days
are justified. Limit pixel ratio, enable request-render mode, tune screen-space
error and cap tile caches using the official
[scene](https://cesium.com/learn/cesiumjs/ref-doc/Scene.html) and
[tileset](https://cesium.com/learn/cesiumjs/ref-doc/Cesium3DTileset.html) controls.

Academically supportable claim now: **a deterministic relief logistics model
visualized against supplied georeferenced road data, public resampled elevation
and incomplete OSM footprints with explicit height assumptions**. This is not
validated disaster prediction, inundation modeling, physically safe routing,
field-confirmed building geometry, or an operational emergency response system.
The unchanged engine also retains simultaneous loading, fixed speeds, undirected
roads, synthetic demand, truncated event history and no vehicle playback. These
limits matter more to model validity than photorealistic rendering.
