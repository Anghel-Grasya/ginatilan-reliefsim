# Payload-aware vehicle speed and fuel model

Each dispatch is recalculated from the selected vehicle, the number of relief
packs loaded, the configured weight per pack, its road route, road classes, and
terrain elevation. The default pack weight is 10 kg and can be changed in
Simulation Setup (0.1–100 kg).

## Vehicle payload and speed

- Each vehicle profile has its own base speed, rated pack capacity, fuel rate,
  terrain sensitivity, and loaded-speed response.
- Cargo mass is `packs loaded × configured kg per pack`; rated cargo mass is
  `vehicle pack capacity × configured kg per pack`.
- The fraction of rated cargo mass controls the vehicle-specific outbound speed
  penalty. Dispatch quantities are capped at rated pack capacity, so actual
  cargo cannot exceed the configured vehicle capacity.
- The return trip uses zero cargo mass and the empty-vehicle speed profile.

## Route, terrain, and fuel

- Route grades are calculated from the bundled elevation grid. Grade response
  distinguishes uphill, downhill, and steep links; each vehicle has its own
  terrain sensitivity.
- OSM road class adjusts segment speed and fuel. Terrain, payload, and road
  class are combined for each route segment.
- Segment fuel estimates use the vehicle's base L/100 km rate, loaded/empty
  fuel profile, grade and road-class factors, and a speed-related adjustment.
- Outbound and return fuel are computed separately. Total fuel is their sum.
- Trip-level speed, travel-time, cargo-mass, and fuel metrics are included in
  the Python response and reused by playback and Results.

## Assumptions and limitations

The 10 kg default, vehicle capacities, base speeds, fuel rates, and response
coefficients are illustrative simulation assumptions, not measured
manufacturer specifications or verified local fleet data. Pack mass is
configurable to reflect a scenario's assumptions. The route preview estimates
travel at rated capacity; dispatch and Live 3D use the actual load for each
trip. A mapped road link does not establish current road safety or passability.
