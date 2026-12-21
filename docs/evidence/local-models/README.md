# Live 3D offline model review

These are actual Google Chrome 159 screenshots from the local Python server on 17 December 2026. The first column shows PR #39 at `2a49314`. Fresh baseline captures matched those image files byte for byte. The second column shows the same plans with the imported assets. Click an image for full size.

| Before | After |
| --- | --- |
| ![Original truck](../live-3d-access/truck.jpg) | ![Imported truck](truck.jpg) |
| ![Original car](../live-3d-access/car.jpg) | ![Imported car](car.jpg) |
| ![Original motorcycle](../live-3d-access/motorcycle.jpg) | ![Imported motorcycle](motorcycle.jpg) |
| ![Original warehouse](../live-3d-access/warehouse.png) | ![Imported warehouse](warehouse.jpg) |

## Choose a mapped building

From Simulation Setup, go to GIS and open **Mapped sites**. Pick a building, use the crosshair to inspect it, then select **Add as depot** or enter the planned pack count and select **Add receiver**. The amber circle is the routing node. The dashed segment measures a straight-line separation. It adds no travel distance or time.

The local extract yielded 4 eligible barangay halls, 1 municipal hall, 6 covered courts and 56 school buildings. The school count refers to individual OSM ways. Several can belong to the same campus or use the same stop. The picker uses the barangay and way ID because the school buildings have no verified name in the extract. Eligibility requires a point inside the footprint and both boundary checks, plus an existing node within 100 m. Selection keeps the existing duplicate-node guard. Emergency use, physical access and capacity are unverified.

| GIS selection | Live 3D |
| --- | --- |
| ![Anao school and 35 m gap](school-choice.jpg) | ![Anao roof and node 1907](mapped-school.png) |
| ![Municipal hall and node 4374](depot.png) | ![Malatbo Covered Court and node 1341](receiver.png) |

For a hypothetical plan, choose the road depot or receiver tool explicitly. A manual receiver stays at the road node. A manual warehouse can appear when space and terrain permit. Mapped facilities retain the footprint and type-specific illustrative architecture. The generic warehouse never replaces a mapped school, hall or court.

[Truck Follow](truck-follow.jpg) · [Car Follow](car-follow.jpg) · [Motorcycle Follow](motorcycle-follow.jpg) · [Municipality](overview.png) · [Mobile](mobile.png) · [Earlier anchoring comparisons](../live-3d-access/README.md)

## Asset register

The nine new art files total **14,783,841 bytes**. All nine are distributed by the linked publishers under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). No credit, fees, API keys, accounts or runtime internet access are required for these assets. The links below document provenance only. The local server serves the assets by exact path. The screenshots are outside the runtime load.

### Models in `assets/models`

Each source page identifies the license. Each GLB is a self-contained, single-body illustration with embedded textures. Model dimensions, palm placements and additional truck fittings and rider are illustrative. These generic assets do not document the actual vehicles or buildings of Ginatilan. The wheels on imported models are fixed to the body. The original simplified vehicles with animated wheels remain as fallbacks.

| Mint source | File | Bytes | Triangles | Purpose |
| --- | --- | ---: | ---: | --- |
| [White box truck](https://mint.gg/free-3d-models/white-box-truck) | [white-box-truck.glb](https://mint.gg/free-3d-models/download/white-box-truck) | 1,842,288 | 19,880 | Truck body, cab and cargo box |
| [Silver sedan](https://mint.gg/free-3d-models/silver-sedan-car) | [silver-sedan-car.glb](https://mint.gg/free-3d-models/download/silver-sedan-car) | 2,008,392 | 19,736 | Car body and wheels |
| [Delivery motorcycle with box](https://mint.gg/free-3d-models/delivery-motorcycle-with-box) | [delivery-motorcycle-with-box.glb](https://mint.gg/free-3d-models/download/delivery-motorcycle-with-box) | 1,969,776 | 19,314 | Motorcycle, mirrors and cargo case |
| [Industrial metal warehouse](https://mint.gg/free-3d-models/industrial-metal-warehouse) | [industrial-metal-warehouse.glb](https://mint.gg/free-3d-models/download/industrial-metal-warehouse) | 2,486,944 | 19,362 | Illustrative depot on a cleared pad |
| [Coconut palm](https://mint.gg/free-3d-models/coconut-palm-tree) | [coconut-palm-tree.glb](https://mint.gg/free-3d-models/download/coconut-palm-tree) | 3,628,664 | 19,584 | Foreground vegetation near selected sites |

### Photographic surface detail in `assets/materials`

Only the 1K diffuse JPEGs were added. Their checksums match the original file manifests. See the [Poly Haven license](https://polyhaven.com/license) and [texture standards](https://docs.polyhaven.com/en/technical-standards/textures).

| Source | File | Bytes | Author | Purpose |
| --- | --- | ---: | --- | --- |
| [Asphalt 04](https://polyhaven.com/a/asphalt_04) | [asphalt_04_diff_1k.jpg](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_04/asphalt_04_diff_1k.jpg) | 880,083 | Sergej Majboroda and Jenelle van Heerden | Aggregate blended with the existing Asphalt 02 wear and roughness |
| [Grey Plaster 02](https://polyhaven.com/a/grey_plaster_02) | [grey_plaster_02_diff_1k.jpg](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/grey_plaster_02/grey_plaster_02_diff_1k.jpg) | 772,312 | Rob Tuytel | Masonry and plaster finish |
| [Corrugated Iron 03](https://polyhaven.com/a/corrugated_iron_03) | [corrugated_iron_03_diff_1k.jpg](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/corrugated_iron_03/corrugated_iron_03_diff_1k.jpg) | 479,372 | Charlotte Baglioni | Tinted roofing and canopy sheets |
| [Grass Path 2](https://polyhaven.com/a/grass_path_2) | [grass_path_2_diff_1k.jpg](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/grass_path_2/grass_path_2_diff_1k.jpg) | 716,010 | Rob Tuytel | Near-ground detail blended with the existing Sentinel mosaic |

The bundled Three.js r170 [GLTFLoader](https://github.com/mrdoob/three.js/blob/r170/examples/jsm/loaders/GLTFLoader.js) (110,273 bytes) imports [BufferGeometryUtils](https://github.com/mrdoob/three.js/blob/r170/examples/jsm/utils/BufferGeometryUtils.js) (31,768 bytes). Both use the existing [Three.js MIT license and copyright notice](../../../vendor/THREE-LICENSE.txt). No package install is needed. Geographic layers retain their [original credits and terms](../../../assets/gis/ATTRIBUTION.md), including © OpenStreetMap contributors under ODbL 1.0 and ESA WorldCover 2021 with modified Copernicus Sentinel data.

## Verification and performance

- Setup → GIS → Python → Live 3D → Results passed. The two-vehicle mapped exercise delivered 200 packs with zero unmet. The school exercise preserved OSM way 363271441, node 1907 and the 35.0 m separation. The municipal hall and court checks used 31.0 m and 21.6 m offsets.
- The [three complete Python response hashes](../live-3d-access/README.md) matched again for the same two-vehicle inputs. The fixed camera positions and targets also matched. The center of the vehicle remains on the sampled route. Parking offsets apply to the visible body only. The only Python diff adds static paths in `server.py`.
- Detour, unreachable receiver, isolated depot, fuel infeasibility warning, vehicle switching, loading, unloading, return, mobile layout and optional-file failures were exercised. The offline check recorded zero external requests. It reached outbound playback even when models, finishes, landmarks, buildings and satellite imagery were blocked.
- At 1366 × 768 on this machine the two-second Follow check measured 60.5 FPS, 34 overview draw calls and zero additional frames over 700 ms idle. The previous pass measured 60.2 FPS and 32 draws. These short samples do not predict speed on a school computer.
- Live loads the requested fleet categories, skips the warehouse for a mapped depot, shares geometry and texture maps across vehicles and caps the detailed palm layer at eight instances in one draw. Embedded color maps are reduced to 1024 pixels and normal and packed maps to 512 before GPU upload. Decoding still briefly uses memory for the original images. Large fleets and slower integrated graphics can reduce frame rate.
- The GIS uses the existing 71,722-byte footprint extract. It loads no GLBs or GLTFLoader. The existing 30 m elevation grid limits the precision of wheel contact and foundations.

To repeat the Chrome checks, start `python server.py`, set `RELIEFSIM_REVIEW_OUT` to a separate scratch folder for each run and use `node tools/browser_review.mjs` with `--facilities`, `--twin`, `--dem`, `--gis`, `--orientation` or `--navigation`. For a comparison set `RELIEFSIM_TWIN_BASELINE` to the path of the previous run's `twin.json`. Run `python -B -m unittest discover` and `node --test test_geo.mjs test_local_models.mjs test_places.mjs test_playback.mjs test_terrain.mjs` for the local test suites.
