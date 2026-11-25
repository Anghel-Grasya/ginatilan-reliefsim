# Python and Three.js API contracts

This describes the current same-origin JSON API used by the dashboard. The proposals at the end are reserved for later reviewed changes. Python is authoritative for graph identity, route selection, and simulation values.

## World and identity

`GET /api/world` returns HTTP 200 with the following object.

| Key | Shape and meaning |
| --- | --- |
| `nodes` | Array of `[longitude_deg, latitude_deg]` pairs. The zero-based array index is the node ID, currently `0..5601`. |
| `edges` | Array of `[fromNodeId, toNodeId, distance_m, highway]` tuples. The zero-based array index is the undirected edge ID, currently `0..5635`. |
| `boundary` | Original boundary GeoJSON FeatureCollection used as display context. |
| `demo` | `{ "start": 3215, "end": 2924 }` for this snapshot. Both nodes are illustrative sites. |
| `metadata` | Counts `road_features`, `graph_vertices`, `graph_links`, source `road_classes`, `component_sizes`, `bounds` (`west`, `east`, `south`, `north`), `origin` (`[lon,lat]`), `coordinate_interpretation`, `elevation`, `provenance`, and original file `sha256` map. |

IDs are scoped to the original graph snapshot and ordering. Per-user state stores `start`, `end`, `blocks`, and a local `revision` in the browser. The server holds a shared read-only graph and never persists closures or user selections. The terrain POC reads separate display assets from `assets/gis/`. It must preserve the coordinate arrays and their indexes. The current world `metadata.elevation` describes the graph/baseline and still reports flat fallback even when local terrain assets are displayed.

## Routes and closures

Send `POST /api/route` with a JSON object. `start` and `end` are required integer node IDs. `blocked` is an optional array of integer edge IDs and defaults to `[]`.

```json
{"start":3215,"end":2924,"blocked":[4654]}
```

The HTTP 200 response contains `route`, `source` and `notice`. A route has shape `{ "distance_m": number, "nodes": number[] }`. The distance is rounded to two decimal places, and the node sequence includes both endpoints. The request above gets 15,190.72 m and 787 nodes. A same-node route has zero distance and one node. Disconnected or closure-isolated endpoints return HTTP 200 with `route: null`. An invalid ID returns HTTP 400 with `{"error": "…"}`.

Use edge IDs for closures and node IDs for endpoints. The browser toggles an edge locally, sends the full set on each route and simulation request, and reopens an edge by omitting it. Duplicates are deduplicated, and a blocked edge is excluded in both directions. Closures apply for the whole request. No time, hazard severity, direction or partial capacity is encoded. The route response does not yet list traversed edge IDs. Render the ordered node sequence, and avoid inferring which exact parallel edge was chosen if the graph changes later.

## Vehicles and simulation input

`POST /api/simulate` uses the same `start` and `blocked` definitions. `end` is optional and may be null. A reachable distinct `end` is considered first for scenario destinations, and the engine fills the list with other synthetic reachable nodes. A requested `end` that is unreachable can be omitted from the generated sites. If no sites can be selected, the server returns HTTP 400.

| Field | Client type | Default and behavior |
| --- | --- | --- |
| `vehicle` | `"truck"`, `"car"`, or `"motorcycle"` | `"truck"`. Truck 25 km/h and 100 packs, car 35 km/h and 30 packs, motorcycle 30 km/h and 10 packs. One type for the entire fleet. |
| `fleet` | Integer `1..10` | `2`. All vehicles begin ready at simulated minute 0. |
| `stock` | Integer `0..100000` packs | `500` |
| `demand` | Integer `0..100000` packs | `800`, distributed among up to four synthetic sites using normalized weights from `[2,5,3,4]`. The final site gets the integer remainder. |
| `strategy` | `"nearest"` or `"priority"` | `"nearest"` uses minimum route distance. `"priority"` uses largest remaining demand. Ties use destination list order. |

Selection IDs must be JSON integers. They reject strings, booleans, and floats. The current engine coerces `stock`, `demand`, and `fleet` with `int()` before bounds checks. Clients should send finite integers in range and use the documented enum values. The server maps handled malformed requests to HTTP 400 with `{"error":"…"}`. Request bodies must have a positive length under 100,000 bytes. Runs exceeding 2,000 trips are rejected. Unknown POST routes get HTTP 404. Successful cases return JSON with HTTP 200, including scenarios with remaining unmet demand.

```json
{"start":3215,"end":2924,"blocked":[],"vehicle":"truck","fleet":2,"stock":500,"demand":800,"strategy":"nearest"}
```

## Simulation results and events

| Result field | Meaning |
| --- | --- |
| `road_features`, `graph_vertices`, `graph_links`, `blocked_links` | Graph counts and count of distinct blocked edges. |
| `strategy`, `vehicle`, `fleet`, `stock`, `demand` | Effective policy and input snapshot. |
| `delivered`, `unmet`, `unused_stock` | Final pack counts. `delivered + unmet = demand` and `delivered + unused_stock = stock`. |
| `trips`, `makespan_min` | Count of dispatches and time of final delivery in simulated minutes, zero when there are no deliveries. Warehouse return time is outside this metric. |
| `destinations` | Array of `{name, node, demand, delivered, distance_m}`. `node` is a Python graph node ID. Distance is one way from the warehouse under the scenario closures. |
| `events` | At most the first 500 sorted events, ordered by `(minute, vehicle, type)` after rounding minutes to two decimal places. |
| `assumptions` | Text disclosing that the sites and logistics inputs are illustrative. |

An event is `{minute, vehicle, type, destination, quantity}`. `vehicle` is a one-based fleet number, independent of graph IDs. `destination` is a generated display name, and `quantity` is integer packs. `LOAD` marks the start of a four-minute loading delay. `DEPART` follows loading. `ARRIVE_AND_DELIVER` marks arrival and records delivery. A three-minute unloading delay and return travel precede reuse. Travel time in either direction is `distance_m / 1000 / speed_kmh × 60`. The response provides no separate unload-completion or return event, stable trip ID, per-trip route, or event truncation flag. Aggregates use the complete run. The UI previews route ETA and input arithmetic separately from actual DES output and shows the last 12 events in the returned event slice.

## Proposed additions for later review

These proposals are outside the implemented API. Review fixture examples together before adding fields. Keep current request/response behavior for existing callers and include a graph fingerprint in persisted experiment data.

| Need | Minimal proposed interface | Acceptance behavior |
| --- | --- | --- |
| Paired closure and dispatch experiments | Leader-owned explicit-scenario Python entry point for `scenario_id`, warehouse `start`, fixed `destinations: [{node, demand}]`, stock, vehicle, fleet, strategy, and blocked edge IDs. Start as an offline runner over shared engine logic. | Identical demand per destination on both runs. Unreachable sites stay in the state and their undelivered demand remains in `unmet`. Existing `/api/simulate` requests keep synthetic site selection. |
| Accurate playback, if time permits | Agreed additive or versioned payload with stable per-run `trip_id`, `destination_node`, outbound and return route node sequences or matching edge sequences, explicit event phases, an authoritative event sequence index and count/truncation metadata. | Frontend consumes Python timings in order, including simultaneous events and returns. Replay or a clearly labeled summary handles a truncated event stream. |
| Terrain swap | GIS artifact boundary described in the team plan. Browser reads a validated height grid, documented metadata, WGS84 lon/lat order, finite heights and units. | Existing graph hash/IDs and route output match flat mode. Outside-area or invalid samples follow the documented display fallback. |
