# Python and Three.js API contracts

This describes the same-origin JSON API used by the dashboard and by fixed-scenario experiments. Python is authoritative for graph identity, route selection, and simulation values.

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

`POST /api/simulate` uses the same `start` and `blocked` definitions. In example mode, `end` is optional and may be null. A supplied `end` distinct from the warehouse is kept first, and the engine fills the list with other synthetic nodes selected on the open network. Demand is allocated before closures are applied. A closure changes reachability or distance without replacing a site or reallocating demand. An unreachable requested `end` is still included. If no example sites can be selected, the server returns HTTP 400.

| Field | Client type | Default and behavior |
| --- | --- | --- |
| `vehicle` | `"truck"`, `"car"`, or `"motorcycle"` | `"truck"`. Truck 25 km/h and 100 packs, car 35 km/h and 30 packs, motorcycle 30 km/h and 10 packs. One type for the entire fleet. |
| `fleet` | Integer `1..10` | `2`. All vehicles begin ready at simulated minute 0. |
| `stock` | Integer `0..100000` packs | `500` |
| `demand` | Integer `0..100000` packs | Example mode defaults to `800`, distributed among up to four synthetic sites using normalized weights from `[2,5,3,4]`. The final site gets the integer remainder. Fixed mode derives the total from the supplied destinations. |
| `strategy` | `"nearest"` or `"priority"` | `"nearest"` uses minimum route distance. `"priority"` uses largest remaining demand. Ties use destination list order. |

Selection IDs must be JSON integers. Example mode preserves the legacy `int()` coercion for `stock`, `demand`, and `fleet`. Fixed mode requires JSON integers for all counts and the seed. The server returns HTTP 400 with `{"error":"…"}` for invalid inputs, including empty or oversized bodies. Request bodies must have a positive length under 100,000 bytes. Runs exceeding 2,000 trips are rejected. Unknown POST routes get HTTP 404. Successful cases return JSON with HTTP 200, including scenarios where every receiver is unreachable.

```json
{"start":3215,"end":2924,"blocked":[],"vehicle":"truck","fleet":2,"stock":500,"demand":800,"strategy":"nearest"}
```

## Fixed scenarios

Include `scenario_id` or `destinations` to select fixed mode. Supply both fields in valid requests. Use the same `POST /api/simulate` endpoint or call `simulate(graph, request)` from Python.

```json
{
  "scenario_id": "isolation-demo-v1",
  "seed": 42,
  "facility_source": "synthetic",
  "graph_sha256": "ae71f5748117259b82831e4b79474d4f2fb61ce25682623da0b870653df51ac8",
  "start": 3215,
  "destinations": [
    {"id": "synthetic-receiver-2924", "node": 2924, "demand": 114},
    {"id": "synthetic-receiver-199", "node": 199, "demand": 285}
  ],
  "stock": 399,
  "fleet": 2,
  "vehicle": "truck",
  "strategy": "nearest",
  "blocked": [2907, 2908]
}
```

| Field | Fixed-mode contract |
| --- | --- |
| `scenario_id` | Required string identifying the shared scenario. Use 1–100 characters without surrounding whitespace. The server echoes it. The caller keeps the persisted scenario and its variants. |
| `seed` | Integer `0..4294967295`, default `0`, echoed as experiment metadata. Dispatch and site inputs are deterministic and use no random draws. A seed alone cannot reconstruct generated input data. |
| `destinations` | Required nonempty ordered array. Each object supplies `node` (valid graph index) and integer `demand` (packs `0..100000`). `id` defaults to `synthetic-node-<node>` and must be unique within the scenario. An optional `name` is a display label. Both strings use the same length and whitespace rules as `scenario_id`. Order breaks dispatch ties. |
| `end`, `demand` | Omit `end` or send null. If supplied, top-level `demand` must equal the sum of site demands. The sum must be `0..100000`. |
| `facility_source` | Optional, defaults to `synthetic`, the only supported value for these bundled scenarios. A per-site `facility_source`, if supplied, must also be `synthetic`. Any future LGU-verified facilities need a separately sourced and validated dataset. |
| `graph_sha256` | Optional check against the SHA-256 of the loaded road GeoJSON bytes. Copy the value from `/api/world` for the bundled graph. A mismatch returns HTTP 400. Store it with each experiment to bind node and edge IDs to this snapshot. |

Keep the ordered receiver list, warehouse, stock, fleet, vehicle and seed constant in paired runs. Change `strategy` for a strategy comparison or `blocked` for a closure comparison. A receiver with no route has `reachable: false`, `distance_m: null`, `delivered: 0` and `unmet` equal to its demand. The example above delivers 285 packs, reports 114 unmet from isolation, and leaves 114 in stock. [Reproduction and interpretation](../experiments/README.md)

## Simulation results and events

| Result field | Meaning |
| --- | --- |
| `scenario_mode`, `facility_source`, `graph_sha256`, `start`, `blocked` | `fixed` or `example`, synthetic facility provenance, loaded road snapshot hash, warehouse node ID, and sorted unique blocked edge IDs. Fixed runs additionally echo `scenario_id` and `seed`. |
| `road_features`, `graph_vertices`, `graph_links`, `blocked_links` | Graph counts and count of distinct blocked edges. |
| `strategy`, `vehicle`, `fleet`, `stock`, `demand` | Effective policy and input snapshot. |
| `delivered`, `unmet`, `unreachable_demand`, `unused_stock` | Final pack counts. `delivered + unmet = demand` and `delivered + unused_stock = stock`. `unreachable_demand` is the part of `unmet` assigned to receivers without a route. |
| `trips`, `makespan_min` | Count of dispatches and time of final delivery in simulated minutes, zero when there are no deliveries. Warehouse return time is outside this metric. |
| `destinations` | Array of `{id, name, node, demand, delivered, unmet, reachable, distance_m}`. `node` is a Python graph node ID. Distance is one way under the scenario closures, or null when no route exists. |
| `events`, `event_count` | At most the first 500 events sorted by full simulation time, vehicle number, then emission order for exact ties. Displayed minutes are rounded to two decimal places. `event_count` gives the full count. |
| `assumptions` | Text disclosing that the sites and logistics inputs are illustrative. |

An event is `{minute, vehicle, type, destination, destination_id, quantity}`. `vehicle` is a one-based fleet number, independent of graph IDs. `destination` is a display name, `destination_id` joins to the receiver's stable `id`, and `quantity` is integer packs. `LOAD` marks the start of a four-minute loading delay. `DEPART` follows loading. `ARRIVE_AND_DELIVER` marks arrival and records delivery. A three-minute unloading delay and return travel precede reuse. Travel time in either direction is `distance_m / 1000 / speed_kmh × 60`. Aggregates use the complete run. The UI previews route ETA and input arithmetic separately from actual DES output and shows the last 12 events in the returned event slice.

The current dashboard can keep sending its existing example-mode payload and reading the same result fields. A future fixed-scenario UI must send `scenario_id` and `destinations`, omit `end`, handle null distances, and join events and receivers by ID. Existing `/api/world`, `/api/route`, node IDs and edge IDs continue to work as documented above.

## Proposed additions for later review

These proposals are outside the implemented API. Review fixture examples together before adding fields. Keep current request/response behavior for existing callers and include a graph fingerprint in persisted experiment data.

| Need | Minimal proposed interface | Acceptance behavior |
| --- | --- | --- |
| Accurate playback, if time permits | Agreed additive or versioned payload with stable per-run `trip_id`, outbound and return route node sequences or matching edge sequences, and explicit unload-completion and return phases. | Frontend consumes Python timings in order, including simultaneous events and returns. Replay or a clearly labeled summary handles a truncated event stream. |
| Terrain swap | GIS artifact boundary described in the team plan. Browser reads a validated height grid, documented metadata, WGS84 lon/lat order, finite heights and units. | Existing graph hash/IDs and route output match flat mode. Outside-area or invalid samples follow the documented display fallback. |
