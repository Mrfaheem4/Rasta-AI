# Lab 15 demo and technical walkthrough

**Date:** TBD. **Room:** TBD.

**Group:** Faheem Ahmed Khan (534662) | Abdullah Waleed Ahmed (509666) | Syed Ehtisham Haider Bukhari (511754) | M Rehan Haider (508160)

## Setup

Use instance **9dc56812** and seed **0** for both dashboard days. Open the dashboard on the projector, with the terminal, stamped configuration CSV and source tabs ready on a second screen. The backup laptop should have the same commit, dependencies and local copies of the artifacts.

From the repository root, install the baseline dependencies and start the API.

```sh
python -m pip install -r requirements.txt
python -m uvicorn api.Server:app --host 127.0.0.1 --port 8000
```

In a second terminal, start the desktop app. It opens its own window and reuses the API that is already running.

```sh
cd frontend
npm install
npm run dev
```

Before the examiner arrives:

1. Press **Present** in the top bar for larger text, and pick the theme that reads best in the room.
2. Open **Schedule** and wait for the grid. The first solve takes about half a minute; later openings are instant.
3. In **Routes**, press **Compare all six** once (about 25 seconds).
4. In **Fleet**, run the normal and the disrupted day once. The API remembers both.

Check the map, group stamp and event timeline. Use Direct tools for the rehearsed demo. If the Qwen weights are installed and the team plans to demonstrate Local model mode, install the optional dependencies, run the smoke command below, then send a risk query from the dashboard to warm the API process.

```sh
python -m pip install -r requirements-llm.txt
python -m llm.Model
```

## Live demo (6 minutes)

| Time | Speaker | On screen and talking points |
| --- | --- | --- |
| 0:00–1:15 | Faheem | In **Routes**, choose **Compare with → Greedy best-first** and click **Plan A\* route**. Point out the group stamp, depot, six stops and the dashed tunnel jumps. Greedy opens 120 states and pays 513; A\* opens 210 and pays 463, which is optimal. In the comparison table, uniform cost search also finds 463 but opens 65,664 states. |
| 1:15–2:15 | Abdullah | Open **Schedule**. Each parcel is a variable and each (van, slot) pair is a value. No plan gets every parcel there on time: backtracking proves it in 8 assignments, under a cautious arrival rule. The solver then relaxes deadlines and plans all 47 parcels with 9 late, outlined in red. |
| 2:15–3:00 | Faheem | In **Fleet**, choose **Fleet day**, **Round-robin**, **Normal day**, then **Run fleet day** and **Play** at 4×. Show the vans, the rival and the counters rising. |
| 3:00–4:00 | Rehan | Change to **Disrupted day** and run again. Use the timeline buttons: four rush parcels at slot 2, depot closed at slot 6, V4 breakdown at slot 7. Show the repair event and explain deferred parcels. |
| 4:00–5:00 | Ehtisham | In **Dispatcher**, leave **Direct tools** selected. Send **V7 broke down at slot 7.** It is rejected because V7 does not exist. Send **V4 breaks down at slot 7. Repair the plan.** Click **Confirm repair proposal**, then **Open schedule proposal**. This repairs the generated baseline day at slot 7. |
| 5:00–6:00 | Rehan | Open **Risk**, slot 2, and set the weather to rain: mean delay rises from 38% to 58%. The best route stays the same because risk varies little between cells. Then show the stamped configuration table. Over ten normal days the on-time rate is 11.5% for C0, 16.4% for C1 and 13.8% for C2. On disrupted days it is 8.2%, 15.7% and 14.5%. The CSP schedule helps; adding risk costs does not beat it. |

## Technical walkthrough (4 minutes)

| Time | Speaker and files | Three points |
| --- | --- | --- |
| 0:00–1:00 | Faheem · [Policies](../game/Policies.py), [AlphaBeta](../algo/AlphaBeta.py) | Where the policy chooses moves. How alpha and beta bound rival search. Which theft and slip events the simulator records. |
| 1:00–2:00 | Abdullah · [Backtracking](../algo/Backtracking.py), [FleetCsp](../fleet/FleetCsp.py) | How a parcel gets a vehicle-slot domain. How MRV and forward checking reduce search. Why the on-time day is infeasible and how deadlines are relaxed. |
| 2:00–3:00 | Rehan · [BayesNet](../risk/BayesNet.py), [RejectionSampling](../algo/RejectionSampling.py) | What the network conditions on. Why rare evidence lowers the acceptance rate. How a posterior changes route costs through λ. |
| 3:00–4:00 | Ehtisham · [Validation](../llm/Validation.py), [Model](../llm/Model.py) | Which arguments are validated before execution. How a repair waits for confirmation. How local greedy decoding enables a reproducible baseline. If the 2B edit is verified by Lab 15, show its projection update and held-out results here. |

## Five-minute parameter-change drill

Have a teammate pick one row. Spend one minute identifying the parameter, up to three minutes rerunning or replaying it, and one minute comparing the output with the baseline.

| Change | Action | What to inspect |
| --- | --- | --- |
| Stop | **Parameters**, set stop 3 to (20, 5), then **Apply changes**. | The A* route cost goes from 463 to 470. |
| Terrain cost | **Parameters**, set Road to 4 and apply, or run the road-cost command below. | Look for a changed route cost, and check whether the chosen path changed. |
| Slip | Run the slip command below. | Inspect game and risk outcomes for the same seeds. |
| λ | **Parameters**, set the risk weight to 0 and apply, then open **Risk**. Or run the risk command below. | At λ = 0 the risk-weighted move costs reduce to nominal move costs. |
| Breakdown | In **Dispatcher → Direct tools**, select the V4 repair sample, change the JSON vehicle to 1 and update the request text, then send and confirm. | The proposal excludes V1 from future assignments and lists any deferred parcels. |

```sh
python RunAll.py --quick --no-llm --only world route --set "terrainCost={'road':4,'grass':6,'mud':7,'ford':9}" --output-dir outputs/viva-road
python RunAll.py --quick --no-llm --only game risk --set slipProbability=0.1 --output-dir outputs/viva-slip
python RunAll.py --quick --no-llm --only risk bn --set riskLambda=0 --output-dir outputs/viva-risk-zero
```

## Backup and rehearsal

- Save the full demo video after rehearsal 2. Keep it on both laptops along with the stamped configuration CSV and figure, the CSP diagnostics, and screenshots of both days and the confirmed proposal.
- If inference is slow, say “I’ll use Direct tools for the same validation and confirmation flow.” If the API or dashboard fails, show the corresponding video segment and cached results.
- Generate the configuration table ahead of time with `python -m experiments.ConfigExperiments`. Use `python RunAll.py --quick --no-llm` for the full quick rehearsal without a model.
- Record actual timings at the Jan 7 and Jan 9 rehearsals. Rehearse the parameter change with a teammate acting as instructor on Jan 9. Confirm the lab date and room before the final dry run.

## Likely questions

| Question | Owner |
| --- | --- |
| Why is tunnelMst admissible? | Faheem |
| How do tunnels affect search and route cost? | Faheem |
| When can the rival steal a parcel? | Faheem |
| Is the day feasible, and what did you relax? | Abdullah |
| What do MRV and forward checking each contribute? | Abdullah |
| How do you handle parcels already delivered or onboard during a repair? | Abdullah |
| Which evidence changes the delay posterior? | Rehan |
| Why does rejection sampling struggle with rare evidence? | Rehan |
| What changes when λ is zero? | Rehan |
| What happens when the dispatcher invents a vehicle or proposes a repair? | Ehtisham |
