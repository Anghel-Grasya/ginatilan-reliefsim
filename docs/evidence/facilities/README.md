# Ginatilan facility and operations review

All images below were captured in Chrome from the local Python server with
external HTTPS requests blocked. The 3D views use the same DEM at 1×, the
2021 Sentinel-2 crop and the bundled OSM building footprints.

## Reproduce the exercise

1. Start `python server.py` and open [Simulation Setup](http://127.0.0.1:8000/Frontend/simulationSetup/simulation.html) in a fresh Chrome profile. Name the exercise, set 300 packs, two trucks, terrain-aware travel and closest-first dispatch. Leave the pack weight at 10 kg.
2. Open GIS Road Network. Search for **Bulwagang** and select **Bulwagang Pambayan ng Ginatilan**. Select **Add as depot**. Search for **Guiwanon Barangay Hall** and **Malatbo Covered Court** in that order. Enter 100 packs for each and select **Add receiver**. Keep the network open.
3. Open Route summary and choose **Run Python and open Live 3D**. Use **Focus depot**, **Previous view**, then select R2 and use **Focus receiver**. Compare the road stop with the mapped building. The offset does not contribute to trip distance.
4. Choose **Follow** and **Start**. After departure, pause and switch from V1 to V2. Focus R2 and return to the previous view. On mobile, expand Location and Camera shortcuts for the same actions.
5. Resume until playback completes. Open Results and confirm 200 delivered, zero unmet and 100 packs unused.

For automated capture use `node tools/browser_review.mjs --facilities` with
`RELIEFSIM_REVIEW_OUT` pointing to an empty output folder. Override
`RELIEFSIM_REVIEW_URL` when using a port other than 8000.

| Scene | What to check |
| --- | --- |
| [Municipality overview](overview.png) | Ginatilan coastline, barangays and both dispatched routes |
| [GIS selector](gis.png) | Municipal hall, 31 m offset and planning actions |
| [Mapped depot](depot.png) | The truck stops on the road beside the building |
| [Mapped receiver](receiver.png) | Malatbo Covered Court and R2 road stop |
| [Follow](follow.png) | V1 underway, current leg and Python event countdown |
| [Vehicle mission and R2](mission.png) | V2 selected and a separate facility inspection card |
| [Mobile Follow](mobile.png) | 390 × 844 viewport |
| [Closure and detour](closure.png) | Separate example with link 4654 closed |
| [Illustrative warehouse](planning.png) | Separate manual planning example at road node 3592 |

## Facility audit

These are **planning candidates**. No current warehouse designation, physical
access, historical distribution or current availability has been verified.
Names and interior anchors are reproducible from local OSM ways. Coordinates
represent mapped buildings, not entrances. The nearest Python graph node
within 100 m is used, resolving ties by lowest index. All eligible stops
were cross-checked against Python's `lgu_scenario.snap` on the largest open
road component. Python rechecks reachability for the selected closures.

| OSM facility | Way | Python node | Offset (m) |
| --- | ---: | ---: | ---: |
| Bulwagang Pambayan ng Ginatilan | 958713846 | 4374 | 30.98 |
| Anao Barangay Hall | 364295452 | 1907 | 16.56 |
| Cañorong Barangay Hall | 1105810645 | 583 | 19.32 |
| Guiwanon Barangay Hall | 1105810646 | 4764 | 13.16 |
| Cagsing Barangay Hall | 1105810649 | 1491 | 33.81 |
| Mangaco Covered Court | 958727484 | 771 | 20.13 |
| Malatbo Covered Court | 1106487239 | 1341 | 21.64 |
| San Roque Covered Court | 665490101 | 4303 | 18.00 |
| Anao Covered Court | 364295446 | 2411 | 17.64 |
| Cagsing Covered Court | 958581614 | 1491 | 22.50 |
| Cañorong Covered Court | 1105810644 | 589 | 48.52 |
| Campisong Covered Court | 958711903 | Inspection only | 133.68 |

The two Cagsing facilities share one node and cannot both be added to the
same plan. Suba Evacuation Center (way 1102809040) is outside the municipal
outline. The private 2022 LGU inventory and 2021 DROMIC impact files were
unavailable for the review. The optional local reference workflow remains
separate. No historical demand or evacuation use is inferred from an OSM name.

Only the way ID is retained alongside the existing draft fields. The run
snapshots those IDs separately from Python results. A manually named location
does not acquire OSM provenance. The API's existing synthetic planning role
is retained. Warehouse and canopy models are illustrative staging symbols
placed beside manual stops where slope and clearance checks permit. A skipped
model leaves the original road stop intact. Overlapping vehicles can share a
single visible body while their badges and individual statuses remain distinct.

## Result integrity

The complete sorted JSON response from `simulation.simulate` matched the
SHA-256 digest recorded on main `a5932a8` for each case below. All use truck
dispatch from 3215 with playback enabled and scenario ID `audit`. Destination
IDs are the node numbers as strings. All except the first use terrain travel.

| Demand by node | Stock | Fleet | Closure | Delivered / unmet | SHA-256 |
| --- | ---: | ---: | --- | --- | --- |
| 2924 × 100 | 100 | 1 | Open | 100 / 0 | `0875e2c80143086fa335e04693928ba968623f573f257ef024b5952280e42f5d` |
| 2924 × 150, 3592 × 100 | 300 | 2 | Open | 250 / 0 | `a7cdbf772c57cde3c351fef0ddb19c7182ab2828a0a071176586557a29378145` |
| 2924 × 100 | 100 | 1 | 4654 | 100 / 0 | `55a25b95e3283e9cb601c551fd7b8c3bcd56d38a824bfb072fb2112ae25051b7` |
| 2924 × 100, 6 × 50 | 50 | 1 | Open | 50 / 100 | `52f565dd13cf205192e799316cd4c79daff7669547af753488c310b5fa3dfd1e` |
| 2924 × 2000 | 2000 | 1 | Open | 2000 / 0, **fuel infeasible** | `82b61a7733f5a2fda50cb34abaa39130a274f9fee8fa4c3266ebd8c17e5cbcaa` |

The last row is a model outcome exceeding tank capacity. It cannot be
interpreted as an achievable delivery. Between Python events the existing
player interpolates movement and fuel. On arrival the display now settles
the outbound amount from the trip record even if a frame skipped the instant
of arrival. No simulation equation, travel weight or route changed.

Chrome measured 128 junctions covered, zero vegetation conflicts, 286
mapped building bounds and zero additional render frames over an idle
700 ms observation. The largest road vertex offset error against the
rendered DEM plus display lift was under 0.001 m. This checks alignment
within the visualization and does not measure field accuracy.

## Map credits

© OpenStreetMap contributors (ODbL). Indicative boundaries from NAMRIA and
PSA via OCHA Philippines COD-AB (CC BY 3.0 IGO). Mapzen elevation from
USGS and NOAA via AWS. © ESA WorldCover project 2021 / Contains modified
Copernicus Sentinel data (2021) processed by ESA WorldCover consortium.
[Full data credits, licenses and limitations](../../../assets/gis/ATTRIBUTION.md).
