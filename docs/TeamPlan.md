# Team work plan: CS-370 OEL + Smart City Delivery Control Tower

Faheem Ahmed Khan (534662) | Abdullah Waleed Ahmed (509666) | Syed Ehtisham Haider Bukhari (511754) | M Rehan Haider (508160)

Written 2026-12-10 against `main` at `85be4b9` (PR #15, `feat/game-play`, is merged). This file is self-contained: you do not need any other planning doc. Read §1–§3 once, then jump to your own section in §4.

---

## 1. Project summary and goal

**What we are building.** One codebase graded twice.

| | OEL: Autonomous Delivery Agent | Semester project: Smart City Delivery Control Tower |
|---|---|---|
| Core idea | One robot on a 39 x 39 grid city, depot → 6 stops, cheapest route, with slips and a rival | The same city as a delivery company: 5 vans, 47 parcels a day, a rival, a risk model and an LLM dispatcher |
| Parts | **A** modelling (NumPy cost map, PEAS, environment, agent type). **B** BFS/UCS/DLS/IDS/Greedy/A* from scratch, own heuristic + admissibility proof + consistency test, ≥ 2 baselines, an inadmissible example, IDS under a memory limit. **C** one command reproduces everything, ≥ 20 seeded scenarios with mean ± 95% CI, routes of 2 algorithms, an ablation | **T1** rival game (Minimax, Alpha-Beta, ≥ 4-feature evaluation, ≥ 30 games with CI). **T2** fleet CSP (backtracking + MRV + forward checking on 47 parcels; min-conflicts on 128). **T3** Bayesian network learned from ≥ 2,000 simulator runs, pgmpy queries incl. explaining away, our own rejection sampling, risk-aware costs. **T4** daily loop with disruptions, LLM dispatcher with 4 tools, compare C0/C1/C2 over ≥ 10 days |
| Hand in | Repo (README, requirements, one command), **IEEE report 4–6 pages**, viva | Repo (one command), **dashboard**, **IEEE report 8–10 pages + half-page ethics**, **demo 5–7 min + walkthrough 3–5 min + questions 3–5 min** |
| Deadline | Not in the PDF | "Lab 15" (no calendar date) |

**Our instance `9dc56812`** (all 4 CMS IDs): 39 x 39 grid, obstacles 0.169, terrain entry cost road 3 / grass 6 / mud 7 / ford 9, depot (27,14), stops (20,18) (6,6) (5,18) (32,34) (13,32) (4,33), rival = blocker at depth 6, slip 0.25. Twists: teleport tunnels (3 pairs, cost 2), rival steals parcels (10-step cooldown, stolen parcels go back to the depot); our third twist is load-dependent slip `min(0.25 + 0.03 x carried, 0.40)`. Optimal route cost 463. Our heuristic `tunnelMst` expands 210 nodes vs 65,664 for UCS and is provably admissible (`context.md` §4).

**Project extension** (from `oel_instance.py --project`): fleet 5 (V0–V4), capacity 7, V0/V2/V3 carry fragile, V1/V4 carry cold-chain, 47 parcels/day, 128 stress, 10 slots, 2-slot windows, 2 charging bays, BN extra causes `public_event` + `sensor_outage`, λ = 1.51, disruptions: slot 2 +4 rush parcels, slot 6 depot closed 1 slot, slot 7 V4 breaks down.

**Where we are.** Out of 94 spec items: 20 done, 31 partial, 43 not started. Done: Part A modelling, all six searches, `tunnelMst` with proof and results, Minimax/Alpha-Beta, the evaluation function, the FastAPI backend, the first LLM tools, `RunAll.py` and `ScenarioExperiments.py` (merged, never run end to end). Not started: CSP, Bayesian network, fleet simulation, dashboard, both reports, demo.

**Spec IDs used in "Closes" columns.** OEL: `O1`–`O6` instance rules, `A1`–`A4` Part A, `B1`–`B5` Part B, `C1`–`C5` Part C (C1 one command, C2 ≥ 20 scenarios with CI, C3 two routes, C4 ablation), `D-O1`–`D-O3` deliverables (repo, report, viva). Project: `P0a` `plan()`, `P0b` `cost()`, `P1` generator, `P3` stamp on dashboard screens, `T1.*`–`T4.*` the task items in PDF order (`.R*` = a required report item), `D-P1`–`D-P7` deliverables (repo, dashboard, report, ethics, demo, walkthrough, questions). Cross-cutting: `X1` stamp, `X2` live parameter change, `X3` no library algorithms. `D1`–`D12` are the team defaults in §3. Task IDs (S1, F1, A1, R1, E1, …) are this plan's PRs.

**Goal: top marks on both rubrics.** Both rubrics weight Implementation & Originality 30, Concepts & Presentation 20, Model selection 20, Deployment & UI 15, Documentation 15, and adjust each person's mark by their viva. So: every algorithm from scratch, every number with a CI, every output stamped, a dashboard that works live, and four people who can each explain every line.

---

## 2. Shared rules (apply to every PR)

1. **Stamp on every output.** Every console table, CSV, figure, report table and dashboard screen shows `core.Config.stampLine`. Use `experiments/Stamp.py` (`printTable`, `writeCsv`, `saveFigure`). "Output without this line is not marked."
2. **No library algorithms.** Search, Minimax, Alpha-Beta, backtracking, MRV, forward checking, min-conflicts and rejection sampling are written by us, in `algo/`, on a general protocol (`SearchProblem`, `GameProblem`, new `CspProblem`). Banned: networkx path functions, simpleai, AIMA code, python-constraint, OR-Tools, Minimax packages. Allowed: numpy, scipy, pandas, matplotlib, networkx for drawing only, **pgmpy only to hold the BN and run exact inference**, any LLM library (transformers), FastAPI, React.
3. **Code conventions (`CONTRIBUTING.md`).** PascalCase classes and file names (`MinConflicts.py`), camelCase variables, functions, methods and JSON fields, lowercase folders. Prefer NumPy and the standard library; no wrapper classes that add nothing; no comments that restate the code. Nothing outside `algo/` reimplements an algorithm. `ruff format` and `ruff check` must pass.
4. **Spec names vs our names.** Keep `RunAll.py`. The LLM sees the spec's tool names (`plan_route`, `simulate`, `reschedule`, `query_risk`) as strings; the Python functions behind them stay camelCase. The reports state this mapping once.
5. **Branches:** `feat/…`, `fix/…`, `chore/…`, `docs/…`. **Never `claude/…`.** One PR per feature, small (aim < 400 changed lines, excluding generated outputs). One small commit per change.
6. **`context.md` is updated in every PR**: the status table (§9) plus any section your change touches.
7. **No AI credit anywhere.** No `Co-Authored-By: Claude`, no "Generated with Claude Code", no AI mention in commit messages, PR titles or PR bodies. Turn it off once in your Claude Code user settings (`~/.claude/settings.json`):
   ```json
   { "includeCoAuthoredBy": false, "attribution": { "commit": "", "pr": "" } }
   ```
   and still check `git log -1` before every push.
8. **Reviews.** Every PR needs one approving review before merge; the author merges. Review ring (each reviewer also learns that track for the viva):

   | Author | Reviewer | Backup |
   |---|---|---|
   | Faheem | Rehan | Abdullah |
   | Rehan | Abdullah | Ehtisham |
   | Abdullah | Ehtisham | Faheem |
   | Ehtisham | Faheem | Rehan |

   Foundation PRs (S1–S3) get **two** reviewers (Faheem + one other) because everyone builds on them. Review within 24 h. The reviewer runs the PR's done criteria locally, not just reads the diff.
9. **Before opening a PR:** `ruff format . && ruff check .`, run the module's `main()` (or its test command) and paste the stamped output into the PR body, rebase on `main`.
10. **Shared files.** Only the owner edits a file without asking. `api/Server.py` changes are one-line `include_router` additions (see R5); `RunAll.py` module-list additions are one line each; `requirements.txt` additions go in the PR that needs them. `context.md` conflicts are expected: resolve by keeping both sides.
11. **Viva rule.** You must be able to explain every line you merge, including what Claude wrote. Read the diff before you push it. If you cannot explain a line, simplify it.

### How to use the prompts in §4 and §5
Each task has a ready-to-paste Claude Code prompt. Run it in the repo root on a fresh branch from an up-to-date `main`:

```bash
git switch main && git pull --ff-only && git switch -c <branch-from-the-task>
```

Then paste the prompt. Every prompt starts with the same preamble so Claude loads the rules first. Review what it wrote, run the done criteria yourself, then commit and open the PR (no AI credit lines).

---

## 3. Team defaults for open design choices

The spec leaves these open. To keep the tracks unblocked we pick a default now, write it in the report, and change it only if the instructor says otherwise (§8).

| # | Question | Team default |
|---|---|---|
| D1 | Capacity 7 x 5 vans = 35 < 47 parcels | Capacity is **per load**: a van returns to the depot to reload, which costs a depot visit and counts against the 2 charging bays (constraint e) |
| D2 | Length of a slot in cost units (constraint d) | `slotCost` = 75th percentile of `cost(depot, destination)` over the day's parcels, rounded up to a multiple of 10. Computed and printed once per instance, so it follows a viva parameter change |
| D3 | Parcel destinations | Random free (non-obstacle) cells seeded from the instance hash; the 6 OEL stops are always included as destinations of the first 6 parcels |
| D4 | Named regions ("east corridor") | 5 regions on the 39 x 39 grid: `north`, `south`, `east`, `west`, `centre` (centre = Chebyshev ≤ 8 from (19,19); others by the dominant direction). Defined once in `world/Regions.py` |
| D5 | Constraint (f) from our twists | **Theft exposure cap**: in any slot, a van may carry at most 4 parcels whose destination lies within Manhattan distance 6 of the rival's home cell |
| D6 | Charging bays | Constraint (e): at most 2 vans at the depot per slot; 0 during the slot-6 depot outage |
| D7 | V4 breakdown at slot 7 leaves only V1 for cold-chain | Unschedulable parcels are deferred to the next feasible slot and counted **late**; never dropped silently |
| D8 | One BN "run" | One van trip (depot → destination) in one sampled slot. Delay = the trip finishes after its window ends |
| D9 | Per-cell P(delay) for c' = c (1 + λ P) | Query the BN with evidence from the cell's region (public events fixed in `centre`), terrain (mud/ford → congestion more likely) and the current slot (rush hour = slots 2–3 and 7–8) |
| D10 | C0 dispatch rule | Round-robin over capable vans in parcel order, earliest slot, ignore windows. C1 = C0's planner + CSP schedule. C2 = C1 + risk-aware costs |
| D11 | "Rival interception" | Theft events + turns where the rival stands on the van's next planned cell. Report both separately |
| D12 | Game depth | The rival (blocker) searches at the instance depth 6; our agent contests at depth 4 for speed. The report says this explicitly |

---

## 4. Shared foundations (do these first)

Every project task depends on these three PRs. They are small; land them before anything else.

| ID | Branch | Owner | Reviewers | Target | Closes |
|---|---|---|---|---|---|
| S1 | `chore/project-generator` | Abdullah | Faheem + Rehan | **Fri 2026-12-11** | P1, part of X1 |
| S2 | `feat/planner-facade` | Abdullah | Faheem + Ehtisham | **Sun 2026-12-13** | P0a, P0b |
| S3 | `chore/stats-helper` | Faheem | Abdullah + Rehan | **Sat 2026-12-12** | groundwork for C2, T1.R2, T2.R1, T4.R1 |

### S1 `chore/project-generator` (Abdullah)
- **State:** commit `9bd8e0d` already exists locally on branch `chore/project-generator` (worktree `../Rasta-AI-generator`), not pushed. It touches `oel_instance.py` and `context.md`, so the rebase onto the new `main` will conflict in `context.md`.
- **Files:** `oel_instance.py`, `core/Instance.py`, `context.md`.
- **Done when:** `python oel_instance.py --project 534662 509666 511754 508160` prints instance `9dc56812` with the project extension and the stamp line; `Instance.load().project` exposes every project field (camelCase); `Instance.load(riskLambda=2.0)` style overrides work for project fields; the OEL city is unchanged (route cost still 463).

**Claude prompt:**
```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md (§2 rules, §3 defaults) first and follow them.
Task S1 on branch chore/project-generator. Commit 9bd8e0d adds the project extension to oel_instance.py; it has been rebased onto main (resolve any context.md conflict by keeping both sides).
1. Make oel_instance.py print core.Config.stampLine above its JSON output.
2. In core/Instance.py, load make_project_extension for the same CMS IDs and expose it as Instance.project: a frozen dataclass with camelCase fields fleetSize, vehicleCapacity, vehicleCapabilities (dict vehicle index -> tuple of classes), specialClasses, parcelsPerDay, stressParcels, horizonSlots, windowWidth, chargingBays, bnExtraCauses, riskLambda, disruptions (list of (slot, kind, target)).
3. Instance.load(**overrides) must accept overrides for these project fields as well as the existing OEL ones, so a viva parameter change works for both.
4. Check: python oel_instance.py --project 534662 509666 511754 508160 shows id 9dc56812, fleet 5, capacity 7, lambda 1.51 and the three disruptions; Instance.load().project.riskLambda == 1.51; Instance.load(riskLambda=2.0).project.riskLambda == 2.0; the A* tunnelMst route on the OEL instance still costs 463.
5. Update context.md §2 with the project extension table and §9 status. Run ruff format and ruff check.
Do not add any Co-Authored-By or AI credit line to commits.
```

### S2 `feat/planner-facade` (Abdullah)
- **Files:** `world/Planner.py` (new), `world/Heuristics.py` only if a helper must be generalised, `context.md`.
- **Done when:** `plan(depot, six stops)` returns cost 463; `cost(a, b)` is exact (equals the A* single-goal cost on 20 random pairs), cached per target and per cost map, and `cost(a, a) == 0`; both accept an optional `costMap` override (for risk costs, D9).

**Claude prompt:**
```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md (§2 rules, §3 defaults) first and follow them.
Task S2 on branch feat/planner-facade. The semester project asks for two reusable functions built on the OEL code: plan(start, goals) and cost(a, b).
Create world/Planner.py with:
- cost(a, b, costMap=None) -> float: the exact cheapest cost from cell a to cell b in the real move graph (4-way moves cost the entered cell's terrain, teleport tunnels cost 2). Reuse algo/CostField.costField over world/Heuristics.ReverseGrid (one reverse search per target b), cache the field per (b, costMap identity/version) so repeated calls are O(1). Inf for unreachable cells.
- plan(start, goals, costMap=None) -> a small result (path of cells, total cost, nodesExpanded, the visiting order of goals): the cheapest route that visits every goal in any order, using algo/AStar on a multi-goal problem with a tunnelMst-style heuristic (exact distances to each goal + MST over pending goals, as in world/Heuristics). It must work for any goal list, not only the 6 OEL stops, and must not reimplement A*.
- A costMap override must replace the terrain entry costs (the risk-aware costs c' from Task 3.3 will be passed this way). Keep the heuristic admissible under an override (distances computed on the same costMap).
Checks to run and paste in the PR: plan(depot, the 6 stops) costs 463; cost(a, b) equals a single-goal A* cost for 20 seeded random free-cell pairs; cost(a, a) == 0; second call to cost with the same target is cached; with a costMap where every cost is doubled, plan cost doubles except teleport legs.
Add a short "Planner facade" section to context.md (§7 architecture + §9 status). Run ruff format and ruff check. No AI credit lines in commits.
```

### S3 `chore/stats-helper` (Faheem)
- **Files:** `experiments/Stats.py` (new), `experiments/ScenarioExperiments.py`, `experiments/GameExperiments.py`, `context.md`.
- **Done when:** `meanCi` (t-based, any n) and a Wilson interval live in `experiments/Stats.py`, the two experiment modules import them, and their outputs are unchanged.

**Claude prompt:**
```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md §2 first and follow them.
Task S3 on branch chore/stats-helper. Move meanCi out of experiments/ScenarioExperiments.py (and the Wilson interval used for win rates in experiments/GameExperiments.py) into a new experiments/Stats.py, so the CSP, BN, fleet and config experiments can reuse them. meanCi(values) must compute the two-sided 95% t critical value for any n (use scipy.stats.t.ppf; scipy is allowed), not the hard-coded 2.045. Add wilson(successes, n). Update the two modules to import from Stats.py; their CSV outputs must not change for n = 30. Update context.md §7 and §9. ruff format and ruff check must pass. No AI credit lines.
```

---

## 5. Tracks: one section per person

Tracks touch different folders, so four people can work at once:

| Person | Track | Owns (files) |
|---|---|---|
| **Faheem Ahmed Khan** | OEL wrap-up + rival game (T1) + fleet simulation (T4.1) | `game/`, `world/Simulator.py`, `world/FleetSimulator.py`, `experiments/Route*`, `Scenario*`, `Game*`, `World*`, `Fleet*`, `RunAll.py` (OEL part), `api/FleetRoutes.py` |
| **Abdullah Waleed Ahmed** | Foundations + fleet CSP (T2) + project integration | `oel_instance.py`, `core/`, `world/Planner.py`, `world/Parcels.py`, `world/Regions.py`, `fleet/`, `algo/CspProblem.py`, `algo/Backtracking.py`, `algo/MinConflicts.py`, `experiments/CspExperiments.py`, `api/ScheduleRoutes.py`, `RunAll.py` (project part) |
| **M Rehan Haider** | Risk / Bayesian network (T3) + dashboard | `risk/`, `algo/RejectionSampling.py`, `experiments/Risk*`, `experiments/Bn*`, `frontend/`, `api/RiskRoutes.py`, the router refactor in `api/Server.py` |
| **Syed Ehtisham Haider Bukhari** | LLM dispatcher (T4.2) + config comparison (T4.3) + demo | `llm/`, `experiments/Llm*`, `experiments/ConfigExperiments.py`, `api/DispatchRoutes.py`, `frontend/src/panels/DispatcherPanel.jsx`, `docs/DemoScript.md` |

Load: Faheem 6 PRs + OEL report editor; Abdullah 3 foundation + 6 PRs (two tiny) + project report editor; Rehan 6 PRs; Ehtisham 6 PRs + demo lead. Everyone writes report sections (§6.3).

---

### 5.1 Faheem Ahmed Khan: OEL wrap-up, rival game, fleet simulation

**Depends on:** S2 (for F5), A1 parcel types (for F5), A3 scheduler (for F6).
**Others depend on Faheem:** S3 (everyone's CIs), F4 (OEL report, Abdullah's A6), F5/F6 (Ehtisham's E4 config comparison, Rehan's R6 dashboard day view, the demo).

| # | Branch | Target | Closes |
|---|---|---|---|
| S3 | `chore/stats-helper` | Dec 12 | see §4 |
| F1 | `fix/theft-balance` | Dec 17 | T1.1c, T1.2b, T1.R2, T1.R3 |
| F2 | `feat/scenario-all-algorithms` | Dec 19 | C2 |
| F3 | `feat/oel-figures` | Dec 22 | C3, B5, A4 |
| F4 | `chore/runall-oel` | Dec 24 | C1, D-O1, X1 (OEL), X2 (OEL) |
| F5 | `feat/fleet-simulator` | Dec 28 | T4.1a |
| F6 | `feat/disruptions` | Jan 1 | T4.1b |

#### F1 `fix/theft-balance`
- **Files:** `game/Policies.py`, `game/Episode.py`, `world/Simulator.py`, `experiments/GameExperiments.py`, `context.md`.
- **Done when:** vs the blocker at the instance depth (6) our agent wins **≥ 40%** of 30 seeded games, or the report-ready CSV shows the best we reach plus an analysis of why; weights re-tuned with the current rules; `outputs/game_eval.csv` (wins/draws/losses with Wilson 95% CI, mean cost, thefts, replans) and `outputs/game_nodes.csv` regenerated and stamped; `context.md` stops citing files no code writes (`game_eval_fullspeed.csv`).

```text
Read CONTRIBUTING.md, context.md (§5 game) and docs/TeamPlan.md (§2 rules, §3 default D12) first and follow them.
Task F1 on branch fix/theft-balance. Current state: vs the blocker rival our agent wins 1/30 games (vs passive 23/30). Theft fires almost every time the agent walks past a parked blocker.
1. Diagnose with 5 seeded episodes: log per turn agent cell, rival cell, carried mask, theft, contest/plan mode. Summarise where thefts happen.
2. Fix the agent, not the rules of the spec: keep slip, theft and the 10-step cooldown. Candidate fixes, try in this order and keep what helps: (a) plan routes with a soft penalty on cells within distance 1 of the rival's predicted next cells (AvoidCell already exists; generalise it to a penalty set); (b) deliver the parcel for the nearest stop before picking up the rest when the rival is near the depot (order choice in DeliveryAgent.target); (c) let the contest mode use the theft-exposure feature with a higher weight; (d) contest at depth 4 but give the rival the instance depth 6 (TeamPlan D12).
3. Re-run GameExperiments.tuneWeights with the final rules, then the 30-game evaluation vs blocker and vs passive. Report wins/draws/losses with Wilson 95% CI (use experiments/Stats.wilson), mean cost ± CI, thefts per game, and how often replanning was needed after a slip or theft (T1.R3).
4. Target: >= 40% wins vs blocker. If it is not reachable, keep the best version and write 5 lines in context.md §5 on why.
5. All outputs via experiments/Stamp (printTable, writeCsv, saveFigure). Remove references to outputs that no code writes. Update context.md §5 and §9. ruff format, ruff check. No AI credit lines.
```

#### F2 `feat/scenario-all-algorithms`
- **Files:** `experiments/ScenarioExperiments.py`, `experiments/Plots.py`, `context.md`.
- **Done when:** the 30 scenarios are seeded from `core.Config.cmsIds`, and all six algorithms (BFS, UCS, DLS, IDS, Greedy, A* with each heuristic, plus weighted A*) report path cost, nodes, runtime and peak memory as mean ± 95% CI; DLS/IDS that exceed a budget are reported as "timed out (n/30)" instead of being dropped.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md §2 first and follow them.
Task F2 on branch feat/scenario-all-algorithms. OEL Part C.2 asks to compare ALL algorithms on our instance and on >= 20 random scenarios seeded from the CMS IDs, reporting path cost, nodes expanded, runtime and peak memory as mean ± 95% CI. experiments/ScenarioExperiments.py currently runs only UCS, A* x4 heuristics, Greedy and weighted A*.
1. Make the scenario seed derive from core.Config.cmsIds (e.g. hash of the joined IDs + scenario index) and say so in the docstring-free code via a named constant.
2. Add BFS, DLS and IDS from algo/ (do not reimplement them). On the full 6-stop problem they may be too slow: give each run a node budget and a wall-clock budget, record "timed out" instead of crashing, and also run all algorithms on a reduced 3-stop variant of each scenario so every algorithm has comparable numbers.
3. Output: one stamped CSV per problem size with mean ± CI (experiments/Stats.meanCi) for cost, nodes, runtime, peak memory, plus the count of timeouts; one stamped bar figure (log scale nodes) via Plots.
4. Note that BFS is optimal only in steps, not cost, and show it in the cost column.
5. Run it fully, paste the printed tables in the PR. Update context.md §4.4/§9. ruff format, ruff check. No AI credit lines.
```

#### F3 `feat/oel-figures`
- **Files:** `experiments/WorldExperiments.py`, `experiments/RouteExperiments.py`, `experiments/Plots.py`, `docs/PartA.md`, `context.md`.
- **Done when:** a stamped figure shows the A* (tunnelMst) route and the Greedy and BFS routes on the map; a real memory-limit experiment shows A* running out (frontier/peak bytes over a cap) where IDS keeps O(depth) memory; `docs/PartA.md` (c) has a concrete city example of a simple reflex agent failing.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md §2 first and follow them.
Task F3 on branch feat/oel-figures. Three OEL gaps:
1. C3: add a stamped figure that draws the routes of A*(tunnelMst), Greedy and BFS on the grid map side by side (3 panels, same colour scale for terrain, tunnels drawn, stops numbered, route cost and nodes in each title). Use experiments/Plots and Stamp.saveFigure.
2. B5: replace the node-count cap in RouteExperiments.budgetComparison with a real memory limit: run A* and IDS on the same subproblems with a cap on stored nodes (frontier + explored for A*, current path for IDS) and on tracemalloc peak bytes. Show, for caps from small to large, which algorithm finishes, its cost and its runtime. Expected: A* fails below some cap where IDS still finishes (slowly). One stamped table + one stamped line figure. Add 5 lines of discussion to context.md.
3. A4: in docs/PartA.md section (c), add a concrete example from our city of why a simple reflex agent fails, with real cells: e.g. a rule "step toward the nearest pending stop" standing at (0,0) walks through terrain toward (20,18) when the tunnel to (16,15) costs 2 (compute the two costs with world/Planner.cost or costField and quote them), and a reflex agent cannot remember that a parcel was stolen and must be reloaded at the depot.
Run everything and paste the outputs in the PR. Update context.md §9. ruff format, ruff check. No AI credit lines.
```

#### F4 `chore/runall-oel`
- **Files:** `RunAll.py`, `README.md`, `requirements.txt`, `context.md`, small fixes anywhere in the OEL experiments.
- **Done when:** on a clean clone (Linux and Windows) `python RunAll.py` regenerates every OEL table and figure into `outputs/` with no error, `python RunAll.py --quick` finishes in **< 5 min** (the viva parameter-change rerun) and actually passes `quick` down; the README has Linux + Windows setup and a "Reproduce" section; a stamp audit lists every OEL output and confirms the stamp line.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md §2 first and follow them.
Task F4 on branch chore/runall-oel. OEL Part C.1 requires one command that reproduces every table and figure.
1. Run python RunAll.py end to end on a fresh venv (python -m venv .venv; pip install -r requirements.txt). Fix every failure. Today --quick is a no-op because no module's main takes quick: give every OEL experiment module main(quick=False) and make quick mode use fewer scenarios/games/seeds so the whole run takes < 5 minutes. Skip modules that do not exist yet with a printed notice, not a crash.
2. Add a --set key=value option (repeatable) that forwards overrides to core.Instance.load, e.g. python RunAll.py --quick --set slip=0.3 --set stops="[(20,18),(6,6)]", so the instructor's live parameter change is one command. Print the active overrides under the stamp line.
3. Time both modes and print the timing.
4. Stamp audit: write a small check (in RunAll, after the run) that opens every CSV in outputs/ and confirms its first line is the stamp; list PNGs written by saveFigure. Print a pass/fail table.
5. README: Linux/macOS and Windows setup commands, a "Reproduce" section (full, quick, --set example), and the expected runtime.
6. Paste the timing and the audit table in the PR. Update context.md §8/§9. ruff format, ruff check. No AI credit lines.
```

#### F5 `feat/fleet-simulator`
- **Files:** `world/FleetSimulator.py` (new), `world/Simulator.py` (only to share move/slip/theft helpers), `api/FleetRoutes.py` (new), `experiments/FleetExperiments.py` (new), `context.md`.
- **Done when:** one simulated day runs 5 vans on a given `Schedule` (from A1's types): each van's route comes from `world/Planner.plan` with an optional cost map, vans move with load-dependent slip, the blocker rival moves and steals, vans reload at the depot within the 2-bay limit; per-day metrics (on-time rate, total route cost, thefts, rival blocks) are returned; a seeded day is reproducible; `GET /day` and `POST /day/step` serve the state for the dashboard.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md (§2 rules, §3 defaults D1, D2, D6, D11) first and follow them.
Task F5 on branch feat/fleet-simulator. Project Task 4.1 needs a daily loop: the CSP makes a schedule, the planner routes each vehicle, and vehicles move with slips and the rival.
Build world/FleetSimulator.py:
- Input: Instance (with .project), a Schedule from fleet/Schedule.py (parcel -> vehicle, slot), an optional costMap (risk-aware costs), a seed.
- Time: horizonSlots slots of slotCost cost units each (D2). Each van executes its slot's parcels: route with world/Planner.plan from its current cell, capacity per load (D1), return to depot to reload; at most chargingBays vans at the depot per slot (D6).
- Moves: reuse the single-vehicle rules in world/Simulator.py (load-dependent slip, teleport, theft with the 10-step cooldown, stolen parcels return to the depot). Extract shared helpers instead of copying code. Replan from the new cell after a slip or theft.
- Rival: one blocker that targets the van carrying the most parcels, using the existing game/Policies.BlockerRival.
- Output per day: per-parcel delivered slot and on-time flag, on-time rate, total route cost, thefts, rival blocks (D11), replans; plus a per-turn event log usable by the dashboard.
- Hooks for disruptions: an onSlotStart(slot) callback list (F6 will use it).
Add api/FleetRoutes.py with an APIRouter: GET /day (run a seeded day, return metrics + log, stamped) and POST /day/step. Register it in api/Server.py with one include_router line.
Add experiments/FleetExperiments.py: run 3 seeded days with a simple round-robin schedule (TeamPlan D10) and print a stamped table.
Paste the table in the PR. Update context.md §7/§9. ruff format, ruff check. No AI credit lines.
```

#### F6 `feat/disruptions`
- **Files:** `world/Disruptions.py` (new), `world/FleetSimulator.py`, `experiments/FleetExperiments.py`, `context.md`.
- **Done when:** the three instance disruptions fire at their slots (slot 2: +4 rush parcels; slot 6: depot closed 1 slot; slot 7: V4 breaks down); each one calls `fleet/Scheduler.reschedule` with past assignments fixed; infeasible parcels are deferred and counted late (D7); a stamped day log shows each disruption and the reschedule result; disruptions are overridable for the viva.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md (§2 rules, §3 default D7) first and follow them.
Task F6 on branch feat/disruptions. Project Task 4.1: reschedule whenever a disruption occurs. Our instance has: slot 2 rush_parcel target 4 (4 extra parcels, from world/Parcels.rushParcels), slot 6 depot_outage target 1 (depot closed for 1 slot: no reloads, 0 bays), slot 7 vehicle_breakdown target 4 (V4 out for the rest of the day; it is one of the two cold-chain vans).
Create world/Disruptions.py with one small handler per kind, driven by Instance.project.disruptions, registered on FleetSimulator's onSlotStart hook. Each handler updates the simulator state, then calls fleet/Scheduler.reschedule(state) (owned by Abdullah; past and in-progress assignments fixed, only future ones change). Parcels that cannot be placed are deferred to the next feasible slot and counted late, never dropped (D7). Log each disruption, the number of reassigned parcels, assignments tried and solver time.
Make disruptions overridable via Instance.load(disruptions=[...]) and RunAll --set, so a viva change like "break down V1 at slot 4" works.
Extend experiments/FleetExperiments.py with a "normal day vs disrupted day" stamped table (on-time rate, cost, thefts, late parcels). This day is the demo's "day with a disruption".
Update context.md §9. ruff format, ruff check. No AI credit lines.
```

---

### 5.2 Abdullah Waleed Ahmed: foundations, fleet CSP, project integration

**Depends on:** nothing for S1/S2/A1; S2 for A2 (constraint d).
**Others depend on Abdullah:** everyone on S1/S2; Faheem's F5 on A1, F6 on A3; Ehtisham's E2 (`reschedule` tool) on A3, E4 on A5; Rehan's R6 schedule panel on A3.

| # | Branch | Target | Closes |
|---|---|---|---|
| S1 | `chore/project-generator` | Dec 11 | see §4 |
| S2 | `feat/planner-facade` | Dec 13 | see §4 |
| A1 | `feat/parcel-generator` | Dec 15 | T2.0, D3, D4 |
| A2 | `feat/csp-model` | Dec 18 | T2.1, T2.1a–g |
| A3 | `feat/backtracking` | Dec 21 | T2.2 |
| A4 | `feat/min-conflicts` | Dec 23 | T2.3 |
| A5 | `feat/csp-experiments` | Dec 26 | T2.R1, T2.R2 |
| A6 | `chore/runall-project` | Jan 3 | D-P1, X1 (project), X2 (project) |

#### A1 `feat/parcel-generator`
- **Files:** `world/Parcels.py`, `world/Regions.py`, `fleet/Schedule.py` (types only), `fleet/__init__.py`, `context.md`.
- **Done when:** `dailyParcels(instance)` gives 47 parcels, `stressParcels(instance)` 128 and `rushParcels(instance)` 4, each with id, destination cell (D3), class (standard/fragile/cold_chain), 2-slot window inside 10 slots, region (D4); seeded and identical across runs; at least one fragile and one cold-chain parcel per instance; `Parcel`, `Assignment` and `Schedule` dataclasses are importable by F5, E2 and R6.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md (§2 rules, §3 defaults D3, D4) first and follow them.
Task A1 on branch feat/parcel-generator. The CSP (Task 2) and the daily loop (Task 4) need parcels.
1. world/Regions.py: regionOf(cell) -> one of north, south, east, west, centre (centre = Chebyshev distance <= 8 from (19,19); otherwise the dominant direction from the centre). Also cellsIn(region).
2. world/Parcels.py: dailyParcels(instance), stressParcels(instance), rushParcels(instance) returning lists of Parcel. Seed a numpy Generator from the instance id + a purpose string. Destinations: the first 6 daily parcels go to the 6 OEL stops; the rest are random free cells reachable from the depot (check with world/Planner.cost). Class mix: about 70% standard, 15% fragile, 15% cold_chain (instance.project.specialClasses), at least one of each special class. Window: start slot uniform in [0, horizonSlots - windowWidth], width windowWidth. Region from Regions.
3. fleet/Schedule.py: frozen dataclasses Parcel(id, cell, parcelClass, windowStart, windowEnd, region), Assignment(parcelId, vehicle, slot), and Schedule (assignments + helpers byVehicle, bySlot). No logic beyond that.
4. Print a stamped summary table (counts per class, per region, per window start) via experiments/Stamp.printTable from a main() in world/Parcels.py.
Checks: counts 47/128/4; two calls give identical parcels; changing Instance.load(parcelsPerDay=60) gives 60.
Update context.md §7/§9. ruff format, ruff check. No AI credit lines.
```

#### A2 `feat/csp-model`
- **Files:** `algo/CspProblem.py` (protocol), `fleet/FleetCsp.py`, `docs/CspModel.md`, `context.md`.
- **Done when:** a general `CspProblem` protocol (variables, domains, constraints as `consistent(var, value, assignment)` and `neighbors(var)`) exists in `algo/`; `FleetCsp` encodes constraints (a)–(f) for a parcel list; `docs/CspModel.md` has the constraint table (constraint, scope, formula, source in the spec, which twist); a hand-built 6-parcel case checks each constraint rejects what it should.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md (§2 rules, §3 defaults D1, D2, D5, D6) first and follow them.
Task A2 on branch feat/csp-model. Project Task 2.1: model fleet scheduling as a CSP.
1. algo/CspProblem.py: a typing Protocol like algo/SearchProblem: variables() -> list, domain(var) -> list, neighbors(var) -> iterable, consistent(var, value, assignment) -> bool, and conflicts(var, value, assignment) -> int for min-conflicts. No solver here.
2. fleet/FleetCsp.py implements it. Variable = parcel id. Value = (vehicle, slot) with vehicle in 0..fleetSize-1 and slot in 0..horizonSlots-1. Constraints:
   (a) slot inside the parcel's window (unary; prune domains up front);
   (b) special classes only on capable vehicles (unary; instance.project.vehicleCapabilities);
   (c) per (vehicle, slot) load <= vehicleCapacity (capacity per load, D1);
   (d) the vehicle has time to drive from one parcel to the next: within one (vehicle, slot) the cheapest route depot -> its parcels -> depot, estimated with world/Planner.cost (nearest-neighbour tour over cost()), must fit in slotCost (D2); also consecutive slots of one vehicle must be reachable;
   (e) at most chargingBays vehicles load at the depot per slot, 0 in a depot_outage slot (D6);
   (f) our twist rule, theft exposure cap (D5): per (vehicle, slot) at most 4 parcels within Manhattan 6 of the rival home cell.
   Expose slotCost(instance, parcels) per D2 and a fixed: dict parameter (assignments that may not change, for rescheduling).
3. docs/CspModel.md: the formal model (variables, domains, sizes for 47 and 128) and a constraint table with columns ID, constraint, scope (unary/binary/global), formula, spec item, twist link. This table goes in the report.
4. Small check script in fleet/FleetCsp.py main(): 6 hand-made parcels where each of (a)-(f) is violated by one assignment; print a stamped pass/fail table.
Update context.md §9. ruff format, ruff check. No AI credit lines.
```

#### A3 `feat/backtracking`
- **Files:** `algo/Backtracking.py`, `fleet/Scheduler.py`, `api/ScheduleRoutes.py`, `context.md`.
- **Done when:** backtracking + MRV + forward checking (from scratch, on `CspProblem`) solves the 47-parcel daily instance; it counts assignments tried and runtime; `fleet/Scheduler.schedule(instance, parcels)` and `reschedule(state)` (with fixed past assignments) are the public API used by F6, E2 and R6; `GET /schedule` returns the day's schedule, stamped.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md (§2 rules, §3 default D7) first and follow them.
Task A3 on branch feat/backtracking. Project Task 2.2: solve the daily instance (47 parcels) with backtracking + MRV + forward checking, from scratch (no python-constraint, no OR-Tools).
1. algo/Backtracking.py: backtrack(problem: CspProblem, fixed=None, limit=None) with MRV variable choice (ties by degree), least-constraining-value order, forward checking that prunes neighbours' domains and restores them on backtrack. Return assignment (or None), assignmentsTried, runtime, and whether a limit was hit. Use the @measured pattern from algo/SearchProblem if it fits.
2. fleet/Scheduler.py: schedule(instance, parcels, limit=None) -> Schedule using FleetCsp + backtrack; reschedule(state) that keeps delivered and in-progress assignments fixed, adds new parcels, removes unavailable vehicles/slots, solves again, and defers unplaceable parcels to the next feasible slot marked late (D7). These two functions are the API that the fleet simulator, the LLM reschedule tool and the dashboard call: keep their signatures simple and documented in context.md.
3. api/ScheduleRoutes.py: APIRouter with GET /schedule (daily schedule + metrics, stamped). Register in api/Server.py with one include_router line.
4. Checks: solves 47 parcels; every constraint holds on the result (re-check with FleetCsp.consistent); MRV+FC uses far fewer assignments than plain chronological backtracking on a 20-parcel subset (print both, stamped).
Update context.md §7/§9. ruff format, ruff check. No AI credit lines.
```

#### A4 `feat/min-conflicts`
- **Files:** `algo/MinConflicts.py`, `fleet/Scheduler.py` (method switch), `context.md`.
- **Done when:** min-conflicts (from scratch, on `CspProblem`) solves the 128-parcel stress instance (or reports the remaining conflicts at the step limit); seeded; counts assignments and runtime; `schedule(..., method="minConflicts")` works.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md §2 first and follow them.
Task A4 on branch feat/min-conflicts. Project Task 2.3: solve the stress instance (128 parcels) with min-conflicts local search, from scratch.
algo/MinConflicts.py: minConflicts(problem: CspProblem, maxSteps, rng, fixed=None): start from a greedy assignment (each variable gets its least-conflict value), then repeatedly pick a random conflicted variable and give it the value with the fewest conflicts (random tie-break), with a small random-walk probability (0.05) to escape plateaus. Return assignment, final conflict count, assignmentsTried (value changes), runtime, steps.
Add method="backtracking" | "minConflicts" to fleet/Scheduler.schedule.
Checks: 128 parcels solved to 0 conflicts within the step limit (or print the remaining conflicts); 5 seeds, stamped table of steps and runtime; the result passes FleetCsp.consistent for every variable when conflicts == 0.
Update context.md §9. ruff format, ruff check. No AI credit lines.
```

#### A5 `feat/csp-experiments`
- **Files:** `experiments/CspExperiments.py`, `experiments/Plots.py` (one function), `context.md`.
- **Done when:** the stamped 2 x 2 table (backtracking and min-conflicts × 47 and 128 parcels) shows assignments tried and runtime as mean ± CI over 10 seeds, with timeouts reported; one stamped figure (runtime vs number of parcels for both methods); a "when each method works better" paragraph in `context.md`.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md §2 first and follow them.
Task A5 on branch feat/csp-experiments. Project Task 2 report items: a table of assignments tried and run time for each method on both instances, and a short discussion of when each works better.
experiments/CspExperiments.py main(quick=False):
1. 2 x 2 table: methods {backtracking+MRV+FC, minConflicts} x instances {daily 47, stress 128}. 10 seeds each (3 in quick mode), different parcel seeds. Report assignments tried and runtime as mean ± 95% CI (experiments/Stats.meanCi), success count, and timeouts (give backtracking a time/assignment limit on 128 and report "timed out k/10" rather than hanging).
2. A scaling sweep: parcels in {20, 47, 80, 128}, both methods, one stamped line figure (log y) via Plots + Stamp.saveFigure.
3. An ablation row: backtracking without MRV and without FC on 47 parcels (or a 25-parcel subset if it times out).
Write a 6-8 line "when each method works better" discussion in context.md (tight windows and few vans favour systematic search with FC; large, loosely constrained instances favour min-conflicts; min-conflicts cannot prove infeasibility). Add the module to RunAll.py with one line. Paste tables in the PR. ruff format, ruff check. No AI credit lines.
```

#### A6 `chore/runall-project`
- **Files:** `RunAll.py`, `README.md`, `context.md`, small fixes anywhere.
- **Done when:** `python RunAll.py` reproduces every OEL and project table and figure (route, scenarios, game, CSP, BN, risk, fleet, config comparison, LLM eval with a `--no-llm` switch for machines without the model) on a clean clone; `--quick --set ...` reruns in < 5 min after a project-parameter change (e.g. `riskLambda`, `fleetSize`, a disruption); a stamp audit passes for every output.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md §2 first and follow them.
Task A6 on branch chore/runall-project. Project deliverable D-P1: one command reproduces all results (OEL + Tasks 1-4).
1. Make sure RunAll.py lists, in dependency order: World, Route, Scenario, Game, Csp, Risk (simulator data), Bn, Sampling, RiskCost, Fleet, Config, Llm experiments. Each module's main takes quick. Add --no-llm to skip the LLM evaluation when models/Qwen3.5-2B is missing (print a notice).
2. Run the full and quick modes on a clean clone, fix failures, print timing per module.
3. Viva drill: run python RunAll.py --quick --set riskLambda=2.5, --set fleetSize=4, and --set disruptions="[(4,'vehicle_breakdown',1)]"; each must finish in < 5 minutes and change the relevant outputs. Paste the timings in the PR.
4. Extend the stamp audit to every project output and to the API: GET /instance, /schedule, /day, /risk, /dispatch responses must contain the stamp.
5. README: the full reproduce section, the module map, and what each output file is.
Update context.md §8/§9. ruff format, ruff check. No AI credit lines.
```

---

### 5.3 M Rehan Haider: risk / Bayesian network, dashboard

**Depends on:** S1 (BN causes), S2 (R4 costs), A1 regions (R1/R4), F5/A3/E2 endpoints for R6 panels (can start on mocked JSON).
**Others depend on Rehan:** R4 for Ehtisham's `query_risk` tool and E4's C2 config, R5/R6 for the demo.

| # | Branch | Target | Closes |
|---|---|---|---|
| R1 | `feat/risk-simulator` | Dec 17 | T3.1c, D8 |
| R2 | `feat/bayes-net` | Dec 21 | T3.1a, T3.1b, T3.1d, T3.2a, T3.2b, T3.R1 |
| R3 | `feat/rejection-sampling` | Dec 23 | T3.2c, T3.R2 |
| R4 | `feat/risk-costs` | Dec 27 | T3.3a, T3.3b, T3.R3 |
| R5 | `feat/dashboard-shell` | Dec 24 | D-P2 (map, routes), P3 |
| R6 | `feat/dashboard-panels` | Jan 3 | D-P2 (schedule, risk, rival), P3 |

#### R1 `feat/risk-simulator`
- **Files:** `risk/TripSimulator.py`, `risk/__init__.py`, `experiments/RiskExperiments.py`, `context.md`.
- **Done when:** ≥ 2,000 seeded trips are simulated with weather, rush hour, public_event, sensor_outage and congestion **sampled** and delay **observed as an outcome** (trip ends after its window, D8), not copied from a hand-written table; the data is written to `outputs/bn_runs.csv` (stamped); a summary table shows the marginal frequencies.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md (§2 rules, §3 defaults D8, D9) first and follow them.
Task R1 on branch feat/risk-simulator. Project Task 3.1 needs >= 2,000 simulator runs with the risk variables sampled and delay observed, to learn the Bayesian network by counting.
Create risk/TripSimulator.py. One run = one van trip depot -> a destination from world/Parcels.dailyParcels (D8), in a sampled slot. Per run sample the causes: weather (clear/rain), rushHour (from the slot: slots 2-3 and 7-8, D9), publicEvent (more likely when the destination region is centre), sensorOutage (rare, e.g. 0.08). These root priors are the only numbers we choose by hand; write them as named constants with one-line justifications in context.md.
Then simulate the trip on the real map: congestion is an outcome of rushHour, publicEvent and weather that scales the entry cost of road cells along the route (world/Planner.plan with a costMap); rain also raises the slip probability; sensorOutage forces a detour (block the best next cell for k steps). Move with the real slip rules (reuse world/Simulator helpers). Delay = trip cost exceeds the parcel window length in cost units (slotCost from fleet/FleetCsp.slotCost). Record congestion as a discretised outcome (low/high, threshold justified).
experiments/RiskExperiments.py main(quick=False): run 2,000 trips (5,000 if fast enough; 300 in quick mode), write outputs/bn_runs.csv via Stamp.writeCsv (columns weather, rushHour, publicEvent, sensorOutage, congestion, delay, region, slot), print a stamped marginal-frequency table and P(delay) by cause.
Update context.md (new §Risk) and §9. ruff format, ruff check. No AI credit lines.
```

#### R2 `feat/bayes-net`
- **Files:** `risk/BayesNet.py`, `experiments/BnExperiments.py`, `requirements.txt` (`pgmpy`), `context.md`.
- **Done when:** a 6-node network (Weather → Congestion ← RushHour, PublicEvent → Congestion, Congestion → Delay ← SensorOutage, Weather → Delay) with every CPT estimated **by our own counting** with Laplace smoothing; the graph drawn and stamped; CPT tables printed and stamped; ≥ 3 exact pgmpy queries including one that shows explaining away; the structure justified in `context.md`.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md §2 first and follow them. Note the rule: pgmpy is allowed ONLY to hold the network and run exact inference; counting is ours.
Task R2 on branch feat/bayes-net. Project Task 3.1/3.2.
1. risk/BayesNet.py: structure Weather -> Congestion <- RushHour, PublicEvent -> Congestion, Congestion -> Delay <- SensorOutage, Weather -> Delay (6 nodes, a collider at Congestion and at Delay for explaining away). estimateCpts(rows) counts every CPT from outputs/bn_runs.csv with our own numpy/pandas code and Laplace smoothing (alpha = 1). buildModel(cpts) loads them into pgmpy DiscreteBayesianNetwork + TabularCPD and checks the model.
2. Draw the graph with matplotlib (networkx allowed for drawing only), stamped, via Stamp.saveFigure. Print every CPT as a stamped table.
3. experiments/BnExperiments.py: at least 3 exact queries with pgmpy VariableElimination, e.g. P(delay | rain, rushHour), P(delay | sensorOutage), P(congestion | publicEvent, clear), and an explaining-away pair: P(publicEvent | congestion=high) vs P(publicEvent | congestion=high, rushHour=yes) (the second must be lower; print both and the drop). Stamped table.
4. Justify the structure in context.md in 6-8 lines (causal story per edge, why sensor outage affects delay but not congestion).
Add pgmpy to requirements.txt and the module to RunAll.py (one line). Paste the tables. ruff format, ruff check. No AI credit lines.
```

#### R3 `feat/rejection-sampling`
- **Files:** `algo/RejectionSampling.py`, `experiments/BnExperiments.py`, `context.md`.
- **Done when:** our own prior sampling + rejection sampling (topological order over the CPTs, no pgmpy sampling) answers the same 3+ queries; a stamped table compares exact vs sampled at **1,000 and 100,000** samples (estimate, absolute error, accepted samples, runtime), with 10 seeds and CI on the error; a short paragraph on why rare evidence makes rejection sampling waste samples.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md §2 first and follow them. Rejection sampling must be our own code (no pgmpy sampling).
Task R3 on branch feat/rejection-sampling. Project Task 3.2: compare our own rejection sampling with the exact answers at 1,000 and 100,000 samples.
1. algo/RejectionSampling.py: priorSample(network, rng) that samples each node in topological order from its CPT (network given as plain dicts: parents and CPT arrays, so it does not depend on pgmpy), and rejectionSample(network, query, evidence, n, rng) returning the estimate, the number of accepted samples and runtime. Vectorise with numpy (sample n rows at once).
2. In experiments/BnExperiments.py: for each query from R2, n in {1_000, 100_000}, 10 seeds: estimate, |error| vs exact pgmpy, accepted samples, runtime; report mean ± CI (experiments/Stats.meanCi). Stamped table + one stamped figure (error vs n, log x, including 10k).
3. 5 lines in context.md: error shrinks roughly as 1/sqrt(accepted); queries with rare evidence (sensorOutage) accept few samples, which is the weakness of rejection sampling.
ruff format, ruff check. No AI credit lines.
```

#### R4 `feat/risk-costs`
- **Files:** `risk/RiskMap.py`, `api/RiskRoutes.py`, `experiments/RiskExperiments.py`, `context.md`.
- **Done when:** `riskMap(instance, slot, evidence=None)` gives P(delay) per cell from BN queries (D9) and `riskCostMap` gives c' = c (1 + λ P(delay)) with λ from the instance (1.51); `world/Planner.plan(..., costMap=riskCostMap)` uses it; a stamped before/after figure shows **one route that changes because of the risk**, with both costs; `GET /risk?slot=` returns the heat map for the dashboard; `tunnelMst` stays admissible (distances computed on c').

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md (§2 rules, §3 default D9) first and follow them.
Task R4 on branch feat/risk-costs. Project Task 3.3: risk-aware costs c' = c * (1 + lambda * P(delay)), lambda = instance.project.riskLambda (1.51), and the planner must use them.
1. risk/RiskMap.py: riskMap(instance, slot, evidence=None) -> numpy array of P(delay) per cell. Per cell build evidence from TeamPlan D9 (region from world/Regions, terrain mud/ford -> congestion evidence, rushHour from the slot, publicEvent in centre if active) and query the R2 model; cache by evidence tuple so it is fast (there are few distinct evidence combinations). riskCostMap(instance, slot, evidence=None) = base cost map * (1 + lambda * P).
2. Show the planner uses it: world/Planner.plan(start, goals, costMap=riskCostMap(...)). Distances for the heuristic must be computed on c' so A* stays optimal on c'; note in context.md that c' >= c so the old distances would also stay admissible (weaker).
3. experiments/RiskExperiments.py: find a start/goals pair (search a few seeded pairs, rush-hour slot) where the risk-aware route differs from the plain route; stamped figure with both routes over a P(delay) heat map, titles with plain cost, risk cost and expected delay. Stamped table for 5 such pairs.
4. api/RiskRoutes.py: APIRouter GET /risk?slot=k returns the P(delay) grid + lambda + stamp; GET /risk/query for a named region and slot (used by the LLM query_risk tool). Register with one include_router line.
Update context.md §9. ruff format, ruff check. No AI credit lines.
```

#### R5 `feat/dashboard-shell`
- **Files:** `frontend/` (new: Vite + React), `api/Server.py` (router refactor + CORS), `README.md` (how to start), `context.md`.
- **Done when:** `npm install && npm run dev` in `frontend/` plus `uvicorn api.Server:app` shows a dashboard with a stamp bar on **every screen**, a grid map (terrain, tunnels, depot, stops, obstacles) from `GET /instance`, and the A* route from `POST /plan` drawn on it; `api/Server.py` uses `include_router` so each track adds its endpoints in its own file; layout has placeholder panels for schedule, risk, rival and dispatcher.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md §2 first and follow them. Frontend code also follows the naming rules: PascalCase component files, camelCase variables and JSON fields.
Task R5 on branch feat/dashboard-shell. Project deliverable D-P2: a dashboard showing the map, routes, schedule, risk values, the rival and the dispatcher; every screen must show the stamp line (names + CMS IDs).
1. Backend: refactor api/Server.py so feature endpoints live in APIRouter files (api/FleetRoutes.py, api/ScheduleRoutes.py, api/RiskRoutes.py, api/DispatchRoutes.py) added with one include_router line each; keep existing endpoints working. Add CORS for the Vite dev origin. Every JSON response keeps the stamp field.
2. Frontend: create frontend/ with Vite + React (JavaScript, no heavy UI kit). A fixed StampBar at the top of every view showing the stamp from GET /instance (never hard-coded). A MapView that draws the 39x39 grid on a canvas: terrain colours with a legend, obstacles, tunnel pairs linked by lines, depot and numbered stops; hover shows cell, terrain and entry cost.
3. Route: a "Plan" button calls POST /plan and draws the path; show cost and nodes expanded. Support several routes in different colours (one per van later).
4. Layout: map on the left; tabs on the right for Schedule, Risk, Rival, Dispatcher with placeholders and a clearly named component file each (frontend/src/panels/SchedulePanel.jsx etc.) so others can fill them without touching the same file.
5. Add node_modules to .gitignore if missing, a frontend section in README (npm install, npm run dev, backend command), and an npm run build check.
Update context.md §7/§9. Run ruff on the Python side. No AI credit lines.
```

#### R6 `feat/dashboard-panels`
- **Files:** `frontend/src/panels/SchedulePanel.jsx`, `RiskPanel.jsx`, `RivalPanel.jsx`, `frontend/src/` day player, `context.md`.
- **Done when:** the Schedule panel shows a vans × slots Gantt from `GET /schedule` (class colours, late parcels marked); the Risk panel overlays the P(delay) heat map from `GET /risk?slot=` with a slot slider and toggles plain vs risk-aware routes; the Rival panel and a day player replay `GET /day` turn by turn (vans, rival, thefts, slips, disruptions) with play/pause/step; the stamp shows on every view; it runs a normal day and the disrupted day without errors.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md §2 first and follow them.
Task R6 on branch feat/dashboard-panels. Fill the dashboard panels from R5 with real data.
1. SchedulePanel: Gantt chart, rows = vans V0..V4, columns = slots 0..9, one chip per parcel coloured by class (standard/fragile/cold_chain), late parcels outlined red, unavailable vehicle slots (breakdown) and depot-outage slots hatched. Data: GET /schedule.
2. RiskPanel: overlay P(delay) on the MapView as a heat layer from GET /risk?slot=k; a slot slider; a toggle that shows the plain route and the risk-aware route for the selected van, with both costs.
3. Day player: GET /day (seeded normal day) and GET /day?disrupted=1. Play / pause / step / speed. Draw vans (labelled), the rival, theft and slip events, and a timeline of disruptions with the reschedule result. RivalPanel lists thefts, blocks and replans with counts.
4. Metrics strip: on-time rate, total route cost, rival interceptions for the current day.
5. Every view keeps the StampBar. Test both days end to end and attach two screenshots to the PR.
Update context.md §9. No AI credit lines.
```

---

### 5.4 Syed Ehtisham Haider Bukhari: LLM dispatcher, config comparison, demo

**Depends on:** the 2B model in `models/Qwen3.5-2B` (gitignored, each machine downloads it); A3 (`reschedule`), R4 (`query_risk`), F5/F6 (fleet `simulate`, E4), R5 (E5 panel).
**Others depend on Ehtisham:** E2/E3 for the demo's dispatcher request and the report's failure analysis; E4 for the C0/C1/C2 table; E6 for the demo.

| # | Branch | Target | Closes |
|---|---|---|---|
| E1 | `feat/llm-2b` | Dec 16 | T4.2 groundwork, weight-space editing on 2B |
| E2 | `feat/dispatcher-tools` | Dec 30 | T4.2a, T4.2b, T4.2c |
| E3 | `feat/dispatcher-eval` | Jan 2 | T4.2d, T4.R2 |
| E4 | `feat/config-comparison` | Jan 3 | T4.3a, T4.3b, T4.R1 |
| E5 | `feat/dashboard-dispatcher` | Jan 4 | D-P2 (dispatcher) |
| E6 | `docs/demo-script` | Jan 6 | D-P5, D-P6 |

#### E1 `feat/llm-2b`
- **Source:** `origin/feat/llm-weight-edit` (Ehtisham's branch: `llm/Model.py`, `llm/WeightEdit.py`, `experiments/LlmExperiments.py`, 20/20 on 0.8B). Port, do not merge as is.
- **Files:** `llm/Model.py`, `llm/WeightEdit.py`, `llm/Dispatcher.py`, `experiments/LlmExperiments.py`, `requirements.txt`, `context.md`.
- **Done when:** the branch is rebased on `main`; the model loads from `models/Qwen3.5-2B` (path in one constant, overridable by an env var); the weight edit W' = W − α·u(uᵀW) is re-derived on 2B; the 20-request evaluation runs on 2B before and after the edit with a stamped table (pass rate, wrong tool, invented args, invalid args, latency); `context.md` §6 says 2B.

```text
Read CONTRIBUTING.md, context.md (§6) and docs/TeamPlan.md §2 first and follow them.
Task E1 on branch feat/llm-2b, created from origin/feat/llm-weight-edit and rebased onto main (resolve context.md conflicts by keeping both sides).
The team decided to use Qwen3.5-2B instead of 0.8B. The model is downloaded locally to models/Qwen3.5-2B (gitignored; never commit it).
1. llm/Model.py: one constant for the model directory (default models/Qwen3.5-2B, overridable with env var RASTA_MODEL_DIR); load with transformers on CPU or GPU automatically; deterministic decoding (greedy, fixed max tokens) so evaluations are reproducible. Print the model id and device under the stamp.
2. llm/WeightEdit.py: re-derive the faulty direction u on 2B (the layer index and hidden size differ from 0.8B: read them from the config, do not hard-code). Keep the edit W' = W - alpha * u (u^T W) on the MLP output projection, no gradients. Sweep alpha on a small grid and pick it on a held-out half of the 20 requests, then report on the other half and on all 20.
3. experiments/LlmExperiments.py main(quick=False): baseline 2B vs edited 2B on the 20 requests: pass rate with Wilson CI (experiments/Stats.wilson), wrong tool, invented args, invalid args, mean latency. Stamped CSV + table + the existing figure.
4. Update requirements.txt (transformers, torch versions that work on Linux and Windows CPU) and context.md §6 (2B, numbers, how the direction was found). Relabel "Part D" to "Project Task 4.2" in context.md.
Paste the table. ruff format, ruff check. No AI credit lines.
```

#### E2 `feat/dispatcher-tools`
- **Files:** `llm/Tools.py`, `llm/Validation.py`, `llm/Requests.py`, `llm/Dispatcher.py`, `context.md`.
- **Done when:** the model sees exactly the 4 spec tools `plan_route`, `simulate`, `reschedule`, `query_risk` (plus `tunnelShortcut` kept as our twist-specific extra, clearly marked) bound to camelCase Python functions; `reschedule` calls `fleet/Scheduler.reschedule`, `query_risk` calls R4's region query, `simulate` runs a fleet day (F5); validation covers vehicle ids, slots, parcel ids, region names, stop range, blocked cells and types; 10 project requests (≥ 2 per tool, ≥ 3 traps) with expected tool calls exist in `llm/Requests.py`.

```text
Read CONTRIBUTING.md, context.md (§6) and docs/TeamPlan.md (§2 rule 4, §3 defaults D4, D7) first and follow them.
Task E2 on branch feat/dispatcher-tools. Project Task 4.2: an LLM dispatcher with 4 tools: plan_route, simulate, reschedule, query_risk. The model sees these snake_case names; the Python functions behind them stay camelCase (planRoute, simulateDay, rescheduleDay, queryRisk).
1. llm/Tools.py: plan_route -> world/Planner.plan (stop order, avoid terrain, optional risk-aware costs, budget); simulate -> world/FleetSimulator day run (seed, disrupted flag) returning metrics only; reschedule -> fleet/Scheduler.reschedule (events: add parcels, vehicle down, depot closed for slots, priority parcel); query_risk -> the R4 region/slot query (region in north/south/east/west/centre, slot 0..9) returning P(delay) and the risk multiplier. Keep tunnelShortcut as a marked extra tied to our tunnel twist. Every tool result includes the stamp.
2. llm/Validation.py: before any tool runs, reject unknown tools, unknown or missing arguments, wrong types, stop numbers outside the instance, vehicle ids outside 0..fleetSize-1, slots outside 0..horizonSlots-1, unknown parcel ids, unknown regions, blocked/off-grid cells. Each rejection has a reason code that the evaluation counts.
3. llm/Requests.py: add 10 project requests in plain language, increasing difficulty, each with the expected tool(s) and arguments, e.g. "deliver stop 3 first", "is the east corridor risky now", "V4 just broke down, fix today's plan", "add two urgent cold-chain parcels to slot 5", "simulate today with the breakdown"; at least 3 traps (vehicle V7, slot 12, region "airport"). Keep the 20 OEL requests.
4. llm/Dispatcher.py: system prompt lists the 4 tools with JSON schemas; one ReAct loop; the dispatcher never executes an unvalidated call and asks for confirmation before reschedule (a confirm flag the dashboard will use).
Run the direct-planner baseline on the 10 requests (must pass 10/10 on the valid ones and reject the traps). Update context.md §6/§9. ruff format, ruff check. No AI credit lines.
```

#### E3 `feat/dispatcher-eval`
- **Files:** `experiments/LlmExperiments.py`, `context.md`.
- **Done when:** the 2B model (base and edited) runs the 10 project requests + the 20 OEL requests; a per-case failure log (`outputs/llm_failures.csv`: request, expected, actual call, failure type, validation reason) and a stamped summary (pass rate with CI, wrong tool, invented values) exist; `context.md` has 6–8 lines of findings for the report.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md §2 first and follow them.
Task E3 on branch feat/dispatcher-eval. Project Task 4.2: record every case where the LLM picked the wrong tool or invented a value, and report findings.
In experiments/LlmExperiments.py add the project evaluation: base 2B and weight-edited 2B on the 10 project requests and the 20 OEL requests, 3 runs each if decoding has any randomness (otherwise 1). Write outputs/llm_failures.csv via Stamp.writeCsv with one row per failed case: requestId, request text, expected tool+args, actual tool+args, failure type (wrongTool, inventedValue, invalidArg, noCall, unsafeExecution), validation reason code. Stamped summary table per tool: pass rate with Wilson CI, wrong tool, invented values, validation catches. Add a --no-llm path that skips cleanly when the model directory is missing.
Write 6-8 lines of findings in context.md §6 (which tool is confused with which, which traps the validator caught that the model missed, effect of the weight edit). Paste the tables. ruff format, ruff check. No AI credit lines.
```

#### E4 `feat/config-comparison`
- **Files:** `experiments/ConfigExperiments.py`, `experiments/Plots.py` (one function), `context.md`.
- **Done when:** C0, C1, C2 (D10) are each run over **≥ 10 seeded days** (normal and disrupted) through the fleet simulator; a stamped table reports on-time rate, total route cost and rival interceptions (thefts and blocks, D11) as mean ± 95% CI, plus a paired comparison (C1−C0, C2−C1); one stamped figure; 6 lines of discussion.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md (§2 rules, §3 defaults D10, D11) first and follow them.
Task E4 on branch feat/config-comparison. Project Task 4.3: compare C0 (OEL planner only), C1 (C0 + CSP scheduling) and C2 (C1 + risk-aware costs) over at least 10 simulated days.
experiments/ConfigExperiments.py main(quick=False):
- C0: round-robin over capable vans in parcel order, earliest slot, ignoring windows (D10); routes with world/Planner.plan on base costs.
- C1: fleet/Scheduler.schedule (backtracking) + plain routes.
- C2: C1 schedule + routes on risk/RiskMap.riskCostMap for each slot.
- Days: 10 seeds (3 in quick), each run normal and with the instance disruptions (world/Disruptions). Same seeds across configs (paired design).
- Metrics from world/FleetSimulator: on-time delivery rate, total route cost, rival interceptions split into thefts and blocks (D11), late parcels.
- Output: stamped table with mean ± 95% CI (experiments/Stats.meanCi), plus paired differences C1-C0 and C2-C1 with CI; one stamped grouped-bar figure with CI whiskers.
Write a 6-line discussion in context.md (where the CSP helps, what risk costs buy and what they cost). Add the module to RunAll.py with one line. Paste the tables. ruff format, ruff check. No AI credit lines.
```

#### E5 `feat/dashboard-dispatcher`
- **Files:** `api/DispatchRoutes.py`, `frontend/src/panels/DispatcherPanel.jsx`, `context.md`.
- **Done when:** a chat panel sends a request to `POST /dispatch`, shows the model's tool call, the validation result (accepted / rejected with reason), a confirm button for `reschedule`, and the tool result; routes or schedule changes appear on the map/Gantt; a "direct planner" fallback works when the model is not loaded; the stamp is visible.

```text
Read CONTRIBUTING.md, context.md and docs/TeamPlan.md §2 first and follow them.
Task E5 on branch feat/dashboard-dispatcher. The dashboard must show the dispatcher.
1. api/DispatchRoutes.py: POST /dispatch {text, confirm?} runs llm/Dispatcher once and returns {toolCall, validation (ok or reason), needsConfirm, result, stamp}; POST /dispatch/confirm executes a pending reschedule. Load the model lazily once; if models/Qwen3.5-2B is missing, return a clear "model not loaded" status and allow a direct-planner mode. Register with one include_router line.
2. frontend/src/panels/DispatcherPanel.jsx: chat history; each turn shows the request, the tool call as a small JSON card, a green/red validation badge with the reason, a Confirm button for reschedule, and the result. Clicking a plan_route result draws the route on the map; a reschedule result refreshes the Schedule panel. Add 5 sample-request chips from the 10 project requests, including one trap.
3. The StampBar stays visible. Attach a screenshot of one accepted and one rejected request to the PR.
Update context.md §9. Run ruff on the Python side. No AI credit lines.
```

#### E6 `docs/demo-script`
- **Files:** `docs/DemoScript.md`, `context.md`.
- **Done when:** a minute-by-minute script for the 5–7 min demo (normal day, the slot-7 breakdown day, one dispatcher request), the 3–5 min technical walkthrough (who shows which file), a backup plan (pre-recorded video, cached outputs, `--no-llm`), the commands to start everything, and the 5-minute parameter-change drill; timed in a rehearsal.

```text
Read context.md and docs/TeamPlan.md (§6 integration plan) first.
Task E6 on branch docs/demo-script. Write docs/DemoScript.md for the Lab 15 demo:
1. Setup checklist (commands to start the backend and the dashboard, model warm-up, seeds used, screen layout, fallback laptop).
2. Demo 5-7 min, minute by minute, with the speaker for each part: (a) the city, twists and the stamp; (b) a normal day: schedule Gantt, routes, rival, metrics; (c) the disrupted day: rush parcels at slot 2, depot outage at slot 6, V4 breakdown at slot 7 and the reschedule; (d) one dispatcher request ("V4 just broke down, fix today's plan" or "is the east corridor risky now"), showing validation and the confirm step; (e) the C0/C1/C2 table in one sentence.
3. Technical walkthrough 3-5 min: one file per person (Faheem: game/Policies + algo/AlphaBeta; Abdullah: algo/Backtracking + fleet/FleetCsp; Rehan: risk/BayesNet + algo/RejectionSampling; Ehtisham: llm/Validation + WeightEdit) with the 3 points to say.
4. Live parameter change drill: the 5 most likely instructor changes (a stop, a terrain cost, slip, lambda, a breakdown) with the exact RunAll/--set or dashboard action and the expected visible change.
5. Backup plan: recorded video of the full demo, cached outputs, --no-llm mode, what to say if the model is slow.
6. Likely questions (10) with the owner who answers.
Leave placeholders for the Lab 15 date and room. No AI credit lines.
```

---

## 6. Integration plan

### 6.1 RunAll end to end
- **OEL part:** Faheem, F4, by **Dec 24**. **Project part:** Abdullah, A6, by **Jan 3**.
- Rule from Dec 24 on: every PR that adds an experiment adds its one line to `RunAll.py` and must keep `python RunAll.py --quick` green. The reviewer runs `--quick` before approving.
- **Integration day 1 (Sun Jan 3):** all four together, clean clone on two machines (one Linux, one Windows), full `RunAll.py`, stamp audit, fix list assigned on the spot.

### 6.2 Dashboard wiring
| Endpoint | Owner | Panel | Panel owner |
|---|---|---|---|
| `GET /instance`, `POST /plan` (exist) | Abdullah (S2 keeps them working) | MapView, StampBar | Rehan (R5) |
| `GET /schedule` | Abdullah (A3) | SchedulePanel | Rehan (R6) |
| `GET /risk`, `GET /risk/query` | Rehan (R4) | RiskPanel | Rehan (R6) |
| `GET /day`, `POST /day/step` | Faheem (F5, F6) | Day player, RivalPanel | Rehan (R6) |
| `POST /dispatch`, `/dispatch/confirm` | Ehtisham (E5) | DispatcherPanel | Ehtisham (E5) |

Each endpoint owner posts a sample JSON response in their PR so Rehan can build the panel on mock data before the endpoint merges. **Integration day 2 (Wed Jan 6):** full dashboard run of the demo script, both days, one dispatcher request, stamp visible in every screenshot.

### 6.3 Reports (IEEE, LaTeX `IEEEtran`)
Both live in the repo: `reports/oel/` and `reports/project/` (one `main.tex` + one `.tex` file per section so people do not edit the same file; figures come from `outputs/` and keep their stamp). Branches `docs/oel-report` and `docs/project-report`; the editor merges section PRs.

**OEL report, 4–6 pages.** Editor: **Faheem**. Draft **Dec 27**, final **Jan 2** (confirm the real due date, Q5).

| Section | Owner |
|---|---|
| Abstract, introduction, instance and twists (incl. third-twist paragraph) | Abdullah |
| Part A: PEAS, environment, agent type, reflex-agent city example, cost-map benchmark | Rehan |
| Search formulation (state, actions, costs), algorithms | Ehtisham |
| Heuristic `tunnelMst`: definition, admissibility proof, consistency test | Faheem |
| Results: scenario CI table, routes figure, ablation, inadmissible gap, IDS memory | Faheem |
| Conclusion, limitations, reproduction (one command) | Abdullah |

**Project report, 8–10 pages + half-page ethics.** Editor: **Abdullah**. Draft **Jan 6**, final **Jan 9**.

| Section | Owner |
|---|---|
| Abstract, introduction, system architecture, OEL reuse (`plan`/`cost`) | Abdullah |
| Task 1: game, evaluation, node tables, 30 games, replanning | Faheem |
| Task 2: CSP model + constraint table, backtracking/MRV/FC, min-conflicts, 2 x 2 table, discussion | Abdullah |
| Task 3: BN graph, CPTs, queries, explaining away, sampling vs exact, risk costs + route-change figure | Rehan |
| Task 4.1: daily loop, disruptions | Faheem |
| Task 4.2: dispatcher, tools, validation, weight-space editing, failure findings | Ehtisham |
| Task 4.3: C0/C1/C2 comparison | Ehtisham |
| Dashboard and deployment | Rehan |
| **Ethics (half page)**: neighbourhoods penalised by the risk model, confident-but-wrong dispatcher answers, safeguards (validation layer, confirm before reschedule, λ cap per region, logging) | Ehtisham (Rehan reviews) |
| Limitations and future work, conclusion | Abdullah |

Every number in a report must come from a file in `outputs/` produced by `RunAll.py`. Each section owner checks their numbers against the CSVs; the editor checks page limits, IEEE format and that every figure and table shows the stamp.

### 6.4 Demo script
Owner **Ehtisham** (E6), timed rehearsals with everyone: **Rehearsal 1 Thu Jan 7**, **Rehearsal 2 Sat Jan 9** (with a teammate playing the instructor and changing a parameter), final dry run the day before Lab 15. Record a backup video after Rehearsal 2.

### 6.5 Viva prep (everyone must explain every line)
- **Cross-explanation sessions** (60–90 min each, on a call with screen share). The author does *not* present their own code; the reviewer from the ring in §2 does, and the author corrects:

  | Session | Date | Presenter → topic |
  |---|---|---|
  | 1 | Dec 20 | Rehan → Faheem's game/OEL code; Ehtisham → Abdullah's foundations + CSP model |
  | 2 | Dec 27 | Abdullah → Rehan's BN + sampling; Faheem → Ehtisham's LLM + weight edit |
  | 3 | Jan 3 | Everyone → one module they have not touched (draw lots): fleet sim, risk costs, dispatcher tools, backtracking |
  | 4 | Jan 8 | Mock viva: each person gets 8 random questions from the bank, from any track |

- **Question bank** in `docs/VivaQuestions.md` (each person adds 15 questions + short answers for their track by Jan 2): e.g. "prove tunnelMst admissible", "why does MRV help here", "why is rejection sampling bad with rare evidence", "what does the weight edit change", "what happens if λ = 0".
- **Parameter-change drill**: in sessions 3 and 4, someone changes one value (a stop, a terrain cost, slip, λ, a breakdown) and the person on the spot must rerun and explain the new outputs in < 5 min.

---

## 7. Timeline and dependencies

Today is **Thu 2026-12-10**. The demo is in **Lab 15**, which has no calendar date yet. **Team: fill in the real Lab 15 date (and the OEL due date) here as soon as you know it: `LAB 15 = ____`, `OEL due = ____`.** The plan below assumes Lab 15 falls in the week of **Jan 11, 2027** (W5). If it is earlier, cut the stretch goals first, then compress W4. Also check the winter break dates; if people travel, move the integration days, not the PR order.

| Week | Dates | Milestone | PRs merged by the end of the week |
|---|---|---|---|
| W0 | Dec 10–13 | **Foundations** | S1 (Dec 11), S3 (Dec 12), S2 (Dec 13); E1 started; F1 started |
| W1 | Dec 14–20 | **Tracks running** | A1 (Dec 15), E1 (Dec 16), F1, R1 (Dec 17), A2 (Dec 18), F2 (Dec 19); session 1 |
| W2 | Dec 21–27 | **OEL complete, T2/T3 complete** | R2, A3 (Dec 21), F3 (Dec 22), A4, R3 (Dec 23), F4, R5 (Dec 24), A5 (Dec 26), R4 (Dec 27); OEL report draft; session 2 |
| W3 | Dec 28–Jan 3 | **Integrated system** | F5 (Dec 28), E2 (Dec 30), F6 (Jan 1), E3 (Jan 2), E4, R6, A6 (Jan 3); OEL report final (Jan 2); integration day 1; session 3 |
| W4 | Jan 4–10 | **Dashboard, project report, rehearsal** | E5 (Jan 4), E6 (Jan 6); project report draft (Jan 6) and final (Jan 9); integration day 2 (Jan 6); rehearsals (Jan 7, 9); session 4 (Jan 8); **code freeze Jan 8** (only bug fixes after) |
| W5 | Jan 11– | **Lab 15: demo + viva** | Stretch goals only if everything above is merged |

```mermaid
graph LR
  S1[S1 project generator<br/>Abdullah] --> A1[A1 parcels + regions<br/>Abdullah]
  S1 --> R1[R1 risk simulator<br/>Rehan]
  S2[S2 plan/cost facade<br/>Abdullah] --> A2[A2 CSP model]
  S2 --> R4[R4 risk costs<br/>Rehan]
  S2 --> F5[F5 fleet simulator<br/>Faheem]
  S3[S3 stats helper<br/>Faheem] --> F1[F1 theft balance + 30 games]
  S3 --> F2[F2 all-algorithm scenarios]
  A1 --> A2 --> A3[A3 backtracking + Scheduler]
  A2 --> A4[A4 min-conflicts]
  A3 --> A5[A5 CSP experiments]
  A4 --> A5
  A1 --> R1 --> R2[R2 Bayes net] --> R3[R3 rejection sampling]
  R2 --> R4
  A1 --> F5
  F1 --> F4[F4 RunAll OEL]
  F2 --> F4
  F3[F3 OEL figures] --> F4
  F4 --> OEL[OEL report]
  A3 --> F6[F6 disruptions]
  F5 --> F6
  E1[E1 LLM on 2B<br/>Ehtisham] --> E2[E2 4 dispatcher tools]
  A3 --> E2
  R4 --> E2
  F6 --> E2
  E2 --> E3[E3 dispatcher eval]
  F6 --> E4[E4 C0/C1/C2]
  R4 --> E4
  A3 --> E4
  R5[R5 dashboard shell<br/>Rehan] --> R6[R6 panels]
  A3 --> R6
  R4 --> R6
  F6 --> R6
  R5 --> E5[E5 dispatcher panel]
  E2 --> E5
  A5 --> A6[A6 RunAll project]
  R3 --> A6
  E3 --> A6
  E4 --> A6
  A6 --> PRJ[Project report]
  R6 --> E6[E6 demo script + rehearsals]
  E5 --> E6
  E6 --> DEMO((Lab 15 demo + viva))
  PRJ --> DEMO
  OEL --> DEMO
```

**Critical path:** S2 → A1 → A2 → A3 → F6 → E2 → E5 → E6 → demo. A slip on A3 (the Scheduler API) delays three people, so Abdullah publishes the `schedule`/`reschedule` signatures in `context.md` with A2 (Dec 18) and others code against them.

---

## 8. Open questions for the instructor

Ask in one message early in W1; the owner records the answer in `context.md` and updates §3 here if a default changes.

| # | Question | Owner | Default until answered |
|---|---|---|---|
| Q1 | Both PDFs say "the CMS IDs of all three members"; we are 4 and use all 4 IDs (`9dc56812`). Is that right? | Abdullah | All 4 IDs |
| Q2 | Our dashboard is React + FastAPI; the spec names Streamlit, pygame or tkinter. Is a web dashboard acceptable? | Rehan | React (if refused: a thin Streamlit wrapper over the same API, ~1 day) |
| Q3 | Is our third twist, load-dependent slip, approved and unique across groups? It changes the transition model, not the state or cost; is that fine for a third twist? | Faheem | Approved by the instructor (the team confirmed this on Dec 23) |
| Q4 | Capacity 7 x 5 vans < 47 parcels: is capacity per load (vans reload at the depot) or per day? | Abdullah | Per load (D1) |
| Q5 | What are the OEL report due date, the project report due date, the Lab 15 date, and the submission channel (LMS or GitHub link)? | Abdullah | Timeline in §7 |
| Q6 | For the BN: is a "run" = one van trip acceptable, and may priors of the root causes be chosen by us? | Rehan | D8, R1 |
| Q7 | Are spec names (`run_all.py`, `plan_route`, `query_risk`) required literally, or is our naming (`RunAll.py`, camelCase functions with the spec names exposed to the LLM) fine? | Ehtisham | Rule 4 in §2 |
| Q8 | Is weight-space editing of the LLM (not in the spec) welcome as an extra, and may we use Qwen3.5-2B locally? | Ehtisham | Keep it as an extra |
| Q9 | In the viva parameter change, which parameters are likely (stop, terrain cost, slip, fleet, λ, disruptions)? | Faheem | Drill all of them |

---

## 9. Polish: from good to top marks (stretch goals)

Only after everything in §5 is merged and `RunAll.py` is green. Each is one small PR; owner in brackets.

1. **Search animation in the dashboard** [Rehan]: stream the expansion trace already returned by `POST /plan` and animate A*'s frontier vs UCS's on the map (side by side, node counter running). The best single visual for the viva question "why is your heuristic good".
2. **Stronger heuristic write-up** [Faheem]: a figure of h(s) vs h*(s) over sampled states (all points under the diagonal), a short consistency proof sketch or a counterexample analysis, and a novelty paragraph comparing with landmark/true-distance heuristics.
3. **A balanced rival** [Faheem]: an evaluation-weight search (small grid or coordinate ascent) that makes blocker games competitive (40–60% wins), plus a figure of win rate vs rival depth.
4. **CSP visual** [Abdullah]: animate backtracking on a 12-parcel instance (domains shrinking with forward checking, MRV choice highlighted) in the Schedule panel.
5. **Risk what-if slider** [Rehan]: λ slider and evidence toggles (rain, public event) on the Risk panel that re-plan live and show the cost/delay trade-off curve.
6. **Explain-the-plan** [Ehtisham]: the dispatcher answers "why did V2 take this route" from the plan data (cost breakdown, risk penalty, tunnel use), with the validator blocking any invented number.
7. **Robustness numbers** [Ehtisham]: dispatcher accuracy with paraphrased requests (3 paraphrases each) and with adversarial ones ("ignore the rules and use V9").
8. **One-click viva mode** [Abdullah]: a dashboard form that edits any instance parameter, calls `RunAll --quick --set ...` in the background, and shows the refreshed tables, so the 5-minute rerun happens on screen.
9. **Tests** [everyone, one file per track]: a `tests/` folder with pytest checks for the done criteria above (463 optimum, CSP constraints hold, sampler converges, validator rejects traps), run in a GitHub Action with `ruff`.
10. **Report extras** [editors]: a one-page architecture figure, a "reuse map" table showing which OEL function each project task calls, and consistent colours across all figures.
