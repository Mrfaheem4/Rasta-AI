# Rasta-AI: Project Context

Living summary of the project. Every PR updates this file.

**Group:** Faheem Ahmed Khan (534662) | Abdullah Waleed Ahmed (509666) | Syed Ehtisham Haider Bukhari (511754) | M Rehan Haider (508160)

## 1. What we are building
CS-370 Open Ended Lab: an autonomous delivery agent on a grid city. It has to cope with uncertain movement (slip) and with a competing rival. The parts are:
- from-scratch search (BFS, UCS, DLS, IDS, Greedy, A*)
- game search (Minimax, Alpha-Beta)
- an LLM dispatcher using a local Qwen3.5-2B, edited with weight-space programming
- a FastAPI backend and an Electron + React + TypeScript desktop app (the control tower UI)

## 2. Our instance `9dc56812` (regenerated from the CMS IDs)
| Item | Value |
|---|---|
| Grid | 39 x 39, obstacle density 0.169 |
| Terrain entry cost | road 3, grass 6, mud 7, ford 9 |
| Depot (start) | (27, 14) |
| Stops 1..6 | (20,18), (6,6), (5,18), (32,34), (13,32), (4,33) |
| Rival | blocker, search depth 6 |
| Slip | 0.25 base |
| Assigned twists | rival steals parcels, teleport tunnels |
| Our third twist | load-dependent slip |

### Twist rules as implemented
- **Teleport tunnels:** 3 symmetric pairs, seeded from the instance id: (0,0)-(16,15), (28,11)-(29,38), (34,6)-(38,4). A teleport costs 2.
- **Rival steals parcels:** when the rival is adjacent (Manhattan distance 1 or less), it steals the lowest carried parcel. Stealing has a 10-step cooldown. A stolen parcel goes back to the depot, and entering the depot reloads every undelivered parcel.
- **Load-dependent slip (ours):** p(slip) = min(0.25 + 0.03 x carried, 0.40). A slipped move goes to a random other legal 4-way move. Teleport and stay never slip.
- **No camping (simulator only):** the rival may not stay two turns in a row.
- **Half-speed blocker (simulator only):** the rival moves only on every 2nd turn (`rivalEvery = 2`). The game model still assumes a full-speed rival, which is deliberately pessimistic.

### Project extension (`python oel_instance.py --project <4 CMS IDs>`)
The semester project ("Smart City Delivery Control Tower") adds the values below. They come from a different slice of the same hash, so the OEL instance above does not change. `core/Instance` exposes them as `Instance.project`.

| Item | Value |
|---|---|
| Fleet | 5 vehicles, capacity 7 |
| Vehicle capabilities | V0 fragile, V1 cold_chain, V2 fragile, V3 fragile, V4 cold_chain (all standard) |
| Special parcel classes | cold_chain, fragile |
| Parcels per day / stress test | 47 / 128 |
| Horizon | 10 slots, time-window width 2 slots |
| Charging bays | 2 |
| Extra Bayesian-network causes | public_event, sensor_outage |
| Risk λ | 1.51 |
| Disruptions | slot 2 rush_parcel (4 parcels), slot 6 depot_outage (1 slot), slot 7 vehicle_breakdown (vehicle 4) |

## 3. Search state
s = (x, D, C), where:
- x is the cell
- D is the bitmask of delivered stops
- C is the bitmask of carried parcels

A parcel is delivered only if it is carried. The goal is reached when D covers all stops. About 81k states are reachable.

## 4. Our heuristic: `tunnelMst`

### 4.1 Definition
Notation:
- S is the set of stops and P = S \ D is the set of pending stops.
- `dep` is the depot.
- d(u, v) is the **exact** cheapest cost from cell u to cell v in the real move graph: 4-way moves that cost the entered cell's terrain, plus teleport edges that cost 2.

Each d(., n) is precomputed for every target n (6 stops and the depot) by one exhaustive uniform-cost search over the **reversed** graph (`ReverseGrid` + `costField`). That is 7 searches over 1,521 cells, done once per instance.

d is asymmetric, because a move costs the entered cell, so for pairs of targets we take

  w(i, j) = min( d(n_i, n_j), d(n_j, n_i) )

The nodes that must still be visited are

  N(s) = P ∪ {dep}   if some pending parcel is not carried (P \ C ≠ ∅)
  N(s) = P           otherwise

and the heuristic is

  **h(s) = min over n ∈ N(s) of d(x, n)  +  MST_w( N(s) )**,   with h(goal) = 0,

where MST_w is the weight of a minimum spanning tree over N(s) under w. It is computed with Prim's algorithm. There are at most 2^7 distinct node sets, so each one is cached once.

### 4.2 Why it is admissible (h ≤ h*)
1. Any feasible completion from s must visit every node in N(s). Each pending stop must be entered to deliver it. If a pending parcel is not carried, the depot must be entered before that stop.
2. Let n_1, ..., n_k be the order in which the optimal completion first visits those nodes. Its cost is at least d(x, n_1) + Σ d(n_i, n_{i+1}), because each leg is a walk between those cells and d is the exact minimum. All edge costs are non-negative.
3. d(x, n_1) ≥ min_n d(x, n), and each d(n_i, n_{i+1}) ≥ w(n_i, n_{i+1}).
4. The legs n_1 → n_2 → ... → n_k form a Hamiltonian path over N(s). A Hamiltonian path is a spanning tree, so its weight is at least MST_w(N(s)).
5. Combining these, h*(s) ≥ min_n d(x, n) + MST_w(N(s)) = h(s). ∎

The two terms are what make it tight:
- the exact tunnel-aware distance, instead of Manhattan
- the MST lower bound on the remaining tour, instead of "nearest stop only"

### 4.3 Consistency (h(s) ≤ c(s, s') + h(s'))
We checked this **empirically on every reachable state and every edge**: 81,472 states and 267,776 edges, with **0 violations**. We do not claim a general proof.

### 4.4 Results (A*, full 6-stop problem, optimal cost 463)
| Heuristic | Nodes expanded | Admissible? | Consistency violations |
|---|---|---|---|
| UCS (h = 0) | 65,664 | yes | 0 |
| Manhattan x min cost, nearest stop (baseline 1) | 50,147 | **no**: 417 / 7,656 exact checks overestimate | 188 |
| Manhattan x min cost, farthest stop (baseline 2) | 29,574 | **no**: 417 / 7,656 | 189 |
| exactNearest (ablation: no MST term) | 42,326 | yes | 0 |
| **tunnelMst (ours)** | **210** | **yes**: 0 / 7,656 | **0** |

- **Why the textbook baselines break here:** the tunnels make them inadmissible. At endpoint (0,0), Manhattan estimates h = 114 to reach stop (20,18), but the true cost h* is 37, because a cost-2 teleport skips most of the distance.
- **Ablation:** removing the MST term costs 200 times more node expansions, so most of the strength comes from the MST.
- **Inadmissible variant:** weighted A* (w ≥ 1.5) returns 474 instead of 463, a 2.4% worse plan, with about 40% fewer expansions.

The OEL scenario study compares the official instance and 30 seeded start-and-stop samples. The six-stop and three-stop runs use the same start and share the first three stops. BFS minimizes the number of actions on this graph. Since terrain and tunnel actions have different costs, its route cost can exceed the UCS optimum.

The scenario runner caps BFS at 250,000 expanded nodes or six seconds, and DLS and IDS at 25,000 nodes or two seconds. Both depth-based methods also use depth 200. The stamped per-run CSVs retain each cutoff reason. Summary node counts, peak memory and elapsed times include unfinished searches. Cost means use only routes found, and the optimal percentage uses all attempts. See `scenarios_summary.csv`, `scenarios_summary_reduced.csv`, and `figures/scenarios_nodes.png`.

In the full Windows run, BFS cost **525** on the official instance versus **463** from UCS. BFS found routes in 28 of 30 six-stop scenarios and all 30 three-stop scenarios. DLS found no six-stop routes and two three-stop routes before the cutoffs. IDS reached a cutoff in all 60 cases. These counts describe the fixed node and time limits on that run. A* with `tunnelMst` matched UCS on all 60 scenarios. It expanded 451 nodes on average for six stops, compared with 53,588 for UCS. The full study and ablations took 18 minutes 34 seconds on the Windows test machine.

The report figure `routes_comparison.png` maps the official six-stop routes on the same terrain scale. A* with `tunnelMst` cost 463, Greedy cost 513, and BFS cost 525.

The memory study in `ids_vs_astar.csv` and `figures/ids_vs_astar.png` stops each search when it crosses its stored-node or Python allocation limit. The A* node count includes queued records and retained states. The IDS count follows the current path, with Python tracing measuring allocations such as recursion and successor generation.
On the near-stop case at 10 stored nodes and 16 KiB, A* stopped at 11 entries and IDS finished with an eight-state path of cost 48.
At 128 stored nodes and 8 KiB, A* found a cost-40 route while IDS reached the byte limit, illustrating that Python allocation peaks depend on more than the number of stored states.
On the two-stop depot case, A* finished under the highest caps at cost 172. IDS reached its depth or work limit even when it fit within both memory caps.

### 4.5 How niche is it?
- **Known ingredients:**
  - The MST lower bound on a tour is the classic TSP heuristic, used for example in Russell & Norvig's TSP exercises.
  - Precomputed exact distance tables are the idea behind "true-distance" heuristics and landmark heuristics.
- **Our own parts (not textbook):**
  - Exact distances on a graph with **teleport edges and asymmetric entry costs**, obtained by reverse UCS and symmetrised with min so the MST bound stays valid.
  - A **state-dependent node set**: the depot joins the tree only when theft has left a pending parcel uncarried. This ties the heuristic directly to the "rival steals parcels" twist.
  - Per-node-set caching that makes it effectively O(|P|) per state after the 7 precomputed searches.
- **Verdict:** the building blocks are standard, but this combination is specific to our twisted state space. The usual assignment answer, Manhattan scaled by minimum cost, is provably inadmissible on our map.

## 5. Game (Part C)
- **Reduced game:** a radius-4 window around the agent. MAX is the agent and MIN is the blocker. `RivalGame` has two rule sets:
  - Pessimistic (4-tuple state): the rival moves on every ply and steals after any ply, with no cooldown. The blocker (depth 6) and the first node table use it.
  - Simulator rules (6-tuple state, adds cooldown and clock): the rival moves every 2nd turn and passes otherwise, theft only after a rival ply with the cooldown at 0, then a 10-turn cooldown. The agent's contest search uses it.
  - Neither model has slip.
- **Evaluation:** a weighted sum of 5 features:
  - progress: -tunnelMst
  - parcels delivered
  - rival distance, capped at 6
  - theft exposure: carried parcels x (rival adjacent and cooldown ≤ 1)
  - blockage: the rival is on the agent's best next cell
- **Weight tuning:** seeds 0–39, grid rivalDistance {0.5, 2} x theftExposure {-4, -15}. All four configurations gave 5/40 wins, so the defaults (0.5, -4) stay. The agent contests so rarely (2.5% of steps) that these weights hardly matter.
- **Move ordering:** by 1-ply evaluation. Average nodes over 10 seeded positions:

| Depth | Pessimistic game: Minimax / Alpha-Beta / + ordering | Simulator-rules game: Minimax / Alpha-Beta / + ordering |
|---|---|---|
| 2 | 21.2 / 15.8 / 11.9 | 15.6 / 12.5 / 10.3 |
| 3 | 90.8 / 57.2 / 31.8 | 61.6 / 40.5 / 27.6 |
| 4 | 393 / 164 / 67 | 131 / 76 / 47 |
| 5 | 1,696 / 472 / 153 | 429 / 211 / 115 |
| 6 | 7,471 / 1,269 (79% saved) / 334 (93.5%) | 1,318 / 399 (59%) / 193 (78%) |

- **Agent policy:**
  - It follows the A* (tunnelMst) plan and replans after every slip or theft. Plans route around the rival's cell.
  - It contests with Alpha-Beta (depth 4, simulator-rules game) only when it carries parcels, the rival is within Chebyshev 1 and the theft cooldown is ≤ 3.
  - **Cooldown use:** while the cooldown is above 3 no theft is possible, so it neither contests nor dodges.
  - **Deliver before reloading:** while the rival is within Manhattan 40 of the depot, plans may not enter the depot while carrying parcels.
  - **Interception detours:** while carrying, A* pays +30 for cells the walking half-speed rival reaches no later than the agent. The forecast covers 30 steps and allows 1.5 turns per planned step.
  - An agent with nothing on board ignores rival adjacency.
  - The standoff breaker and sidesteps are unchanged.
- **Outcome:**
  - win: everything delivered within 3x the optimal step count (300)
  - draw: within 6x (600)
  - loss: otherwise
  - Also reported, as a secondary measure: a slip-calibrated win, everything delivered within 1.5x the mean passive-rival length on the training seeds (1.5 x 280 = 420 steps).
- **Final evaluation (held-out seeds 100–129, Wilson 95% CIs):**

| Rival / agent | Win | Draw | Loss | Calibrated win | Mean steps | Mean thefts | Replans per step | Contest nodes per game |
|---|---|---|---|---|---|---|---|---|
| Blocker / new agent | 2/30 [0.02, 0.21] | 9/30 [0.17, 0.48] | 19/30 [0.46, 0.78] | 3/30 [0.04, 0.26] | 542 | 7.2 | 0.324 | 765 |
| Blocker / previous settings | 0/30 [0, 0.11] | 4/30 [0.05, 0.30] | 26/30 [0.70, 0.95] | 1/30 | 583 | 22.4 | 0.286 | 17,259 |
| Passive / new agent | 24/30 [0.63, 0.91] | 6/30 [0.10, 0.37] | 0/30 [0, 0.11] | 30/30 | 253 | 0.03 | 0.356 | 26 |

  - "Previous settings" means: pessimistic contest model, contest radius 2, no cooldown use, no deliver-first rule, no detours. It already has the empty-agent fix, so it slightly overstates the old agent.
  - On training seeds 0–39 the original agent went 2/4/34 with 21 thefts per game.
  - Blocker games: 163 of 176 replans per game follow slips, 7 follow thefts and 6 follow blocks.
- **Findings (honest):**
  - The 3x win line is miscalibrated for this slip model. The no-rival plan takes about 2.5x the optimal steps (253 vs 100), not the 1/(1-0.4) = 1.67x assumed in `Episode.py`: a slip also costs the step back. So even the passive rival yields only 80% wins.
  - The deterministic game model ignores slip. Alpha-Beta lines that look safe slip into the rival about 31% of the time. Contesting within radius 2 did worse on training seeds than following the plan with detours (radius 2: 4–5 wins and 18–22 losses per 40; radius 1: 5 wins, 16 losses).
  - The blocker is very strong under these rules. A half-speed rival that never slips matches a slipping agent's net speed of about 0.5–0.6 cells per turn. Once it is adjacent it steals on every cooldown, and only tunnels shake it off.
    - With a once-per-game theft (unlimited cooldown), the same agent reached 13/23/4 on training seeds.
    - So theft repetition, not search quality, drives the losses.
  - The blocker oscillates between the agent's nearest pending stop and a neighbouring cell. No-camping forbids only two stays in a row, so it does not stop this guard, despite its stated purpose.
  - The remaining losses are mostly slow 5/6-delivered episodes that hit the 600-step limit.
  - No simulator rule was changed in this round. The calibrated win is a reporting addition, not a rule change.
- **Reproduction:** `python -m experiments.GameExperiments --workers 8 --output-dir outputs/rival-final` takes about 22 minutes on 8 cores. It writes game_nodes.csv, game_nodes_timed.csv, game_tuning.csv, game_eval*.csv, game_trials.csv and game_replanning.csv, all stamped. `--diagnose` still writes the per-turn theft log.

## 6. LLM dispatcher (Project Task 4.2)
- **Tools:**
  - `planRoute`, with stop order, terrain avoidance and a cost budget
  - `simulate`
  - `tunnelShortcut` (custom, tied to the tunnel twist)
- **Validation layer:** rejects unknown tools, invented arguments, stop numbers outside 1..6, blocked or off-grid cells, and bad types.
- **Requests:** 20 of increasing difficulty, including traps (stop 7, an impossible budget, an infeasible avoid). The direct planner baseline succeeds on 20/20.
- **Model:** Qwen3.5-2B on CPU (greedy, thinking disabled, system prompt KV cache). Install the optional packages with `python -m pip install -r requirements-llm.txt` (CPU torch first: `python -m pip install torch --index-url https://download.pytorch.org/whl/cpu`). Place the weights and tokenizer in `models/Qwen3.5-2B` or set `RASTA_MODEL_DIR`. `RASTA_THREADS` and `RASTA_DTYPE` tune CPU threads and dtype. Run `python -m llm.Model` to check local generation. Real-model scores and the 2B weight edit results are pending. Weight-space programming follows Takehi et al.: no gradients, and an edit of the form W' = W - α·u(uᵀW) on one MLP down projection along a faulty direction.

- **Gemini (optional):** `llm/Gemini.py` calls Google's `generateContent` REST endpoint through `httpx`, as a backup and a comparison point. The local model stays the main mode. It uses the same prompt, parser, validation, grounding check, one-simulation limit and confirmation. The stamp, member names and CMS IDs are removed from everything sent. `api/GeminiRoutes.py` tests and holds the key in memory and answers only this machine. The desktop app stores the key with `safeStorage` (`frontend/src/main/Gemini.ts`). Gemini has not been scored yet: `python -m experiments.LlmExperiments --backend gemini --retry --prompt v5 --budget 12 --resume` runs the 73 cases with the key in `GEMINI_API_KEY`.

### Project dispatch profile

The project ReAct prompt exposes `plan_route`, `simulate`, `reschedule`, and `query_risk`, plus the tunnel-specific `tunnelShortcut` extra. Routing supports stop order, terrain avoidance, budget and slot-specific risk. Simulation returns seeded fleet metrics. Regional risk uses the same implementation as the REST endpoint.
Project calls are always validated. A valid repair action returns its exact tool and arguments for operator confirmation and stops the model loop. The direct execution entry point validates again after confirmation and returns a proposal with deferred IDs. It reconstructs the generated round-robin day up to the requested slot, preserves delivered and onboard parcels, and returns a proposal without persisting changes.
Run `python -m experiments.DispatchToolExperiments` for the stamped direct baseline with ten valid project requests and three invalid ones. This benchmark is independent of the model and leaves the 20 original OEL requests available.

E3 harness (`llm/Backends.py`, `llm/Cases.py`, `llm/Prompt.py`, `llm/Pipeline.py`, `llm/Scoring.py`): `python -m experiments.LlmExperiments --backend fake|direct|qwen|llama|gemini --requests all|oel|project|teacher [--retry] [--limit N] [--traps lenient|strict] [--tools real|stub]`. It runs 73 tagged cases (20 OEL, 13 project, 40 teacher prompts from `prompts.md` mapped to the built project schema) through schema prompt with worked examples, backend, parser, validator and tools, with an optional single retry after a rejected reply. Failure types: wrongTool, wrongArg, inventedArg, extraArg, parseError, noCall, unsafeCall (plus wrongResult for an OEL result check). Traps pass strictly only on a refusal with no attempted call; leniently when nothing ran. Outputs: `llm_summary.csv` (Wilson 95% intervals per suite, tool and category, failure counts, latency), `llm_failures.csv` (one row per bad attempt, with the raw reply and whether validation caught it) and `llm_cases.csv`; fake and direct runs add a `_fake` or `_direct` suffix. The direct backend passes 73/73. The fake backend shows each failure type, and its caught mistakes recover with `--retry`. `--weight-edit` (qwen only) derives u from the output embeddings, picks the most aligned down projection from the config's layers, sweeps α on ten alternating OEL cases and reports the other 63 cases as held out, then restores the weights. `--edited-model <dir>` compares a saved checkpoint. `python RunAll.py --llm-fake` runs the pipeline on the fake backend; plain `RunAll.py` runs Qwen only when it is ready. Real-model results remain pending.

## 7. Architecture
| Folder | Contents |
|---|---|
| `core/` | Config (members, stamp, city bounds), Instance (CMS-ID instance plus live overrides) |
| `algo/` | General SearchProblem and GameProblem; bfs, ucs, dls, ids, greedy, aStar, costField, minimax, alphaBeta |
| `world/` | CostMap, Tunnels, World (enter rule), DeliveryProblem, Heuristics, Simulator, Recorder, CityMap, CityGrid |
| `game/` | RivalGame, Evaluation, MoveOrdering, Policies, Episode |
| `llm/` | Tools, Validation, Requests, Dispatcher |
| `api/` | FastAPI: /instance, /plan (with expansion trace), /params, /mode, /sim/start, /sim/step, /sim/run (live episode frames; the route is sent only when it changes) |
| `experiments/` | Route, Game, World experiments and Plots; every output is stamped |
| `docs/` | PartA.md |
| `frontend/` | Electron + React + TypeScript desktop app. `src/main/` spawns or reuses the uvicorn backend and forwards API calls over IPC; `src/preload/` exposes a two-method bridge; `src/renderer/src/api/` holds the typed client and response types for every endpoint; `panels/` hold the five screens (routes, schedule, risk, fleet day, dispatcher). |

### R1 risk trip simulation

Run `python -m experiments.RiskExperiments` to regenerate 2,000 seeded trips and the stamped `outputs/bn_runs.csv`. Use `--quick` for 300 trips. Each run samples a daily parcel and a slot, then follows an exact single-destination route with the current cell costs. A trip is delayed when its accumulated movement cost crosses its parcel's window length multiplied by the slot cost. The simulator ends the trip at that point because subsequent movement cannot reverse the outcome.

- Rain probability is 0.25, representing occasional wet trips. Rain adds 0.10 to the one-parcel slip probability.
- Public events have probability 0.30 in the centre and 0.08 outside it, reflecting the concentration of venues.
- Sensor outage probability is 0.08, making outages infrequent while supplying observations for the CPT. An outage closes the next planned cell for three moves. The van waits if the temporary closure cuts off the destination.
- Rush hour follows slots 2–3 and 7–8. Congestion is high when background load uniformly sampled from [0, 1) plus 0.25 for rain and 0.42 each for rush hour and a public event reaches 1. High congestion multiplies road entry costs by 1.6.
- These probabilities and effects are simulation assumptions. They are recorded here so the learned CPTs can be reproduced and interpreted.

### R2 Bayesian network

Run `python -m experiments.BnExperiments` after generating the R1 dataset. The experiment writes stamped CPT and query CSVs and a network figure.
Weather, rush hour, and public events raise the simulated congestion score, so all three point to Congestion.
Congestion raises road entry costs and can put a trip over budget, so Congestion points to Delay.
Weather also points directly to Delay because rain raises slip probability even at the same congestion level.
Sensor outages point to Delay because local detours or waiting consume travel budget. They do not affect the congestion score.
We estimate every conditional probability table by counting R1 trip outcomes and adding one pseudo-count per outcome in every parent configuration.
Given high congestion, the model estimates a 30.30% chance of a public event. With confirmed rush hour, that estimate falls to 21.87%, since rush hour can account for some of the congestion.

### R3 rejection sampling

The Bayesian experiment draws from the learned CPTs in topological order and compares the five exact answers with 1,000, 10,000 and 100,000 prior draws per seed.
Only draws matching every evidence value enter the estimate. An estimate with zero matches is undefined and is excluded from the error average. The table reports how many seeds yielded estimates.
The error depends on the accepted sample count and typically shrinks as its inverse square root.
Sensor outages are rare in the fitted network, so this query discards roughly 93% of its draws.
The stamped CSV reports mean absolute error and its 95% Student t interval across ten independent seeds.

### R4 risk-aware routes

A full run of `python -m experiments.RiskExperiments` regenerates the fitted input data and compares five changed routes over the slot-2 delay map.
The map queries the Bayesian network with rush hour from the slot and high congestion evidence for mud and ford. Outside the centre, public event evidence is false. In the centre it can be supplied explicitly or inferred.
Each traversable cell's entry cost is multiplied by 1 + λ P(delay), with λ equal to 1.51 by default. Obstacles stay impassable and teleport actions keep their fixed cost.
A* rebuilds its reverse distances and MST bound on the adjusted costs. The original distances would still give a lower bound because no edge becomes cheaper.
GET /risk returns the grid with null obstacles. GET /risk/query averages traversable cells in the requested region. Both accept optional weather, public event, and sensor outage evidence.
The route comparison reports mean cell delay probability as exposure along the route. It is an average of trip-model probabilities associated with route cells.
Edits through POST /params also reach the dispatcher tools. Change λ and the other parameters on the **Parameters** screen, or via POST /params, and reset them via POST /params/reset.

### A5 fleet solver comparison

Run `python -m experiments.CspExperiments` for ten seeded days at each size or add `--quick` for three seeds and separate output files.
Both solvers receive the same generated parcel set, rival home, and slot budget for a trial. Seed zero reproduces the daily and stress instances.
The stamped outputs report setup time separately from solver time, assignment counts, 95% confidence intervals, feasible cases, empty-domain runs, and search limits.
No generated day has an empty domain now, so the runtimes measure the search itself: proving the on-time problem infeasible, then planning with late deferral.
MRV and forward checking are useful when tight windows or vehicle capabilities restrict a few parcels first. The guided solver placed all 25 parcels in 25 assignment attempts on the feasible ablation fixture. Chronological search reached its 5,000-assignment limit.
Min-conflicts can repair a large complete assignment when valid moves remain available, but reaching its step limit does not prove infeasibility.
The 130-unit slot length is unchanged, but tours may span several slots, so no domain is empty on the daily day (see docs/CspModel.md).

### E4 dispatch configuration comparison

The comparison uses the same generated parcels and rival seed for all configurations within a normal or disrupted day.
C0 dispatches by round robin. C1 and C2 use the same CSP assignment: strict first, then late deferral when no fully on-time plan exists. C2 plans on the risk map for the active slot and records the original travel cost.
The disrupted cases use the F6 repair policy at each configured event, including in C0.
An infeasible or limited schedule has no outcome metrics. Differences are computed only for seeds where both configurations completed.
All 60 runs completed. C1 beats C0 on the on-time rate and C2 does not beat C1; the numbers are in §9 (E4) and docs/CspModel.md.
Run `python -m experiments.ConfigExperiments` for ten seeds or add `--quick` for three. The per-day CSV records infeasible cases, and the aggregate table and figure mark unavailable metrics.

## 8. Conventions
- PascalCase for classes and file names; camelCase for variables, methods and JSON fields.
- Every algorithm lives in `algo/` and is reused from there.
- Small commits, one PR per feature, no AI co-author lines, no `claude/` branch prefixes.
- Every output carries the stamp line.

## 9. Status
| Phase | State |
|---|---|
| 0 Setup | done |
| 1 World model (A) | done |
| 2 Search algorithms | done |
| 3 Heuristics and route experiments (B) | done |
| 4 Rival, simulator, game, games (C) | done. Final held-out 30-game run: 2W/9D/19L vs the blocker (previous settings 0/4/26) and 24W/6D/0L vs the passive rival; see §5 for findings. |
| 5 API | done, plus search trace, city mode and live /sim endpoints |
| 6 LLM tools (D) | Validated tools, the backend interface (fake, direct, qwen) and the E3 harness over 73 tagged cases are available and tested (`python -m pytest`). The fake backend runs end to end with stamped outputs. Qwen 2B scores and the weight edit results are pending a run on the model machine. |
| 7 Frontend | Desktop app: the React dashboard is now an Electron + TypeScript app (strict tsc, typed API module). It starts or reuses the backend, stops it on quit, and has a sidebar with Map & routes, Schedule, Risk, Fleet day and Dispatcher screens, all with the stamp. New since the web version: algorithm and heuristic choice with expanded-cell overlay, Bayesian evidence controls on Risk, parcel locations on the Schedule map. Linux AppImage packaging verified; Windows installer still to be built on Windows. Earlier web dashboard: R5 shell and the R6 Risk panel use live API data. The Risk panel compares depot routes for all stops or one stop. The Rival panel replays the existing single-vehicle simulation with turn, speed and event controls. The Schedule panel reads the fleet solver status and can render feasible assignments. The Rival panel also replays normal fleet days with van positions, event logs and day metrics. Disrupted fleet-day playback uses the same controls. The Dispatcher panel runs validated tools, draws route results, and opens confirmed repair proposals in the schedule grid. |
| R1 Risk trip simulation | Implemented with project settings, daily parcels, exact single-destination routing and slot costing. |
| R2 Bayesian network | Fitted all six CPTs, reproduced exact queries and explaining away, and generated a stamped figure. |
| R3 Rejection sampling | Implemented and compared with five exact queries across 10 seeds. |
| R4 Risk-aware costs | Implemented heat map, region query, planner cost override and five route comparisons. |
| A1 Fleet inputs | Seeded daily, stress and rush parcels plus shared schedule types. |
| A2 Fleet CSP | Six constraints implemented with multi-slot tours: a load departs in its slot, every parcel arrives inside its window, and a van departs again only after its tour returns. The 130-unit slot is unchanged. Empty domains fell from 39 to 0 on the daily day and from 93 to 0 on the stress day. See docs/CspModel.md. |
| A3 Backtracking | MRV, degree tie-breaking, LCV, forward checking and stamped GET /schedule implemented. Backtracking proves the on-time daily day infeasible in 8 assignments, then late deferral plans all 47 parcels with 9 late and none deferred. GET /schedule adds strictStatus, late and deferred. |
| A4 Min-conflicts | Seeded local repair, warm starts, one-pass conflict counts, fixed assignments and late deferral implemented. On the stress day it stops at the step limit on all five seeds and plans 76 to 77 parcels, with 42 to 43 late and 51 to 52 deferred to the next day. It solves the feasible 128-parcel fixture on all seeds. |
| A5 CSP experiments | Ten-seed comparisons at 20, 47, 80 and 128 parcels, the scaling plot and the feasible backtracking ablation are reproducible. On 47-parcel days, MRV with forward checking plans with 13.2 ± 4.8 late in 21.0 ± 13.3 s, and min-conflicts with 16.4 ± 4.5 late in 3.4 ± 1.0 s. |
| A6 Experiment runner | Available modules run with per-module timing and stamped outputs. Quick mode has isolated outputs and supports instance overrides. The fleet baseline, configuration comparison, and direct dispatcher checks are registered and passed in the integrated Windows quick run. All 11 non-model modules passed with `python RunAll.py --quick --no-llm`. The full `python RunAll.py --no-llm` at `6a38758` passed all 11 modules in 2 h 20 min on a busy 8-core machine. The min-conflicts stress study is registered since then. Model evaluation remains pending. |
| F5 Fleet day | Fleet execution, seeded round-robin baseline, metrics, GET /day and replay frames are available. The CSP day with late deferral runs in the simulator. F6 runs rush parcels, depot outages and vehicle breakdowns. Repair uses backtracking with late deferral and keeps away vans busy until they return. After the V4 breakdown, cold-chain parcels go only to V1. |
| E4 Configuration comparison | Paired study over ten days, normal and disrupted. All 60 runs completed. On-time rate on normal days: C0 0.115 ± 0.023, C1 0.164 ± 0.019, C2 0.138 ± 0.019. On disrupted days: C0 0.082 ± 0.024, C1 0.157 ± 0.028, C2 0.145 ± 0.024. C1 beats C0 and C2 does not beat C1. |
| E2 Dispatcher tools | Project schemas, validation, confirmation and the direct benchmark are available. The live panel supports direct tools. Local model mode requires Qwen 2B weights and the optional model dependencies. The local model benchmark remains open. |
| F3 OEL figures and memory limits | The official six-stop route comparison and two memory-limit cases produce stamped report figures. The Part A reflex example uses measured tunnel and walking costs. All 11 non-LLM modules passed the integrated Windows quick run with the new figures. |
| 8 Report assets | Part A and figures are available. The integrated Windows quick run generated stamped tables and figures. Final report assembly remains pending. |

## Lab 15 demo
The E6 script is in docs/DemoScript.md. It covers the live demo, technical walkthrough, parameter drill and backup. Timed team rehearsals and the backup recording are pending.
