# GIS workspace and Live 3D review

These PNGs are full Chrome captures on Windows. The before images use `2cc3b0f`, the version in [PR #33](https://github.com/Anghel-Grasya/ginatilan-reliefsim/pull/33). The after images use the same local Python server and scenario. Phone images use Chrome's 390 × 844 mobile emulation at 1× pixel density.

## GIS selection

| Scene | Before | After | Workspace scroll before → after |
| --- | --- | --- | --- |
| Initial 1366 × 768 | [Initial](before-initial.png) | [Initial](initial.png) | 0 → 0 px |
| Receiver 1366 × 768 | [Receiver](before-receiver.png) | [Receiver](receiver.png) | 431 → 0 px |
| Receiver resized to 1440 × 900 | [Receiver](before-receiver-wide.png) | [Receiver](receiver-wide.png) | 309 → 0 px |
| Depot 1440 × 900 | [Depot](before-depot.png) | [Depot](depot.png) | 360 → 0 px |
| Right-click road 1440 × 900 | [Road](before-road.png) | [Road](road.png) | 0 → 0 px |
| Receiver 390 × 844 | [Mobile](before-receiver-mobile.png) | [Mobile](receiver-mobile.png) | 208 → 0 px |

**Before selecting a receiver at 1366 × 768, the map filled the workspace.** The editor then overflowed the side column. Calling `scrollIntoView()` moved the scrollable workspace, bringing the canvas top to −431 px and its bottom to 337 px. The canvas itself still measured 768 px high. The fix clips overflow on the workspace, bounds the scrolling side column and scrolls just that column to reveal the selected item or editor. The mobile sheet uses the same mechanism. The renderer retains its existing projection and resize observer.

| Before | After |
| --- | --- |
| ![Canvas displaced upward](before-receiver.png) | ![Full height with receiver details and editor](receiver.png) |

Also check [right-click receiver](receiver-context.png), [Find](gis-search.png), [focused landmark](gis-landmark.png) and [mobile landmark details](gis-mobile-landmark.png).

## Live 3D

| Before | After |
| --- | --- |
| ![Prior overview](before-live.png) | ![Overview with the navigation HUD and mini-map](live.png) |

- Compare [Follow V1](follow.png) and [Follow V2](follow-v2.png) at the same paused simulation minute.
- Inspect [search](live-search.png), [barangay](live-area.png), [landmark](live-landmark.png) and [receiver](live-receiver.png).
- Check [mobile navigation](follow-mobile.png) and [mobile depot focus](live-mobile.png).

**Reading the HUD**

Driven counts completed outbound and return legs plus the current partial leg. Leg left and the percentage refer to the current direction. Partial distance uses the projected position along Python’s node sequence, scaled to the Python route length. Terrain progress uses the timed segment that drives the vehicle. The countdown uses the selected vehicle’s next scheduled event in simulated minutes. Pausing freezes those values. Missing route distances and absent events do not produce guessed estimates.

Both maps reuse [the same geographic sources and limitations](../../../assets/gis/ATTRIBUTION.md#barangays-and-landmark-references). The 14 barangay boundaries are indicative. The 11 OpenStreetMap building points are approximate references. The example depots and receivers are planning nodes.

## Reproduce

1. Run `python server.py` and open [GIS Road Network](http://127.0.0.1:8000/Frontend/GIS/gis.html). Use the connected example in a fresh session or configure a depot and receivers.
2. Select a receiver. Scroll inside the panel, edit demand, switch to the depot, right-click a road, and resize. Verify the map fills the workspace throughout. Close details to return to the route summary.
3. Use **Find** to search for Poblacion, Bulwagang or a configured receiver. Use the left arrow to restore the view. Verify the plan is unchanged.
4. Run Python, select **Follow** and start playback. Switch vehicles, open Find, select a result and return to Follow. Toggle the two label groups in **Map layers**. On mobile open the location heading and **Camera shortcuts**.
5. For the exact screenshot scenario, run the commands below in a second PowerShell window. The Chrome test uses an isolated profile with two trucks, 300 packs, depot node 3592 and receiver nodes 1778 and 2582 requesting 125 and 70 packs. The earlier captures stay untouched in the repository.

```powershell
python -m unittest discover
node --test test_geo.mjs test_playback.mjs test_terrain.mjs test_places.mjs
$env:RELIEFSIM_REVIEW_OUT = "$env:TEMP/reliefsim-navigation"
node --experimental-websocket tools/browser_review.mjs --navigation
node --experimental-websocket tools/browser_review.mjs --orientation
```

The SHA-256 of the serialized Python result was `947bc520cf310c5159ae421d66636125ece062398d21b4707dfd1d97d230cc08` both before and after. Chrome measured 92 rendered frames per second over a 1.6-second Follow sample at 1366 × 768 on this machine. The overview used one WebGL canvas, made 29 draw calls and rendered zero extra frames during a 700 ms idle check. These observations are specific to this Chrome run.
