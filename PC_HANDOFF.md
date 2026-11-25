# Ginatilan ReliefSim — personal PC / school PC handoff

Repository URL: <https://github.com/Anghel-Grasya/ginatilan-reliefsim>

Exact Git remote URL: `https://github.com/Anghel-Grasya/ginatilan-reliefsim.git`

Required repository name: `ginatilan-reliefsim`. Required visibility: **Private**.
Branch: `main`. Authenticated GitHub API verification on 25 November 2026 confirmed
the owner/name, `private: true`, private visibility, and push permission for
`Anghel-Grasya`. The new repository had no branch/tag history before the first
push. GitHub CLI was unavailable; existing Git Credential Manager authentication
was used instead. No software was installed.

## Required software

- Git for Windows, or Git on the school's operating system.
- CPython **3.11 or newer**. The project was tested with **Python 3.14**.
- A current Chrome or Edge browser with WebGL2 enabled.
- VS Code is optional. Node.js is optional and only needed for JavaScript tests.
- Access to the private repository through the authorized GitHub account. Use the
  school's approved sign-in method; never store a token or password in this folder.

No `pip install`, `npm install` or frontend build is required. Python uses its
standard library. Three.js 0.170.0 and OrbitControls are included under `vendor/`
with their MIT license. The public GIS files are included in the repository.

## First clone on the school PC

Use a separate folder, outside BMIS, Kompra or any other Git working tree.

```powershell
git clone --branch main https://github.com/Anghel-Grasya/ginatilan-reliefsim.git Ginatilan_ReliefSim_Python_System
cd Ginatilan_ReliefSim_Python_System
git config --local core.hooksPath .githooks
git rev-parse --show-toplevel
git remote -v
git status
```

Both fetch and push URLs must equal the verified `ginatilan-reliefsim` URL. Stop
if you see BMIS, Kompra, an unexpected owner/repository, or an unexpected root.
Cloning requires internet and access to the private repository. Do not copy an
unrelated project's `.git` directory into this folder.

The project includes `.githooks/pre-push`. The local `core.hooksPath` setting above
enables it on each PC; Git does not copy this local setting when cloning. The
guard rejects any push destination other than the exact HTTPS remote URL above,
including BMIS and Kompra. Keep the guard enabled; do not use `--no-verify`.

## Start the simulation

```powershell
python --version
python server.py
```

If Windows uses the Python launcher, use `py -3 server.py`. If Python is not on
PATH, use its installed executable directly, or `./run.ps1` when local script
execution is already permitted. The launcher searches common Windows Python
locations and does not install anything.

Open <http://127.0.0.1:8000> in Chrome or Edge. Click **Load connected GIS demo**,
then try **Top-down**, **Isometric 3D**, route selections and **Run Python
simulation**. Do not open `index.html` directly; it needs the Python server.
Stop the server with **Ctrl+C** in its terminal.

The simulation runs offline after cloning. Internet is needed for GitHub
authentication, clone, pull and push, and for any initial software downloads.
No CDN connection is required by the frontend.

## Before working on either PC

```powershell
git rev-parse --show-toplevel
git remote -v
git branch --show-current
git status
$expectedRemote = 'https://github.com/Anghel-Grasya/ginatilan-reliefsim.git'
if ((git remote get-url origin) -ne $expectedRemote -or (git remote get-url --push origin) -ne $expectedRemote) { throw 'Unexpected repository; stop.' }
# Update the local main baseline from the verified remote, then create or switch to a feature branch for work.
git switch main
if ($LASTEXITCODE -ne 0) { throw 'Resolve the branch switch before pulling.' }
git pull --ff-only origin main
```

Commit or otherwise preserve local work before pulling. If Git reports divergent
history or conflicts, stop and resolve them deliberately; do not force-push or
discard the other PC's changes. Pull before working to avoid editing stale files.

## After working

```powershell
python -m unittest -v
# Optional, if Node.js is installed:
node --test test_geo.mjs

git status
git diff
# Stage the actual source/data/documentation files you intend to share:
git add -- path/to/changed-file
git diff --cached --name-status
git diff --cached
git commit -m "Describe the change"
git remote -v
$expectedRemote = 'https://github.com/Anghel-Grasya/ginatilan-reliefsim.git'
if ((git remote get-url origin) -ne $expectedRemote -or (git remote get-url --push origin) -ne $expectedRemote) { throw 'Unexpected repository; stop.' }
# Continue only from your feature branch and with both URLs verified.
if ((git branch --show-current) -in @('main', '')) { throw 'Switch to your feature branch before pushing.' }
git push -u origin HEAD
```

Replace `path/to/changed-file` with real project files; repeat `git add` for each
intended change. Review staged files for credentials, private data and generated
artifacts before committing. `.gitignore` excludes Python caches, virtual
environments, `.env` secrets, editor settings, test caches and logs.
Open a pull request from the feature branch for review. See [team ownership and
integration checkpoints](TEAM_IMPLEMENTATION_PLAN.md).
`.env.example` is permitted only if it contains placeholders rather than secrets.
Do not force-add ignored files. Keep source, tests, documentation, vendored license
and required public GIS files.

## Data and research limits

The supplied roads and boundary remain unchanged. Facility markers, supplies,
fleet and demand are illustrative; no confirmed LGU records or elevation are
included. See `AUDIT.md` and `MILESTONE_2.md` for verification and limitations.
Browser/GPU rendering still requires local visual verification.

The first existing local commit included seven generated Python cache files.
Removing them from the current index preserves the local files and existing
history; they remain in that earlier commit. No history rewrite is performed.
