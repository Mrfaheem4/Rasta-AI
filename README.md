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
- World, route, scenario and game modules produce the cost-map, search and rival results. CSP writes solver comparisons, Risk writes trip data and route costs, and BN writes model and sampling results. Fleet-day, configuration comparison and model evaluation coverage depend on the corresponding modules being integrated.
- Figures are written as PNG under each run directory's `figures/` subdirectory.
- The city map for the frontend is built by `world.CityMap.buildCityMap()` from `data/osm/raw.json` (not committed).

Run the API (FastAPI) for the frontend:
```
.venv\Scripts\python.exe -m uvicorn api.Server:app --port 8000
```

## Dashboard

With the API running on port 8000, start the React dashboard in a second terminal.

```powershell
cd frontend
npm install
npm run dev
```

Open the URL printed by Vite. Select **Plan A* route** to draw the route and show its cost and expanded nodes. The grid uses the generated instance and its group stamp. Run `npm run build` from `frontend/` to check the production build.

### Risk panel

Generate the trip dataset from the repository root with `python -m experiments.RiskExperiments`. In the dashboard, open **Risk**, adjust the slot, and compare the plain and risk-aware route for all stops or one stop. The table scores both routes under both cost models. Set `RASTA_API_URL` before starting Vite if the API runs on a different local port.

## Layout
| Folder | Contents |
|---|---|
| `core/` | Config, member stamp, instance loading |
| `world/` | Grid, cost map, twists, delivery state |
| `algo/` | General search and game algorithms (BFS, UCS, DLS, IDS, Greedy, A*, Minimax, Alpha-Beta) |
| `game/` | Rival agent, reduced game, evaluation function |
| `llm/` | LLM dispatcher, tools, validation, weight edits |
| `api/` | FastAPI backend |

See [CONTRIBUTING.md](CONTRIBUTING.md) for code conventions.
