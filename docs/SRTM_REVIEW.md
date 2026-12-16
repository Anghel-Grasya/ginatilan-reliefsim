# Live 3D terrain evaluation

## Decision

Use the native NASA SRTMGL1 V003 crop for the Live 3D surface at 1×. It preserves the downloaded elevations at roughly 30 m intervals. The previous display sampled a resampled grid every 55–58 m. The main visible change is finer ridge and valley relief. The overhead view looks similar because the satellite image and geographic layers are unchanged.

Keep the original Mapzen grid for Python, GIS, the standalone viewer and Live fallback. The routing graph, travel formulas and the simulation event sequence are unchanged. The Live map credit identifies the displayed source. Map layers explains which model calculates travel.

## Coverage and processing

See [the source records, download link and coordinate references](../assets/gis/ATTRIBUTION.md#live-3d--nasa-srtm). Coordinates are WGS84 longitude and latitude in degrees. All extents below use the supplied project files.

| Extent | West | East | South | North |
| --- | ---: | ---: | ---: | ---: |
| Municipal boundary | 123.30751031 | 123.38627364 | 9.54077786 | 9.61433350 |
| Mapzen grid and Sentinel image | 123.30451031 | 123.38927364 | 9.53777786 | 9.61733350 |
| Native SRTM crop | 123.30472222 | 123.38916667 | 9.53805556 | 9.61722222 |

The NASA CMR bounding-box search returned one granule, N09E123. It covers 123–124° E and 9–10° N. The crop keeps the original integer elevations at columns 1097–1401 and rows 1378–1663, inclusive, counting from zero in the northwest. Each edge retains at least 0.0027° of context beyond the boundary. This single grid has no mosaic seams. All 87,230 retained values match the supplied HGT. A trial resampling to the exact imagery edges changed the extrema to 0 and 879.62 m. Retaining the native grid avoids that loss.

The app maps the native grid to its geographic subregion of the image with texture offsets and scale. The vegetation guide uses the same crop. Three.js keeps the original local metre projection with east along x, height along y and south along z. Road polygons continue to split along the same grid lines and diagonals as the triangular terrain sampler.

| Measure | Mapzen | SRTM |
| --- | ---: | ---: |
| Input files available | 4,415 + 54,327 bytes, Terrarium PNGs | 25,934,402 bytes, extracted HGT |
| Local visual asset | 171,419 bytes | 322,149 bytes |
| Samples | 161 × 161 | 305 × 286 |
| East–west × north–south spacing | 58.09 × 55.29 m | 30.46 × 30.89 m |
| Elevation range | −2.88 to 879.31 m | −3 to 881 m |
| Surface triangles | 51,200 | 173,280 |
| Estimated surface buffer bytes | 1,447,724 | 5,917,480 |

Buffer estimates include positions, colours, normals, UVs and indices at 16 or 32 bits. These estimates exclude driver overhead, textures, roads and scenery. The original ZIP was unavailable for measurement. NASA's catalog reports 5.61578 MB. Only the processed snapshot is served to Live 3D.

## Elevation comparison

Sampling both grids at identical road nodes using the same triangle interpolation gives these heights in metres. The road nodes are scenario positions. No field benchmarks were used.

| Road node | Longitude | Latitude | Mapzen | SRTM |
| --- | ---: | ---: | ---: | ---: |
| 3592 | 123.3144674 | 9.5733418 | 14.03 | 13.83 |
| 3215 | 123.3168577 | 9.5527113 | 85.05 | 86.11 |
| 1778 | 123.3465445 | 9.5842999 | 556.22 | 559.51 |
| 2582 | 123.3580180 | 9.5885976 | 628.74 | 630.61 |
| 2924 | 123.3807027 | 9.5957654 | 779.09 | 777.66 |

Across all 5,602 graph nodes the mean absolute difference was 2.21 m and the 95th percentile was 5.35 m. Differences ranged from −18.44 to +18.73 m for SRTM minus Mapzen. Source blending, pixel alignment, grid spacing and interpolation can all contribute. Mapzen may itself contain SRTM. The local Mapzen datum and source mix are unverified.

SRTM preserves more local variation, including potential surface noise. Absolute endpoint slopes exceeded 30% on 218 of 5,636 links with SRTM and 141 with Mapzen. This raw comparison is sensitive to short links and vegetation. It is distinct from the Python model’s 300 m grade window. The evidence supports higher sampling density and source fidelity. It cannot establish better ground truth or more accurate road engineering.

## Chrome checks

The baseline used the original Mapzen assets. The final run used the local SRTM snapshot. Both runs used two trucks, 300 packs, depot node 3592, receiver nodes 1778 and 2582, demands of 125 and 70 packs and terrain-aware travel. Chrome blocked external web requests while allowing the local Python server. Both runs reached Results.

| Check | Mapzen | SRTM |
| --- | ---: | ---: |
| Covered junction centres | 128/128 | 128/128 |
| Maximum pavement vertex error against the road surface | 0.000134 m | 0.000162 m |
| Minimum foundation embedment at 13,013 perimeter samples on 286 buildings | 0.886 m | 0.912 m |
| Trees intersecting checked road or building exclusion areas | 0 | 0 |
| Sampled vehicle origin above road surface | 0–0.216 m | 0–0.406 m |
| Overview draw calls | 32 | 32 |
| Frames during 700 ms idle | 0 | 0 |
| Two-second Follow sample, 1366 × 768 | 82 fps | 94 fps |

The vehicle support calculation raises the body to clear the higher wheel pair at slope changes. The measured gap describes the model origin and does not measure tyre contact. The tests sample two moving vehicles, not every possible trip. The short headless Chrome samples show usable playback on this PC. They cannot establish a speed gain or predict performance on other GPUs. Mobile captures use 390 × 844 Chrome emulation.

Missing and corrupt SRTM each restored Mapzen plus Sentinel imagery. With both visual grids blocked in Chrome the app displayed the flat scene and replayed the existing run. Python still requires its local Mapzen file for new terrain-aware calculations. The serialized result SHA-256 matched in both full runs and the resampled trial.

```
947bc520cf310c5159ae421d66636125ece062398d21b4707dfd1d97d230cc08
```

## Reproduce locally

From the repository root run `python server.py`. Open [Simulation Setup](http://127.0.0.1:8000/Frontend/simulationSetup/simulation.html), choose two vehicles, proceed to GIS and run a plan. In Live 3D check the map credit and Map layers, then switch between Overview, Top, Orbit and Follow. Verify the vehicle selector and Results.

Run the following in another PowerShell window. The two Chrome runs save separate PNGs and metrics outside Git. The Mapzen check simulates a missing SRTM file in Chrome.

```powershell
python -m unittest discover
node --test test_geo.mjs test_playback.mjs test_terrain.mjs test_places.mjs
$env:RELIEFSIM_REVIEW_OUT = "$env:TEMP/reliefsim-mapzen"
node --experimental-websocket tools/browser_review.mjs --dem --mapzen
$env:RELIEFSIM_REVIEW_OUT = "$env:TEMP/reliefsim-srtm"
node --experimental-websocket tools/browser_review.mjs --dem
```

To verify the crop with an authorized source file, use a fresh output directory and compare the SHA-256 against `assets/gis/checksums.json`. The processor accepts the original ZIP or the extracted HGT. It uses only the Python standard library.

```powershell
$out = Join-Path $env:TEMP ([guid]::NewGuid().ToString())
python tools/prepare_srtm.py N09E123.SRTMGL1.hgt/N09E123.hgt $out
Get-FileHash "$out/srtm.json"
```
