# Reproducing fixed-scenario comparisons

Save one scenario JSON file with the warehouse graph node, ordered receiver IDs and graph nodes, demand at each receiver, initial stock, fleet count and type, seed, and road-file SHA-256. The included fixture uses the bundled Ginatilan road geometry and synthetic facilities and quantities. Keep the same manifest and engine commit with the results. The seed is recorded for reproducibility of upstream experiment construction. The current dispatch model is deterministic once the manifest is fixed. [Synthetic scenario fixture](scenarios/ginatilan-synthetic-v1.json) · [API contract](../docs/API_CONTRACTS.md#fixed-scenarios)

From the repository root, run the following using the installed Python interpreter. The same JSON can be posted to `/api/simulate` when the local server is running.

```python
import json
from pathlib import Path

from simulation import RoadGraph, simulate

graph = RoadGraph()
scenario = json.loads(Path('experiments/scenarios/ginatilan-synthetic-v1.json').read_text(encoding='utf-8'))
baseline = simulate(graph, scenario)
policy_variant = simulate(graph, {**scenario, 'strategy': 'priority'})
closure_variant = simulate(graph, {**scenario, 'blocked': [4654]})
isolation_variant = simulate(graph, {**scenario, 'blocked': [2907, 2908]})
```

All four runs retain warehouse `3215` and receiving nodes `2924`, `199`, `4033`, and `2015`, with demands of 114, 285, 171 and 230 packs in that order. Initial supply is 500 packs and the fleet has two trucks. Changing dispatch policy alone tests different allocation rules under the same network and demand. Changing a closure alone tests altered distances or access while the policy and demand stay fixed. Keep complete variant inputs or treatment deltas with the outputs. Check that the receiver IDs, nodes and demands match before including a pair in an analysis.

| Run | Delivered | Unmet | Demand without a route | Trips | Final delivery (min) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nearest, open network | 500 | 300 | 0 | 6 | 99.00 |
| Priority, open network | 500 | 300 | 0 | 5 | 91.91 |
| Nearest, edge `4654` closed | 500 | 300 | 0 | 6 | 101.18 |
| Nearest, node `2924` isolated by closing `2907` and `2908` | 500 | 300 | 114 | 6 | 99.00 |

In the isolation variant, the 114 packs at node `2924` remain part of total unmet demand. Aggregate unmet stays at 300 because available stock is already exhausted by other receivers. With 800 packs in both runs, nearest delivers all 800 on the open network and delivers 686 with the receiver isolated, leaving 114 unmet and 114 unused. Report per-site results and `unreachable_demand` alongside aggregate totals. Use aggregate and receiver totals for quantity checks if `event_count` exceeds the length of `events`. Final delivery time excludes return travel after the last delivery. These runs demonstrate the effect of inputs within the model, with illustrative scenario data.

The table records `makespan_min`, the legacy arrival-based measurement. For Milestone 3 timeline analysis or the dashboard comparison, use `delivery_completed_min`, when the last unloading ends. For runs with deliveries it is three simulated minutes later under the current model. Use the same measure for every paired result and keep its definition with the reported figures. [Playback API contract](../docs/API_CONTRACTS.md#vehicle-playback-timeline)
