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
python RunAll.py            # every experiment and figure (add --quick for a shorter run)
```
- Tables are printed with the group stamp and written as CSV to `outputs/`.
- Figures are written as PNG to `outputs/figures/`.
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
