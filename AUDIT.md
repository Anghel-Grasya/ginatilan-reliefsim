# Milestone 1 — implementation audit

Audit date: 25 November 2026. Scope: every supplied source, both GeoJSON files,
the embedded `data.js` datasets, both readmes, and all five existing tests.

## Existing architecture and working behavior

- `simulation.py`: standard-library Python `RoadGraph`, local geographic distance
  calculation, Dijkstra routing, and deterministic fleet discrete-event simulation.
  Supplies, capacities and outstanding demand limit dispatch; vehicles become
  available after loading, outbound travel, unloading and return travel.
  `nearest` and `priority` use distinct dispatch rules.
- `server.py`: `ThreadingHTTPServer`, static files and `POST /api/simulate`.
- `app.js`: a 2D canvas, a second JavaScript graph/Dijkstra implementation,
  road selection/closures, and a fixed five-second decorative dispatch animation.
- `python-ui.js`: sends map node/edge IDs and scenario inputs to Python and displays
  engine totals and event logs. The animation does not consume those events.
- `index.html` / `style.css`: existing dashboard controls and results.
- `data.js`: embedded copies of the two GeoJSON files; parsed content matches both
  original files exactly. The supplied readmes describe different development stages.
- `test_simulation.py`: five tests of GIS loading, zero-distance routing, resource
  conservation, demand limits and vehicle rejection. Baseline: all five pass with
  installed CPython 3.14. The MSYS Python install is incomplete; `python`/`py` are
  absent from this execution environment's PATH.

## Dataset findings

Roads: **161 features**, 159 LineStrings and two MultiLineStrings.
Longitude **123.30810599216629–123.38459815794012**; latitude
**9.545929509540505–9.614311876183185**. Coordinates are plausible for Ginatilan,
Cebu. Neither supplied FeatureCollection has an explicit CRS member. Interpret
the longitude/latitude pairs under the GeoJSON WGS84 convention; independent
survey accuracy and clipping provenance are not established by this inspection.

| Road attribute | Feature count |
| --- | ---: |
| trunk | 3 |
| secondary | 9 |
| tertiary | 49 |
| residential | 41 |
| service | 17 |
| unclassified | 24 |
| track | 18 |

The boundary has one ADM3 feature named Ginatilan, country group PHL. Project
documentation attributes roads to OpenStreetMap and the boundary to geoBoundaries;
these are public secondary sources, not LGU-confirmed records. All road vertices
have two coordinates: **no elevation dataset is supplied**.

The Python-compatible graph has **5,602 nodes**, **5,636 links**, and **six
components**, containing 5,379, 138, 35, 30, 11 and nine nodes. Intersections connect
only where rounded coordinates coincide. Crossing lines and near-misses are not
automatically repaired. Distance uses a local equirectangular Earth approximation,
not an ellipsoidal survey calculation. Routing is undirected and ignores oneway,
surface, width, weight and motor-vehicle restrictions.

Original SHA-256 checksums (must remain unchanged):

```
ginatilan_roads_clipped.geojson
ae71f5748117259b82831e4b79474d4f2fb61ce25682623da0b870653df51ac8
ginatilan_boundary.geojson
b300b2888cccb66b0b922afcf28366cc91b316390172f6cc96375fd517dd2908
```

## Bugs and limitations

1. Importing roads into the browser changes its graph but not Python's graph;
   sending those IDs can silently refer to the wrong roads. Replace this split
   authority with Python-supplied graph IDs for the 3D scene. Keep original files.
2. Browser resource figures are arithmetic previews, not simulation results, and
   can look like completed deliveries before any run. Relabel them explicitly.
3. Loading is simultaneous for all available vehicles; no warehouse loading bay
   resource is modeled. Delivery is recorded on arrival, before unloading ends.
   Return travel consumes time but no RETURN event is emitted. Makespan means
   final delivery, not final return; `latest` is calculated but unused.
4. Demand is reserved using `delivered` at dispatch. The final totals conserve
   stock, but this field cannot represent in-progress delivered quantities.
5. Synthetic destinations are chosen *after* applying closures. Closing a road
   may change the demand sites or omit an unreachable selected destination. This
   is unsuitable for fixed-destination closure comparisons until milestone 5.
6. Events are truncated at 500, insufficient for reliable full-run playback.
   No route/leg data, explicit load completion, return, request or closure events.
7. API validation accepts some coercible/non-integer inputs. Invalid origin IDs
   should be rejected before synthetic-site generation; use API-layer validation.
8. Fleet is homogeneous. Speeds, capacities, services, supplies, sites and demand
   shares are illustrative. No LGU confirmation, terrain, CSV exports, utilization,
   destination waiting metrics, mixed fleet, calibration or ML model exists.

## Incremental scope and verification

Milestone 2 adds a modular Three.js scene, metric geographic conversion, class
legend, orbit/pan/zoom, top-down/isometric views and illustrative facility markers.
Python remains the authority for IDs, routing and simulation. No engine rewrite,
terrain invention, GIS edits, or completion claim for milestones 3–7 is intended.

Baseline verification: run `python -m unittest -v` with a working CPython 3.11+.
For local UI verification after milestone 2, follow `README_START_HERE.txt`.
