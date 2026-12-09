# Ginatilan ReliefSim handoff

Session closed 25 November 2026, Manila time. Development resumes from `feature/python-vehicle-playback`. The last implementation commit is `2f286ab`; this handoff is the next commit on that branch. The private GitHub backup ref is `origin/feature/python-vehicle-playback`. The `main` baseline at backup was `eb2db1ce65e49b4b5e024fbdb5652a25901f9447`. [GitHub feature branch](https://github.com/Anghel-Grasya/ginatilan-reliefsim/tree/feature/python-vehicle-playback)

## Working features

- Three.js flat and offline terrain views with the original Ginatilan roads and 286 public OSM building footprints.
- Fixed synthetic scenarios with stable receiver IDs, road closures, and unmet demand for unreachable receivers.
- Python-driven vehicle playback from loading through unloading, delivery, return, and availability. Playback includes clock and speed controls, vehicle cameras, live logistics, and comparisons of variants with the same scenario inputs.
- Architecture, API, experiment, and team documentation. [Architecture audit](docs/ARCHITECTURE_AUDIT.md) · [API contracts](docs/API_CONTRACTS.md) · [Team implementation plan](TEAM_IMPLEMENTATION_PLAN.md)

## Run and verify

From the existing checkout in PowerShell:

```powershell
git switch feature/python-vehicle-playback
git pull --ff-only origin feature/python-vehicle-playback
git status --short --branch
git rev-parse HEAD origin/feature/python-vehicle-playback
.\run.ps1
```

Open `http://127.0.0.1:8000/?view=terrain` and load the connected demo. For a short run, set one truck, 100 starting packs and 100 packs of demand, then select **Run Python simulation** and **Start**. Restart any older Python instance on port 8000 before launching this branch. The launcher can use the installed QGIS Python if the Windows Store alias takes precedence. [Playback walkthrough](docs/MILESTONE_3_PLAYBACK.md)

The backup checks passed 38 Python tests and 11 JavaScript tests. To repeat them, use `python -m unittest discover -v` and `node --test test_geo.mjs test_terrain.mjs test_playback.mjs`. On the inspected PC, use `& 'C:/Program Files/QGIS 3.44.15/apps/Python312/python.exe' -m unittest discover -v` if `python` resolves to the Store alias. Node's `--experimental-test-isolation=none` option can be used if a sandbox blocks test subprocesses.

## Known limits

- The dashboard selects one fixed receiver per run. The API accepts multiple fixed receivers.
- Facilities, building heights, and logistics inputs remain illustrative. Terrain accuracy is unvalidated, and the long-session performance of the target laptop remains unmeasured.
- Trucks at the same modeled location can overlap, with color-coded vehicle badges for identification. Loading can occur simultaneously under the current model.
- The desktop dashboard needs responsive layout and mobile interaction review. Keep the Three.js canvas and its camera behavior during that work.

## Next priorities

1. Build a responsive layout and navigation for Dashboard, Simulation Setup, 3D GIS Map, Logistics Operations, Results and Comparison, and Dataset/Settings.
2. Improve the visual hierarchy while retaining the existing terrain and road rendering. Connect controls to the actual Python API and verify the setup-to-playback flow on desktop and mobile.
3. Review Regine's frontend, Keith's GIS, and Johann's experiment branches independently. Integrate accepted changes through review with the existing destination guard enabled.
