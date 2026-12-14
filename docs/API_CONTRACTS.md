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

The HTTP 200 response contains `route`, `source` and `notice`. A reachable route includes `distance_m`, `nodes`, `travel_min`, `average_speed_kph` and full-load one-way `fuel_l`. Distance is rounded to two decimal places; the node sequence includes both endpoints. The route minimizes modeled travel time for the default truck using terrain grade and road class; `distance_m` is the length of that route. A same-node route has zero distance and one node. Disconnected or closure-isolated endpoints return HTTP 200 with `route: null`. An invalid ID returns HTTP 400 with `{"error": "…"}`.

Use edge IDs for closures and node IDs for endpoints. The browser toggles an edge locally, sends the full set on each route and simulation request, and reopens an edge by omitting it. Duplicates are deduplicated, and a blocked edge is excluded in both directions. Closures apply for the whole request. No time, hazard severity, direction or partial capacity is encoded. The route response does not yet list traversed edge IDs. Render the ordered node sequence, and avoid inferring which exact parallel edge was chosen if the graph changes later.

## Vehicles and simulation input

`POST /api/simulate` uses the same `start` and `blocked` definitions. In example mode, `end` is optional and may be null. A supplied `end` distinct from the warehouse is kept first, and the engine fills the list with other synthetic nodes selected on the open network. Demand is allocated before closures are applied. A closure changes reachability or distance without replacing a site or reallocating demand. An unreachable requested `end` is still included. If no example sites can be selected, the server returns HTTP 400.

| Field | Client type | Default and behavior |
| --- | --- | --- |
| `vehicle` | `"truck"`, `"elf_van"`, `"l300"`, `"elf_dropside"`, `"six_wheeler"`, `"hilux"`, `"innova"`, `"vios"`, `"car"`, or `"motorcycle"` | `"truck"`. Each type has an illustrative capacity, flat-ground speed and fuel rate; legacy `"car"` and `"motorcycle"` remain accepted. One type is used for the entire fleet. |
| `fleet` | Integer `1..10` | `2`. All vehicles begin ready at simulated minute 0. |
| `stock` | Integer `0..100000` packs | `500` |
| `demand` | Integer `0..100000` packs | Example mode defaults to `800`, distributed among up to four synthetic sites using normalized weights from `[2,5,3,4]`. The final site gets the integer remainder. Fixed mode derives the total from the supplied destinations. |
| `terrain_model` | Boolean | `true`. Routing, travel time and fuel account for grade and road class (see [Terrain speed and fuel](#terrain-speed-and-fuel)). `false` uses distance-shortest routes and restores the original constant-speed arithmetic. If the terrain grid cannot be loaded, routing and travel fall back to flat-ground values; the reason is reported in `terrain_model.reason`. |
| `strategy` | `"nearest"` or `"priority"` | `"nearest"` selects the reachable destination with the least modeled outbound travel time. `"priority"` selects the largest remaining demand. Ties use destination list order. |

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
| `trips`, `makespan_min`, `delivery_completed_min` | Count of dispatches, legacy time of final arrival, and time of final unloading completion, respectively. Both times are in simulated minutes and are zero when there are no deliveries. The replay duration includes returns. |
| `destinations` | Array of `{id, name, node, demand, delivered, unmet, reachable, distance_m, travel_min, average_speed_kph, fuel_l}`. Route metrics are one way and null when no route exists; `fuel_l` assumes a full vehicle load. |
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

With `terrain_model: false` travel time is `distance_m / 1000 / speed_kmh × 60` in each direction; with the default `true` see [Terrain speed and fuel](#terrain-speed-and-fuel). The browser uses the two Python movement intervals and interpolates by projected horizontal path length along each supplied sequence. It samples terrain for display elevation at the interpolated position. Coincident vehicles may share a position and have separate color-coded badges. Playback speed and pause controls apply only to the browser clock. Top-level `unmet` and per-site `unmet` are final outcomes. During playback, remaining demand falls only on `DELIVER`, and warehouse supply plus loading, onboard, and delivered packs equals initial stock. The dashboard uses `delivery_completed_min` when comparing variants.

## Terrain speed and fuel

With the default terrain model, Dijkstra minimizes estimated travel time using vehicle speed, road class and edge grade. The dispatch strategy `"nearest"` ranks reachable receivers by their modeled outbound travel time. With `terrain_model: false`, routing minimizes distance and uses the legacy constant-speed travel arithmetic. The listed vehicle speeds are flat-ground cruising assumptions; grade and road class adjust segment speed and fuel.

**Grade.** Elevation comes from `assets/gis/terrain.json`, sampled with the same triangles as `web/terrain.mjs`. Grade is measured over a 300 m window centred on each link rather than per link, because the grid is about 55 m per cell and single 10–20 m links give noisy grades (median 10%, some over 50%). Grade is clamped to ±20%. The return trip retraces the route, so every grade flips sign: a climb outbound is a descent on the way back, which is why outbound and return times differ.

**Speed factor** (illustrative, piecewise linear, see `terrain.py`): flat 1.00. Mild downhill (4%) is up to 1.05. Steep downhill (20%) is 0.55 to 0.60 because drivers brake. Uphill at 8% is 0.55 for a truck, 0.72 for a car and 0.80 for a motorcycle. Uphill at 20% is 0.25, 0.40 and 0.50.

**Fuel** (illustrative): flat-ground litres per 100 km when fully loaded are 28 for the legacy truck, 15 for the Elf van, 10.5 for the L300, 16 for the Elf dropside, 23 for the six-wheeler, 9.5 for the Hilux, 8.5 for the Innova, 7.5 for the Vios, 9 for the legacy car and 3 for the motorcycle. Empty running uses 70% of the heavy-vehicle rate or 90% of the light-vehicle rate, scaled linearly with load. Uphill adds 7× (heavy), 5× (light) or 4× (motorcycle) the grade as a fraction (a 10% climb is +70% for a heavy vehicle). Road class also modifies fuel use. Downhill saves 2.5× the grade, never more than 45%. Each round trip is loaded outbound and empty on return. Idling during loading and unloading is not counted.

| Result field | Meaning |
| --- | --- |
| `fuel_used_l`, `fuel_consumed_l`, `fuel_by_vehicle_l`, `fuel_l_per_pack_delivered` | Total round-trip litres (`fuel_consumed_l` is a compatibility alias), litres per vehicle (index 0 is vehicle 1), and litres per delivered pack (`null` with no deliveries). Always present, also when `terrain_model` is false (then grade and road class are ignored). |
| `vehicle_label`, `vehicle_profile` | Display label and illustrative capacity, flat-ground speed and fuel rate for the selected vehicle. |
| `terrain_model` | `{enabled, grade_window_m, terrain_sha256, source, note}`, or `{enabled: false, reason}`. The hash fingerprints the terrain grid used. |
| `route_profiles` | Keyed by reachable destination ID: `out_min`, `return_min`, `avg_out_kph`, `avg_return_kph`, `ascent_m`, `descent_m` (from smoothed grade) and `max_grade_pct`. The corresponding destination also exposes one-way `travel_min`, `average_speed_kph` and full-load `fuel_l`. |
| `playback.events[].fuel_l` | On each `RETURN_ARRIVE` event only: litres for that completed trip. Legacy summary events do not change. |
| `playback.routes[id].outbound_cumulative_min`, `return_cumulative_min` | Present only with the terrain model. Elapsed minutes at every node of `nodes` and `return_nodes` (same length, starting at 0). The browser uses them to slow the vehicle on climbs. Without them it spreads travel evenly over path length. |

The LGU reference endpoint `POST /api/lgu` accepts the same optional `terrain_model` boolean, using the scenario's `vehicle_speed_kph` as the flat-ground speed.
