# Ginatilan ReliefSim follow-up

## Terrain and road access

Check the bundled public terrain against a documented DEM and local control points. Record resolution, vertical datum, acquisition date and coverage. Verify road intersections, one-way rules, bridge conditions and truck access with MDRRMO and the municipal engineering office before turning those details into route constraints. Keep terrain display and routing elevation effects explicit.

## Actual relief dispatch records

Follow up with MSWDO and MDRRMO on permission and availability for warehouse locations, time-stamped dispatch and receiving logs, fleet capacity, inventory by date, road obstruction and clearance records, and recipient totals at barangay level. Establish a local access and retention agreement. Keep personal-level records out of the simulator and Git. Reconcile the facility name/address mismatches and missing coordinate with the LGU.

## Sensitivity analysis

Use paired runs over plausible stock, fleet, pack ratio, speed, loading and unloading rates, road constraints, and snap tolerances. Record the manifest, seed, graph hash and engine revision. Compare per-barangay service rates, reachability, unmet packs, fleet distance and final delivery time. Report the ranges where policy rankings change. If stochastic hazards are added, share each realization across policies and report uncertainty.

## Machine learning comparison

Establish repeatable nearest-first and highest-unmet-need-first baselines before training a model. Hold out whole scenarios or hazard configurations to measure generalization. Compare delivery, equity, completion time and decision latency on those same cases. An ML model remains future work.
