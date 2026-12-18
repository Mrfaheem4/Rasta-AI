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
- World, route, scenario and game modules produce the cost-map, search and rival results. CSP writes solver comparisons, Risk writes trip data and route costs, and BN writes model and sampling results. Fleet writes seeded round-robin day results. The configuration comparison records the C0, C1 and C2 outcomes and paired differences where both days complete. The dispatcher evaluation is described under LLM dispatcher; real-model results are pending.
- Figures are written as PNG under each run directory's `figures/` subdirectory.
- The city map for the frontend is built by `world.CityMap.buildCityMap()` from `data/osm/raw.json` (not committed).

## LLM dispatcher

The dispatcher evaluation runs 73 tagged requests (20 OEL, 13 project, 40 teacher prompts from `prompts.md`) through prompt, model, parser, validator and tools, then logs every failure. Three backends share one pipeline:

- `fake`: scripted replies with deliberate mistakes (wrong tool, invented argument, malformed JSON, unrefused trap). Needs no model; use it to check the harness.
- `direct`: always emits the expected calls. It is the harness ceiling and should pass every case.
- `qwen`: the local Qwen3.5-2B model on CPU, greedy decoding, thinking disabled.

```
python -m experiments.LlmExperiments --backend fake --retry
python RunAll.py --quick --llm-fake        # full runner, dispatcher on the fake backend
python -m pytest
```

To run the real model, install the optional packages and the weights once. On a CPU-only machine install the CPU build of torch first:
```
python -m pip install torch --index-url https://download.pytorch.org/whl/cpu
python -m pip install -r requirements-llm.txt
hf download Qwen/Qwen3.5-2B --local-dir models/Qwen3.5-2B
python -m llm.Model                        # one test generation
python -m experiments.LlmExperiments --backend qwen --quick
python -m experiments.LlmExperiments --backend qwen --retry
python -m experiments.LlmExperiments --backend qwen --weight-edit
```
- Options: `--requests all|oel|project|teacher`, `--limit N`, `--retry` (one retry after a rejected reply), `--traps lenient|strict`, `--tools real|stub`.
- `RASTA_MODEL_DIR` points at another checkpoint directory, `RASTA_THREADS` sets the CPU threads and `RASTA_DTYPE` the weight dtype (for example `float32`).
- Outputs: `llm_summary.csv` (pass rate with Wilson 95% interval per suite, tool and category, failure counts and latency), `llm_failures.csv` (one row per bad attempt) and `llm_cases.csv`. The fake and direct backends write `_fake` and `_direct` files, so they never mix with model results.
- `--backend qwen` stops with a clear message when the packages or weights are missing. `RunAll.py` runs the model only when it is ready, and skips it otherwise.
- Real `query_risk` and risk-aware `plan_route` calls need `bn_runs.csv` from `python -m experiments.RiskExperiments`; without it they return marked stubs.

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

See [CONTRIBUTING.md](CONTRIBUTING.md) for code conventions.
