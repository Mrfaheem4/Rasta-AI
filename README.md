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
python -m venv .venv         # python3 on Linux and macOS
source .venv/bin/activate    # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

## Reproduce
```
python -m venv .venv         # python3 on Linux and macOS
source .venv/bin/activate    # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python RunAll.py --no-llm   # full workloads for the available non-LLM experiments
python RunAll.py --quick --no-llm
python RunAll.py --quick --no-llm --set riskLambda=2.5 --output-dir outputs/viva-risk
python RunAll.py --quick --no-llm --only risk bn --set riskLambda=2.5 --output-dir outputs/viva-risk
```
- `--only MODULE ...` runs just the named modules and any they need. Names: `world`, `route`, `scenario`, `game`, `csp`, `minconflicts`, `risk`, `bn`, `fleet`, `config`, `dispatchtool`, `llm`, `plots`. Use it for a live parameter change: `world route` for a stop or terrain cost, `risk bn` for λ.
- Quick runs use all six stops for routes, two-stop scenarios, short rival episodes, 300 risk trips and three CSP seeds at 20 and 47 parcels. They write to `outputs/quick/` by default. Use `--output-dir` to keep independent runs. Full outputs remain under `outputs/`.
- `--set FIELD=VALUE` accepts repeatable instance overrides. Quote collections in the shell. `run_instance.csv` records the fleet size, risk weight and disruption settings used.
- The runner writes per-module status and timing to `run_summary.csv` and audits the group stamp on generated CSVs and figures. Tables also print the stamp.
- World, route, scenario and game modules produce the cost-map, search and rival results. CSP writes solver comparisons, Risk writes trip data and route costs, and BN writes model and sampling results. Fleet writes seeded round-robin day results. The configuration comparison records the C0, C1 and C2 outcomes and paired differences where both days complete. The dispatcher evaluation is described under LLM dispatcher; real-model results are pending.
- Figures are written as PNG under each run directory's `figures/` subdirectory.
- The city map for the frontend is built by `world.CityMap.buildCityMap()` from `data/osm/raw.json` (not committed).

## LLM dispatcher

The dispatcher evaluation runs 73 tagged requests (20 OEL, 13 project, 40 teacher prompts from `prompts.md`) through prompt, model, parser, validator and tools, then logs every failure. The backends share one pipeline:

- `fake`: scripted replies with deliberate mistakes (wrong tool, invented argument, malformed JSON, unrefused trap). Needs no model; use it to check the harness.
- `direct`: always emits the expected calls. It is the harness ceiling and should pass every case.
- `qwen`: the local Qwen3.5-2B model through transformers on CPU, greedy decoding, thinking disabled. It takes 25 to 125 s per reply because transformers runs the linear-attention layers in plain PyTorch.
- `llama`: the same model as a quantised GGUF served by llama.cpp (`llama-server`), about 20 to 25 tokens per second on 6 CPU threads. This is the backend to use for results and the demo.
- `gemini`: Google Gemini over the internet, as an optional backup and comparison point. It needs an API key.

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
- llama.cpp route (no weights or GGUF files are committed): build llama.cpp, convert the checkpoint with `convert_hf_to_gguf.py`, quantise with `llama-quantize ... Q4_K_M`, then
```
export RASTA_LLAMA_SERVER=/path/to/llama.cpp/build/bin/llama-server RASTA_GGUF=/path/to/qwen3.5-2b-Q4_K_M.gguf RASTA_THREADS=6
python -m experiments.LlmExperiments --backend llama --retry --prompt v5 --budget 12 --ground --one-simulate --tag mine
```
  `--prompt v1..v6` picks the system prompt, `--budget S` stops new model calls after S seconds per request, `--ground` refuses integers the request never mentions and a simulation nobody asked for, `--one-simulate` refuses a second simulate call and any identical repeated call, `--grammar` constrains replies with a GBNF grammar, `--tag` names the output files, `--resume` continues from `outputs/llm_checkpoint*.jsonl`, `--cases a,b` runs a subset. `python -m experiments.LlmCompare a=file.jsonl b=file.jsonl` compares runs case by case.
- Gemini route: put the key in `GEMINI_API_KEY` for this terminal only (`read -s` keeps it out of the shell history), then run
```
read -rs GEMINI_API_KEY && export GEMINI_API_KEY
python -m experiments.LlmExperiments --backend gemini --retry --prompt v5 --budget 12 --resume
```
  These are the settings of the 53/73 local run. The 73 cases take about 130 to 150 requests, and never more than 219 without retries after a limit. `--rpm N` sets the requests per minute (default 8; your limits are listed in Google AI Studio) and `--gemini-model NAME` picks the model (default `gemini-3.5-flash-lite`). After a rate limit it waits and tries again. At the daily limit it stops, and the same command continues where it stopped. Waiting is not counted in the latency columns. Files are named after the model, for example `llm_summary_gemini_gemini-3.5-flash-lite.csv`.
- Outputs: `llm_summary.csv` (pass rate with Wilson 95% interval per suite, tool and category, failure counts and latency), `llm_failures.csv` (one row per bad attempt) and `llm_cases.csv`. The fake and direct backends write `_fake` and `_direct` files, so they never mix with model results.
- `--backend qwen` stops with a clear message when the packages or weights are missing. `RunAll.py` runs the model only when it is ready, and skips it otherwise.
- Real `query_risk` and risk-aware `plan_route` calls need `bn_runs.csv` from `python -m experiments.RiskExperiments`; without it they return marked stubs.

The Dispatcher screen uses the pruned model through llama.cpp when these two files exist (`models/` is not in git; links work too), and needs no torch:

- `models/qwen3.5-2b-vocab-Q4_K_M.gguf`: the model, built as described in `prune/README.md`
- `models/llama-server`: the llama.cpp server program

`RASTA_GGUF` and `RASTA_LLAMA_SERVER` point at other copies. Without them the screen falls back to the original weights, which are slower. The model starts loading when the Dispatcher screen opens. A simulation runs only if the request asks for one, and only once per request.

### Gemini on the Dispatcher screen

The local model is the main mode. Gemini is a third choice next to it:

1. Open **Dispatcher** and press **Set up provider** (or choose **Gemini** with no key saved).
2. Paste a key from [Google AI Studio](https://aistudio.google.com/apikey) and press **Test and save**. This makes one small request. The model list then shows the Gemini models the key can use.
3. Choose **Gemini**, type a request and send it. The tool call, checks, result and **Confirm repair proposal** work as with the local model.

- Every answer shows the mode and model that produced it. A wrong key, no internet, a rate limit or a timeout gives a message, and the app never switches modes by itself.
- Google receives the system prompt, the request and the tool results. The group stamp, member names and CMS IDs are removed first. On the free tier Google may use this data to improve its products.
- The key is encrypted with the system keyring (Electron `safeStorage`) in the app's user-data folder. Without a keyring it is kept only until the app closes, and the setup window says so. The backend holds it in memory, accepts it only from this machine and never returns it.

Run the API (FastAPI) for the frontend:
```
python -m uvicorn api.Server:app --port 8000
```

## Desktop app

The control tower UI is an Electron + React + TypeScript desktop app in `frontend/`. It starts the Python backend for you, so you only need the `.venv` from the setup above (or `python` on your PATH).

On Linux, run this from the repository root. The first run installs what is missing; later runs just open the app:

```
./run
```

On Windows, or to work on the UI with hot reload:

```
cd frontend
npm install
npm run dev
```

- On launch the app looks for a backend on port 8000. If one answers `/health`, it reuses it. Otherwise it runs `python -m uvicorn api.Server:app` from the repository root, using `.venv` when it exists, waits for `/health`, then opens the window. Quitting the app stops the backend it started.
- Overrides: `RASTA_API_PORT` (default 8000), `RASTA_PYTHON` (interpreter path), `RASTA_REPO` (repository folder, needed by a packaged build that is not inside the repository).
- `npm run dev` runs Electron with hot reload. `npm run typecheck` runs strict `tsc --noEmit` on the main, preload and renderer code. `npm run build` type-checks and builds into `frontend/out/`.
- `npm run package:linux` writes an AppImage to `frontend/release/`. Run `npm run package:win` on Windows for the NSIS installer (`npm run package` builds both, but the Windows target needs Windows or Wine). The package does not bundle Python: set `RASTA_REPO` or keep the AppImage inside the repository.
- Screens: Map & routes (search algorithm, heuristic, expanded cells), Schedule (CSP status, assignment grid, confirmed repair proposals), Risk (slot, stop, Bayesian evidence, heat map, plain vs risk-aware route), Fleet day (fleet-day and single-vehicle rival replays, normal or disrupted), Dispatcher (direct tools, the local model or Gemini, route drawing, confirmed reschedules) and Parameters (change terrain costs, stops, slip, λ, fleet settings and disruptions live, or reset them). Every screen shows the group stamp.
- The renderer has no Node access: `contextIsolation` and the sandbox are on, and all API calls go through a small preload bridge to the main process. A Gemini key can be sent in through it, but not read back.

### Risk panel

Generate the trip dataset from the repository root with `python -m experiments.RiskExperiments`. In the desktop app, open **Risk**, adjust the slot, and compare the plain and risk-aware route for all stops or one stop. The table scores both routes under both cost models.

### Fleet day

GET /day uses the CSP schedule. When no fully on-time plan exists, some parcels are planned late (`late`, `strictStatus`). GET /day?mode=roundRobin&seed=0 runs the baseline, and mode=riskAware drives the CSP schedule on risk-adjusted costs (C2, needs the risk data). It returns vehicle and rival positions, events, delivery outcomes and day metrics. POST /day/step accepts the same mode and seed together with a zero-based frame index. The baseline ignores delivery windows when dispatching and still counts outcomes against those windows. Vans carry unfinished loads into the next slot. Risk-aware routing can change paths while actual movement still consumes the original terrain cost. Add disrupted=true to replay the configured rush parcels, depot outage and breakdown. Run python -m experiments.FleetExperiments for stamped three-seed normal and disrupted results and the disruption log.

### Configuration comparison

Generate risk data before running `python -m experiments.ConfigExperiments`. The ten-seed run writes `config_days.csv`, `config_comparison.csv`, `config_pairs.csv` and a stamped comparison figure. `--quick` runs three seeds and adds a suffix to the outputs. When no fully on-time plan exists, the CSP configurations plan some parcels late.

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
