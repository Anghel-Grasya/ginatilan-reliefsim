# Live 3D field review

See the [current model review, Chrome comparisons and licenses](evidence/local-models/README.md) and the [earlier facility review](evidence/live-3d-access/README.md). This page records the original procedural version. Live now loads local GLBs with fixed wheels, retaining the original animated models for fallback.

## What the map represents

The road graph, mapped building polygons, facility identifiers, access nodes and geographic labels come from the existing project layers. See the [GIS sources](../assets/gis/ATTRIBUTION.md) and [SRTM evaluation](SRTM_REVIEW.md). Live uses the native NASA grid at 1× with Sentinel-2 imagery. Python still uses the existing Mapzen travel grid. DEM resolution is about 30 m, so a step, curb, building floor or vehicle contact patch is an approximation.

* A solid facility pin identifies a mapped building. A dashed pin identifies a scenario selection. A hypothetical warehouse or receiving canopy appears only when the road, tree, slope and building clearance checks admit it. A manual depot pin identifies the illustrative warehouse when present. A hypothetical receiver pin always marks its road node. Click the pin to see the source, role and node.
* The road stop remains the dispatch location. The small corner marks show that access point. No simulated driveway, exact entrance, operational status, storage capacity or right of access can be inferred from the rendered building.
* The known OSM footprints and any explicit heights are preserved. The renderer fits roof profiles, glazing, finishes, verandas and court markings to suitable four-corner footprints. Complex outlines keep the existing extrusion and receive surface materials. Eaves and steps are illustrative. A mapped civic depot retains its civic architecture. No photographs or surveyed facades were used.
* Vehicles use representative truck, car and motorcycle geometry, including for custom profiles. The same geographic metre scale is used for their bodies. Street widths remain illustrative by road class. When symbols overlap, the inner models and badges are spaced across the stop. Large groups use smaller models in rows. The mission HUD, Follow target, reported position, mini-map and timeline use the original playback coordinates.
* Reuse one shadow map, updating its inspection area as the camera moves. Buildings use a shared mesh and the wheels on each vehicle share an instanced mesh. The sky reflection is procedural. The satellite image retains its native detail limit at close range.

## New assets

All four JPEGs are original 1K downloads under [CC0 1.0](https://polyhaven.com/license). No attribution is required for any of these four files. Each file matched the checksum in its Poly Haven manifest. The downloads total 2,280,002 bytes. The browser loads them from `assets/materials/` on the local server. The GIS layers retain their own attribution requirements.

| File and direct source | Creator and asset page | Bytes | Use |
| --- | --- | ---: | --- |
| [asphalt_02_diff_1k.jpg](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_diff_1k.jpg) | [Rob Tuytel](https://polyhaven.com/a/asphalt_02) | 731,707 | Pavement color and aggregate |
| [asphalt_02_arm_1k.jpg](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_arm_1k.jpg) | [Rob Tuytel](https://polyhaven.com/a/asphalt_02) | 296,770 | Pavement occlusion and roughness |
| [concrete_wall_004_diff_1k.jpg](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_wall_004/concrete_wall_004_diff_1k.jpg) | [Charlotte Baglioni, photography, and Dario Barresi, processing](https://polyhaven.com/a/concrete_wall_004) | 531,968 | Concrete, plaster, masonry and procedural wood grain |
| [corrugated_iron_diff_1k.jpg](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/corrugated_iron/corrugated_iron_diff_1k.jpg) | [Dimitrios Savva, photography, and Jenelle van Heerden, processing](https://polyhaven.com/a/corrugated_iron) | 719,557 | Tinted sheet roofs and awnings |

The [Kenney Car Kit](https://kenney.nl/assets/car-kit) is CC0. The [Khronos Toy Car glTF](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/ToyCar/LICENSE.md) lists separate CC0 and CC BY terms. Both candidates have stylized proportions. Keeping the existing procedural models lets the simulator control wheel rotation, slope alignment, vehicle IDs and paint with no additional loader or model downloads. Neither candidate is bundled.

## Google feasibility check

On 17 December 2026 the [official coverage viewer](https://developers.google.com/maps/documentation/javascript/3d/coverage) showed a blue 3D surface area around Cebu City. It showed no such highlight over Ginatilan in southwestern Cebu. Terrain is available more widely. Recheck the live coverage viewer before any future trial. This was a visual check of the public coverage page. No API key, billable project or Google content was added to the simulation.

An approved online viewer could request [Photorealistic 3D Tiles](https://developers.google.com/maps/documentation/tile/3d-tiles) through a renderer supporting on-screen credits, such as CesiumJS. It requires a Cloud project, enabled API, restricted key and [billing](https://developers.google.com/maps/documentation/tile/usage-and-billing). Display Google Maps branding and the combined attribution for all visible tiles. Follow the [Map Tiles policies](https://developers.google.com/maps/documentation/tile/policies), including limits on caching and offline use.

A separate Maps JavaScript 3D viewer could project existing longitude/latitude paths as [polylines](https://developers.google.com/maps/documentation/javascript/3d/shapes-lines) and display vehicles as [markers](https://developers.google.com/maps/documentation/javascript/3d/marker-overview), with explicit layer attribution and height handling. That would require network service and a second rendering integration. Given current coverage and offline use, keep it outside the simulation.

## How to test

Run `python server.py` and open [Setup](http://127.0.0.1:8000/Frontend/simulationSetup/simulation.html). Configure two trucks, open GIS, select a mapped facility or road stop and two receivers, then run the plan. Inspect the depot and receiver pins, orbit the parked vehicles, switch between V1 and V2 in Follow, pause, and finish in Results. Repeat with a road closure, car and motorcycle. Check the same run in a narrow viewport.

From a second terminal with Chrome and Node available, run the following PowerShell commands.

```powershell
python -m unittest discover
node --test test_geo.mjs test_playback.mjs test_places.mjs test_terrain.mjs
foreach ($mode in 'twin','dem','facilities','orientation','navigation','gis','terrain-model','vehicle-catalog','playback') {
    $env:RELIEFSIM_REVIEW_OUT = Join-Path $env:TEMP "reliefsim-$mode"
    node --experimental-websocket tools/browser_review.mjs "--$mode"
    if ($LASTEXITCODE) { throw "$mode failed" }
}
```

The twin review runs actual Python plans and inspects the Live scene via DevTools. It captures eight fixed poses at 1440 × 900 with reduced motion. For baseline comparisons, point the current harness at a local server running `f8257ab` using `RELIEFSIM_REVIEW_URL`, use a separate output directory and pass `--twin --baseline`. Set `RELIEFSIM_TWIN_BASELINE` to the resulting `twin.json` file when running `--twin` against the updated server. It checks camera targets, eye positions and SHA-256 digests of the entire JSON result for each vehicle category. The DEM suite blocks external requests and checks motion, junction coverage, idle rendering, terrain fallback and Results.

## Local verification on 17 December 2026

Compared with `f8257ab` on the same PC in headless Chrome. All eight camera pairs matched. All three two-vehicle runs started at node 3592 with the same vehicle coordinates. Before the change, one body was hidden in every pair. Both were visible after the change.

| Entire Python result | Identical SHA-256 before and after |
| --- | --- |
| Truck | `947bc520cf310c5159ae421d66636125ece062398d21b4707dfd1d97d230cc08` |
| Car | `0743ff80c291fdbe67e993f27c62ce47ef8e28e3ce93b74cf4d01bcfd3c333e6` |
| Motorcycle | `39d3233329e1ee345d258f019ac85a0ce8dc693008821b47a221b410a281dcf5` |

The DEM run at 1366 × 768 recorded 131.9 FPS before and 111.8 FPS after in a two-second Follow sample. These are short, timing-dependent measurements on this PC. Test on the intended school hardware before inferring sustained performance. Both runs recorded 32 overview draws, zero idle frames in 700 ms, and zero external requests. The smaller vehicle dimensions reduced the maximum sampled pivot clearance above the road from 0.44 m to 0.19 m.

The same terrain checks found 286 buildings, 13,013 foundation samples, 2,450 illustrative trees, zero tree conflicts and zero uncovered junctions out of 128. The mapped-site review used a municipal hall as a planning depot, with the vehicles at access node 4374. It exercised detours, mobile and desktop views, both followed vehicles and Results. These checks measure consistency with the project geography. They do not certify real-world access or building condition.
