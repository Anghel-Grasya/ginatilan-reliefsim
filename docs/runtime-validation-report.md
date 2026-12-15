# Runtime Validation Report

**Generated**: 2026-12-15T03:16:30Z  
**Target**: `C:\Users\keithdoniel.cardente\ginatilan-reliefsim\ginatilan-reliefsim`

## Summary

| Step | Status | Exit code | Details |
|---|---|---:|---|
| Startup | PASS | 0 | `python server.py`; `GET http://127.0.0.1:8000/` returned HTTP 200. Temporary server was stopped afterward. |
| Python tests | PASS | 0 | `python -m unittest discover -v`: 75 passed, 0 failed, 1 skipped. |
| Python compilation | PASS | 0 | `py_compile` passed for the server, simulation/terrain modules, and focused test modules. |
| Browser validation | PASS | 0 | Integrated Playwright checked a payload-aware API run and rendered Results metrics, including outbound/empty-return trip consistency. Earlier browser checks also covered Live Simulation, Dashboard, and GIS street/satellite modes. |
| Diff whitespace | PASS | 0 | `git diff --check` passed. |

**Overall**: PASS

## Environment

- Docker: UNAVAILABLE — `docker` command not found. The application uses no Docker-managed database or other external infrastructure for these checks.
- Node.js: UNAVAILABLE — `node` command not found. Standalone `node --check` was therefore unavailable; exercised frontend scripts loaded and ran in the integrated browser.
- Browser: Integrated Playwright browser available; no external browser installation was needed.
- Port 8000: Temporary server stopped after validation; port was confirmed free.

## Browser Evidence

Posted a one-trip simulation to `/api/simulate` with 70 relief packs at 12.5 kg each (875 kg total) and followed the saved run into Results. The page displayed:

- Loaded outbound average speed: 21.3 km/h; empty return average speed: 31.7 km/h.
- Outbound fuel: 3.20 L; return fuel: 1.52 L; total fuel: 4.72 L.
- Results trip row matched the same trip metrics and timeline events; the return event showed 0.0 kg cargo.
- The API total-fuel value equaled outbound plus return fuel exactly.

Earlier browser checks also covered vehicle setup, Live 3D playback, Dashboard metrics, and GIS street/satellite switching.

## Issues and Gaps

- One optional LGU-kit test was skipped because the local kit is not present in this checkout.
- Standalone JavaScript CLI syntax checking was unavailable because Node.js is not installed. Runtime loading and exercised flows were verified in the integrated browser.
- No Docker-backed infrastructure tests were needed for this application.
