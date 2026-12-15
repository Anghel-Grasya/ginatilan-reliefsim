# Ginatilan location review

These are direct PNG captures from headless Google Chrome 159 on Windows.
Mobile views emulate a 390 × 844 CSS viewport. The original screens used
`8b55192`. Both versions use the same Python example, two trucks and 300 packs
of starting stock. Follow captures are from the same leg with slightly different
capture times. The updated GIS captures have the optional boundaries switched
on. The mobile GIS capture also collapses Route summary to show the whole map.

| View | Original | With location tools |
| --- | --- | --- |
| GIS road map | [Desktop](before-gis.png) | [Labels and boundaries](gis.png) |
| GIS mobile | [Mobile](before-gis-mobile.png) | [Full extent](gis-mobile.png) |
| Live 3D | [Overview](before-overview.png) | [HUD and mini-map](overview.png) |
| Live mobile | [Overview](before-overview-mobile.png) | [Area badge](overview-mobile.png) |
| Vehicle Follow | [Palanas](before-follow.png) | [Palanas](follow.png) and [Poblacion](crossing.png) |

## Review the details

- [Satellite landmark inspection](landmark.png) and [town buildings and junctions](town.png)
- [Locate vehicle](located.png), [laptop view](laptop.png) and [multi-receiver detour](detour.png)
- [Mobile HUD](location-mobile.png), [mobile mini-map](mini-mobile.png) and [mobile Follow](follow-mobile.png)

In the town view the camera is looking at a landmark, while the location
badge continues to report the selected truck. The detour uses a separate GIS
test with three receivers, including one unreachable site, and link 4654 closed.

## How to test

1. Run `python server.py`. Open [Simulation Setup](http://127.0.0.1:8000/Frontend/simulationSetup/simulation.html) and continue to GIS in the same tab.
2. Choose **Use example**. Open **Barangays & landmarks**, enable boundaries, select a landmark and press **Focus**. Check it in both road and satellite views. Tap a label for its details and reset the camera. The plan should be unchanged.
3. Select **Run Python and open Live 3D**. Start playback and follow V1. Watch the position move from Palanas into San Roque and onward to Salamanca. Check the receiver, depot and vehicle focus buttons and switch vehicles. In **Map layers**, focus a landmark.
4. Watch the return leg and reset playback. Inspect the original delivery totals and events in **Results**.

With the server running, these checks use no external browser libraries.
Set `RELIEFSIM_REVIEW_OUT` to a scratch directory to avoid overwriting screenshots.
Node 20 needs `--experimental-websocket`. On Node versions with global WebSocket
enabled, omit that flag.

```powershell
python -m unittest discover
node --test test_geo.mjs test_places.mjs test_playback.mjs test_terrain.mjs
$env:RELIEFSIM_REVIEW_OUT = "$env:TEMP/reliefsim-review"
node --experimental-websocket tools/browser_review.mjs --orientation
node --experimental-websocket tools/browser_review.mjs --gis
node --experimental-websocket tools/browser_review.mjs --setup
node --experimental-websocket tools/browser_review.mjs --terrain-model
node --experimental-websocket tools/browser_review.mjs --vehicle-catalog
```

## Observations

- The example's serialized Python result had the same SHA-256 before and after, `b4d1058aa7105d922505c239482552b8e3221adc9c91caf68472b4ce21e6ab5f`.
- The browser inspection found pavement at all 128 graph junction centres with at least three incident edges. Pavement vertices matched the renderer's terrain sampling plus the existing road lift within 0.001 m. This measures numerical agreement in the renderer only.
- The scene contained 286 footprint models and 2,450 illustrative trees. No tree centre fell within 18 m of a mapped road centreline or inside a footprint bounding box expanded by 7 m. Undocumented roads and buildings cannot be checked.
- The overview used one WebGL canvas and 29 draw calls in the example, the same as before. The settled camera rendered zero extra frames in 700 ms. The mini-map is SVG. These checks do not measure phone GPU performance.
- The polygons give one unambiguous match for 5,584 of 5,602 road nodes. The remaining 18 use an uncertain area and an approximate landmark reference. Landmarks are mapped building anchors, with no claim of operational status or field validation. The local private LGU kit was absent, so its optional test was skipped.

## Map credits

Barangays from NAMRIA and PSA via OCHA, CC BY 3.0 IGO, distributed by James
Faeldon. Roads, buildings and landmark data © OpenStreetMap contributors, ODbL.
Imagery © ESA WorldCover project 2021, containing modified Copernicus Sentinel
data (2021), CC BY 4.0. Mapzen terrain via AWS, USGS and NOAA. See the
[full data sources, terms and limitations](../../../assets/gis/ATTRIBUTION.md).
