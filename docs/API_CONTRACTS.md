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

IDs are scoped to the original graph snapshot and ordering. Per-user state stores `start`, `end`, `blocks`, and a local `revision` in the browser. The server holds a shared read-only graph and never persists closures or user selections. The browser reads display elevation from `assets/gis/` and retains a flat fallback. The world `metadata.elevation` describes this display capability. Graph nodes still contain just longitude and latitude in the original order.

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
| `terrain_model` | Boolean | `false` uses the original constant-speed model. `true` estimates direction-specific driving times and fuel on the same routes. |

Selection IDs must be JSON integers. Example mode preserves the legacy `int()` coercion for `stock`, `demand`, and `fleet`. Fixed mode requires JSON integers for all counts and the seed. The server returns HTTP 400 with `{"error":"…"}` for invalid inputs, including empty or oversized bodies. Request bodies must have a positive length under 100,000 bytes. Runs exceeding 2,000 trips are rejected. Unknown POST routes get HTTP 404. Successful cases return JSON with HTTP 200, including scenarios where every receiver is unreachable.

```json
{"start":3215,"end":2924,"blocked":[],"vehicle":"truck","fleet":2,"stock":500,"demand":800,"strategy":"nearest"}
```

## Terrain-aware response

When requested, `travel.model` is `terrain-v1` and `travel.terrain_sha256` identifies the elevation file. `travel` reports `distance_km`, total vehicle `driving_min`, `average_speed_kph` (null when no vehicles drove), and `outbound_fuel_l`, `return_fuel_l` and `fuel_l` in litres. Unreachable sites generate no trips, so they contribute zero to these totals. Each reachable destination adds `outbound_travel_min` and `return_travel_min` for its route, even without a dispatch.

When playback is included, each reachable route additionally contains `outbound_cumulative_min` and `return_cumulative_min`, aligned one-for-one with `nodes` and `return_nodes`. Both sequences begin at zero and represent minutes since departure for that leg. The event schema and timeline version are the same in both modes. The model coefficients and limits are documented in [Terrain-aware speed and fuel](TERRAIN_SPEED_FUEL.md).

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
| `trips`, `makespan_min`, `delivery_completed_min` | Count of dispatches, legacy time of final arrival, and time of final unloading completion, respectively. Both times are in simulated minutes and are zero when there are no deliveries. The replay duration includes returns. |
| `destinations` | Array of `{id, name, node, demand, delivered, unmet, reachable, distance_m}`. `node` is a Python graph node ID. Distance is one way under the scenario closures, or null when no route exists. |
| `events`, `event_count` | At most the first 500 events sorted by full simulation time, vehicle number, then emission order for exact ties. Displayed minutes are rounded to two decimal places. `event_count` gives the full count. |
| `assumptions` | Text disclosing that the sites and logistics inputs are illustrative. |

The top-level summary event is `{minute, vehicle, type, destination, destination_id, quantity}`. For compatibility its phases are `LOAD`, `DEPART`, and `ARRIVE_AND_DELIVER`. The last name is the arrival alias used by older clients and matches the legacy arrival-based `makespan_min`. For playback, consume `DELIVER` in the versioned timeline. Its timestamp is after unloading. Aggregates use the complete run.

The dashboard submits a fixed scenario with one explicit synthetic receiving point. API callers can provide several receivers or use the existing example-mode contract. Existing `/api/world`, `/api/route`, node IDs and edge IDs continue to work as documented above.

## Vehicle playback timeline

Set `include_playback: true` on the same `POST /api/simulate` request, in either mode. The field is boolean and defaults to `false`. Python runs and returns the simulation once. The optional `playback` object contains the following fields.

| Field | Meaning |
| --- | --- |
| `version` | `1` |
| `duration_min` | Full-precision last event time through return and availability. Zero if no trips dispatch. |
| `vehicles` | `[{id, type, start_node}]`. IDs are one-based per run. Every vehicle is available at its Python warehouse node at time zero. |
| `routes` | Object keyed by reachable destination ID. Each value contains `nodes`, `return_nodes`, and `distance_m`. Both sequences use Python graph IDs. Static closures and the current undirected graph allow the return to retrace the outbound route. An unreachable receiver has no route entry. |
| `events` | Full list of `{minute, vehicle, trip_id, type, destination, destination_id, quantity}`. `trip_id` is one-based in dispatch order within the run. Full-precision minutes are sorted by time, vehicle ID and original phase order for exact ties. This list is independent of the 500-event cap on the legacy summary. |

| Phase | Operation |
| --- | --- |
| `LOAD` | Reserve packs at the warehouse and for the receiver. Available stock decreases and the vehicle loads. |
| `LOAD_COMPLETE`, `DEPART` | After four minutes, the reserved packs are on board and the vehicle starts the outbound path. |
| `ARRIVE` | Vehicle reaches the receiver and starts unloading. Delivered packs and remaining demand are unchanged at arrival. |
| `DELIVER`, `RETURN_DEPART` | Three minutes after arrival, unloading completes. Credit delivered packs and free the vehicle cargo. The vehicle immediately starts the return path empty. |
| `RETURN_ARRIVE`, `AVAILABLE` | The vehicle returns to the warehouse and can accept new demand immediately. This closes a returned trip. |

Travel time is `distance_m / 1000 / speed_kmh × 60` in each direction. The browser uses the two Python movement intervals and interpolates by projected horizontal path length along each supplied sequence. It samples terrain for display elevation at the interpolated position. Coincident vehicles may share a position and have separate color-coded badges. Playback speed and pause controls apply only to the browser clock. Top-level `unmet` and per-site `unmet` are final outcomes. During playback, remaining demand falls only on `DELIVER`, and warehouse supply plus loading, onboard, and delivered packs equals initial stock. The dashboard uses `delivery_completed_min` when comparing variants.
