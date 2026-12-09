# Ginatilan ReliefSim instructor demo

9 December 2026 · 13:00 · UTC+8

## Start the demo

Use Python 3.11 or newer and a current Chrome or Edge with WebGL2. Three.js,
the roads, elevation grid, Sentinel-2 imagery and OSM footprints are bundled. Running the application requires no
Python packages, npm install, API keys or online map services.

From the clone directory containing `server.py`, run:

```text
python server.py
```

On Windows, the PowerShell launcher can locate an installed Python when it is
absent from PATH. From the same directory, run:

```powershell
git branch --show-current
git remote get-url origin
powershell -NoProfile -ExecutionPolicy Bypass -File .\run.ps1
```

Open the [integrated Dashboard](http://127.0.0.1:8000/) from `Anghel-Grasya/ginatilan-reliefsim`. The [standalone 3D viewer](http://127.0.0.1:8000/index.html) and the [Odette reference](http://127.0.0.1:8000/index.html?scenario=odette) remain available. The reference needs the authorized local kit. Use Ctrl+C to stop a foreground server. Restart the server after switching branches so it loads the updated asset allowlist.

In the standalone viewer, click **Run connected demo** above the map. It asks Python for the route and event timeline, starts playback and follows the lead truck. To stage the run manually, click **Load connected GIS demo**, **Run Python simulation**, and **Start**. The latest Python event appears above the map and in the event log. The lead or followed vehicle displays its phase and pack count in the scene.

**3D Simulation**, **Satellite Terrain** and **Road Network** change layers without resetting the run. **Town centre** shows OSM footprints. **Reset view** returns to the default camera for the active map mode. **Flat fallback** opens the 1 km grid at `/?view=flat`.

In **Block / reopen road** mode, select a road. Red barricades mark hypothetical closures. Python calculates the green detour or reports the receiver unreachable. After a closure change, click **Run Python simulation** and **Start** to use the new timeline.

### Integrated GIS planning

Open the [Dashboard](http://127.0.0.1:8000/) and choose **Simulation Setup**,
then **GIS Road Network**. In **2D Road Network**, click **Choose depot** and
select one or more road points. The first candidate is active for the run.
Additional candidates stay available in **Dispatch depots**. Choose **Set active**
to recalculate from an alternative. Python uses the active depot and the stock
set in Simulation Setup. Use **Add receiver** to select several road points and
enter each site's assumed packs. Give planning locations recognizable names in
the right-hand panel.

Use **Block / reopen road** to mark hypothetical closures. Python draws
available paths in green and reports unreachable receivers. **3D Terrain**
shows the same plan over the bundled DEM and imagery. Try **Side View** to
see the terrain relief, **Isometric** for a tilted overview, and **Top View**
to look down. Left-drag to orbit, right-drag to pan and scroll to zoom. Switch
back to **2D Map** or **2D Satellite** to edit locations or closures. Review
the Route Summary and choose **Run Python and open Live 3D** to open the
separate playback page. Press **Start** and open
**Results** for matching receiver totals and events. After a second run,
**Scenario Comparison** shows both Python outcomes for the current tab.

With an authorized local kit, the GIS reference panel can display the vetted
2022 candidates returned by the existing Odette API. Those markers are for
inspection. The fixed Odette reference uses its own scenario and assumptions.

### Local Odette inputs

With data-owner permission, copy these files from the LGU kit into the ignored
`data/lgu_private/` folder or keep them in `Ginatilan_LGU_Integration_Kit/` at
the clone root:

- `affected_population_odette_2021.csv`
- `evacuation_centers_ginatilan_2022.csv`
- `scenario_candidate_odette_2021.json`

For a kit stored elsewhere, set the `RELIEFSIM_LGU_DIR` environment variable to
its full folder path before starting. In PowerShell, use
`$env:RELIEFSIM_LGU_DIR = 'C:\path\to\kit'`. Keep the original
`DATA_PROVENANCE_AND_LIMITATIONS.md` with the kit. The audit workbook and
checklist are reference material. Keep the kit and exported results local.

A clean clone can run the packaged [illustrative GIS sandbox](http://127.0.0.1:8000/).
Open it and choose **Run connected demo**.
The Odette and closure modes show setup instructions while the local kit is
absent.

## Live walkthrough · 3–5 minutes

1. **0:00–0:45 · Sources.** On the Odette reference, show **Data Provenance**. Point to the recorded 2021 affected families and the 2022 candidate facility list. Expand **Facility source quality** to show the missing chapel coordinates and the two source name/address mismatches.
2. **0:45–1:15 · Road network.** Show the provisional depot and four candidate receivers on the terrain map. Read one snap distance and component from **Road connections**. Explain that 161 GIS road features form six components. The model places vehicles at accepted graph nodes and traverses graph links.
3. **1:15–2:15 · Python and 3D.** Enable the packs-per-affected-family assumption and click **Compare strategies in Python**. Above the map, select a vehicle, choose **5×** or **10×**, click **Follow vehicle**, and press **Start**. Follow the Python loading, departure, unloading, return and availability events. At 1× one real second represents one simulated minute.
4. **2:15–3:15 · Strategy comparison.** Read delivered and unmet packs, trips, round-trip distance and final unloading time. Switch the playback policy to compare the barangay allocations with the same stock, fleet, network and demand. Download **Results CSV** for both policies or **Event log CSV** for the selected policy.
5. **3:15–4:15 · Closure.** Select **Hypothetical road closure** and run the pair again. Point to the closed link on the map and compare reachability and unmet demand. For a quick snap-limit check, enter **1 m**, observe the warnings and restore **100 m**.

## Instructor Q&A

**What is simulated?** Python models requests, shared warehouse stock, truck capacity, loaded travel, unloading, return and vehicle availability. Demand follows an explicit packs-per-family rule for four candidate barangays. Speeds and service rates come from the illustrative scenario. The closure case removes one modeled link on a candidate path. Python selects a link whose removal disconnects a candidate when available, otherwise it tries a link on the route for a detour. Event times are elapsed simulation minutes.

Nearest-first chooses the shortest available depot route. Highest-unmet-need-first chooses the largest outstanding demand after subtracting packs already reserved for that site.

**What is real?** The LGU-supplied DROMIC reports provide the 2021 impact counts, and the LGU facility inventory supplies the 2022 candidate locations. The roads are the bundled OSM-attributed GIS snapshot. The default terrain view uses public Mapzen elevation at 1×, the ESA WorldCover 2021 Sentinel-2 crop and 286 OSM footprints. All building heights in the snapshot are illustrative. Tree models are scenery. Facility use during Odette and historical dispatch details remain unverified.

**What is validated?** The loader checks record counts, DROMIC totals, coordinate fields and year consistency. Network checks cover snap thresholds, connected components and paths under closures. Tests cover reproducibility, pack conservation and vehicle event ordering. These checks validate the model's inputs and behavior. Field accuracy, road access, terrain accuracy and actual deliveries still require independent evidence.

## Verify and switch branches

```text
python -m unittest discover -v
node --test test_geo.mjs test_terrain.mjs test_playback.mjs
git status --short --branch
```

Use Node.js 22 or newer for the JavaScript and optional browser checks. If the
local test sandbox blocks subprocesses, Node 24 supports
`node --test --experimental-test-isolation=none test_geo.mjs test_terrain.mjs test_playback.mjs`.
With the server running and the kit available, run
`node tools/browser_review.mjs --lgu` with installed Chrome to check the
instructor flow. The script writes a screenshot and the CSVs to its temporary
Chrome profile.

With uncommitted integration changes, save them before switching. Git excludes the ignored local kit from this stash. Keep the stash until the work has been restored and checked.

```powershell
git stash push --include-untracked -m 'ReliefSim Dec 9 integration'
git switch main
```

To resume, use `git switch feature/lgu-integration-dec9`, run `git stash list` and apply the matching entry (for example, `git stash apply 'stash@{0}'` if it is at the top). If the tree is already clean because the code is saved in a commit, `git switch main` is sufficient.
