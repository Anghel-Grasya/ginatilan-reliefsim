# Proposed review

Title: Add offline terrain and OSM footprint POC with GIS technology evaluation

The current Three.js map places geographically referenced roads on flat ground.
This change adds an opt-in terrain view with a bounded public DEM and OSM
footprint snapshot, preserves the flat view, and keeps every Python node/edge ID,
API, route distance and simulation result unchanged. It batches geometry and
renders on demand for modest laptop resource use. No billing, account creation,
package installation, publication or push is required.

Review `docs/TECHNOLOGY_EVALUATION.md` for the four-option decision, source links,
tradeoffs, schedule and screenshot comparison. `assets/gis/ATTRIBUTION.md` records
data terms and limitations. Buildings have assumed heights; terrain accuracy and
vertical datum are not independently validated. Model limitations remain unchanged.

Validation: 21 Python tests (17 pre-existing), 6 JS tests (3 pre-existing), Node
syntax checks, diff whitespace check and installed-Chrome browser comparison.
Both views produce the 14.28 km demo route and 500 packs / 6 trips. Browser evidence
records native mouse selection, closures/reopen, camera controls, local-only
resources and zero idle frames. Sustained target-laptop performance is still a
manual acceptance check; no FPS or total RAM claim is made.

Branch: `feature/real-terrain-evaluation`. Changes prepared locally for review;
no push to main or any remote, and no PR publication performed.
