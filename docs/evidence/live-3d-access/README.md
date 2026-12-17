# Live 3D visual review

This page records the first pass at `2a49314`. See the [current model comparison and licenses](../local-models/README.md) for the subsequent imported vehicles, warehouse, palms and surface textures.

Captured on 17 December 2026 with headless Google Chrome 159.0.8154.59 and the local Python server. The before images come from `e9d8e8d`, after PRs #37 and #38. Screenshots are test evidence and are never loaded by the simulator.

## Site checks

| Site | Before | After | What to inspect |
| --- | --- | --- | --- |
| Bulwagang Pambayan ng Ginatilan | [Depot](before-depot.png) | [Depot](depot.png) | The pin marks way 958713846. Both trucks share road node 4374, 31.0 m away. |
| Planning depot 1 | [Warehouse](before-planning.png) | [Warehouse](planning.png) | The dashed pin identifies the illustrative warehouse. The truck is at node 3592. |
| Planning receiver 1 | [Road](before-road.png) | [Road](road.png) | The endpoint now lands on node 1778 at pavement height. This is a hypothetical receiver. |
| Malatbo Covered Court | | [Mapped receiver](court.png) | The building and stop 1341 have separate pointers. The straight-line gap is 21.6 m. |

The facility registry requires a matching way ID and nearest eligible node. A site name alone cannot establish identity. The earlier renderer used a fixed height above the terrain, and sometimes placed a manual receiver pin on a nearby illustrative canopy. The updated view uses each mapped roof height when available. Manual receiver pins stay at their routing node with or without a canopy. The mini-map tracks road stops. The simulation excludes building offsets from travel and fuel.

## Fleet and geography

| View | Chrome capture |
| --- | --- |
| Two vehicles at the same logical start | [Truck](truck.jpg) · [Car](car.jpg) · [Motorcycle](motorcycle.jpg) |
| Vehicle Follow during playback | [Truck](truck-follow.jpg) · [Car](car-follow.jpg) · [Motorcycle](motorcycle-follow.jpg) |
| Loading entrance and stacked packs | [Warehouse exterior](warehouse.png) |
| Road shoulders and terrain | [Hillside](terrain.png) |
| Municipality and fleet labels | [Overview](overview.png) |
| V2 selected at 390 × 844 | [Mobile](mobile.png) |

The baseline already created two visible bodies. At municipality scale their projected positions were almost identical. Near a shared stop the bodies were separated, but the offset disappeared in a single step as they moved apart. Each model now has a stable display slot. The separation fades with distance from the nearest other vehicle. The route pivot, Follow coordinates, mini-map and statistics remain tied to each vehicle's Python timeline. Orbit centers the visible model. Trucks, cars and motorcycles use representative geometry across profiles.

## Reproduction and results

Run `python server.py` and follow the [mapped exercise](../facilities/README.md). For automation run `node tools/browser_review.mjs --facilities` with a fresh `RELIEFSIM_REVIEW_OUT` folder, then repeat with `--twin`, `--dem`, `--gis`, `--navigation` and `--orientation` in separate folders. The twin check uses reduced motion, two vehicles, 300 packs and demands of 125 and 70 at nodes 1778 and 2582. Set `RELIEFSIM_TWIN_BASELINE` to the baseline twin.json file to compare all fixed cameras and complete serialized results.

| Vehicle | SHA-256 of the full Python result, identical before and after |
| --- | --- |
| Truck | `947bc520cf310c5159ae421d66636125ece062398d21b4707dfd1d97d230cc08` |
| Car | `0743ff80c291fdbe67e993f27c62ce47ef8e28e3ce93b74cf4d01bcfd3c333e6` |
| Motorcycle | `39d3233329e1ee345d258f019ac85a0ce8dc693008821b47a221b410a281dcf5` |

The mapped exercise delivered 200 packs with zero unmet. Blocking link 4654 increased the example route from 14.28 to 15.19 km. An unreachable receiver retained 45 unmet packs. Isolating the depot produced zero trips and 215 unmet. The 2,000-pack fuel test retained the infeasibility warning. Playback also ran with missing or corrupt SRTM, both DEMs missing, or optional imagery, buildings, landmarks and material files blocked.

At 1366 × 768 the two-second Follow sample measured 60.5 FPS before and 60.2 after. Both runs recorded 32 overview draws, zero new frames in 700 ms idle and zero outside requests. The final check covered all 128 tested junctions, 286 footprints and 2,450 trees with no detected buffer conflicts. These short samples describe this PC only. Terrain resolution is about 30 m and wheel contact is approximate on abrupt grade changes. At wide zoom the badges identify vehicles too small to resolve individually.

## Offline asset decision and attribution

No new runtime files, remote calls, keys, paid services or dependencies. The four existing [Poly Haven textures and source links](../../OFFLINE_DIGITAL_TWIN.md#new-assets) total 2,280,002 bytes, are [CC0](https://polyhaven.com/license) and require no credit. The existing scene shares these maps. Reusing procedural geometry keeps the vehicle pivots and wheel instances. The [Kenney Car Kit](https://kenney.nl/assets/car-kit) is also CC0, but its stylized models offered no advantage for this scene. No model was imported. The local GIS assets contain no verified facility photos. Facades, warehouse, canopy, cargo, trees, road widths and relief roles are illustrative. The map cannot establish an entrance, physical access, building condition or authorization for relief use.

See the [GIS sources, licenses and limitations](../../../assets/gis/ATTRIBUTION.md). © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0. NASA JPL SRTMGL1 v003 via LP DAAC. © ESA WorldCover project 2021, contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium, [CC BY 4.0](https://esa-worldcover.org/en/data-access). Barangay boundaries from NAMRIA and PSA via OCHA Philippines COD-AB, CC BY 3.0 IGO, and James Faeldon's Philippines JSON Maps. The Mapzen travel grid retains the USGS and NOAA credits in the GIS sources.
