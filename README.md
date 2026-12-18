# Rasta-AI

an autonomous delivery agent under uncertainty and competition.

## Instance `9dc56812`
- 39 x 39 grid; terrain costs: road 3, grass 6, mud 7, ford 9
- Start (27, 14); 6 delivery stops
- Rival: blocker, search depth 6
- Slip probability 0.25
- Twists: rival steals parcels, teleport tunnels
- Third twist: **load-dependent slip**. Slip = 0.25 + 0.03 x parcels carried, capped at 0.40

## Setup
```
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

## Reproduce
```
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python RunAll.py --no-llm   # full workloads for the available non-LLM experiments
python RunAll.py --quick --no-llm
python RunAll.py --quick --no-llm --set riskLambda=2.5 --output-dir outputs/viva-risk
```
- Quick runs use two-stop route and scenario workloads, short rival episodes, 300 risk trips and three CSP seeds. They write to `outputs/quick/` by default. Use `--output-dir` to keep independent runs. Full outputs remain under `outputs/`.
- `--set FIELD=VALUE` accepts repeatable instance overrides. Quote collections in the shell. `run_instance.csv` records the fleet size, risk weight and disruption settings used.
- The runner writes per-module status and timing to `run_summary.csv` and audits the group stamp on generated CSVs and figures. Tables also print the stamp.
- World, route, scenario and game modules produce the cost-map, search and rival results. CSP writes solver comparisons, Risk writes trip data and route costs, and BN writes model and sampling results. Fleet writes seeded round-robin day results. The configuration comparison records the C0, C1 and C2 outcomes and paired differences where both days complete. Model evaluation is pending.
- Figures are written as PNG under each run directory's `figures/` subdirectory.
- The city map for the frontend is built by `world.CityMap.buildCityMap()` from `data/osm/raw.json` (not committed).

Run the API (FastAPI) for the frontend:
```
.venv\Scripts\python.exe -m uvicorn api.Server:app --port 8000
```

## Desktop app

The control tower UI is an Electron + React + TypeScript desktop app in `frontend/`. It starts the Python backend for you, so you only need the `.venv` from the setup above (or `python` on your PATH).

```
cd frontend
npm install
npm run dev
```

- On launch the app looks for a backend on port 8000. If one answers `/health`, it reuses it. Otherwise it runs `python -m uvicorn api.Server:app` from the repository root, using `.venv` when it exists, waits for `/health`, then opens the window. Quitting the app stops the backend it started.
- Overrides: `RASTA_API_PORT` (default 8000), `RASTA_PYTHON` (interpreter path), `RASTA_REPO` (repository folder, needed by a packaged build that is not inside the repository).
- `npm run dev` runs Electron with hot reload. `npm run typecheck` runs strict `tsc --noEmit` on the main, preload and renderer code. `npm run build` type-checks and builds into `frontend/out/`.
- `npm run package:linux` writes an AppImage to `frontend/release/`. Run `npm run package:win` on Windows for the NSIS installer (`npm run package` builds both, but the Windows target needs Windows or Wine). The package does not bundle Python: set `RASTA_REPO` or keep the AppImage inside the repository.
- Screens: Map & routes (search algorithm, heuristic, expanded cells), Schedule (CSP status, assignment grid, confirmed repair proposals), Risk (slot, stop, Bayesian evidence, heat map, plain vs risk-aware route), Fleet day (fleet-day and single-vehicle rival replays, normal or disrupted) and Dispatcher (direct tools or the local model, route drawing, confirmed reschedules). Every screen shows the group stamp.
- The renderer has no Node access: `contextIsolation` and the sandbox are on, and all API calls go through a two-method preload bridge to the main process.

### Risk panel

Generate the trip dataset from the repository root with `python -m experiments.RiskExperiments`. In the desktop app, open **Risk**, adjust the slot, and compare the plain and risk-aware route for all stops or one stop. The table scores both routes under both cost models.

### Fleet day

GET /day uses the strict CSP schedule and reports empty domains when it cannot schedule the day. GET /day?mode=roundRobin&seed=0 runs the baseline. It returns vehicle and rival positions, events, delivery outcomes and day metrics. POST /day/step accepts the same mode and seed together with a zero-based frame index. The baseline ignores delivery windows when dispatching and still counts outcomes against those windows. Vans carry unfinished loads into the next slot. Risk-aware routing can change paths while actual movement still consumes the original terrain cost. Add disrupted=true to replay the configured rush parcels, depot outage and breakdown. Run python -m experiments.FleetExperiments for stamped three-seed normal and disrupted results and the disruption log.

### Configuration comparison

Generate risk data before running `python -m experiments.ConfigExperiments`. The ten-seed run writes `config_days.csv`, `config_comparison.csv`, `config_pairs.csv` and a stamped comparison figure. `--quick` runs three seeds and adds a suffix to the outputs. The strict CSP configurations record infeasibility on the default parcel set.

## Layout
| Folder | Contents |
|---|---|
| `core/` | Config, member stamp, instance loading |
| `world/` | Grid, cost map, twists, delivery state |
| `algo/` | General search and game algorithms (BFS, UCS, DLS, IDS, Greedy, A*, Minimax, Alpha-Beta) |
| `game/` | Rival agent, reduced game, evaluation function |
| `llm/` | LLM dispatcher, tools, validation, weight edits |
| `api/` | FastAPI backend |
| `frontend/` | Electron + React + TypeScript desktop app |

See [CONTRIBUTING.md](CONTRIBUTING.md) for code conventions.
