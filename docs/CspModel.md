# Fleet scheduling constraints

The variables are parcel IDs, with 47 variables on the daily instance and 128 on the stress instance. Each value is a vehicle and departure slot pair: the parcel leaves the depot on that vehicle at the start of that slot. The generated instance has 5 vehicles and 10 slots, so the unconstrained domain has 50 values per parcel. The domain is pruned by the parcel's window, capability, solo arrival time, fixed values and availability.

One slot is 130 cost units of driving. This is the D2 rule, the 75th percentile of exact tunnel-aware depot-to-parcel costs on the daily parcels, rounded up to ten. The same slot length is used by the CSP, the fleet simulator and the risk trip simulator, so every part of the project measures time in the same unit. `daySlotCost` computes it once per instance, also for the stress and rush parcels.

| ID | Scope | Rule | Team plan |
| --- | --- | --- | --- |
| a | Load | Every parcel arrives inside its window. The departure slot is at least the window start, and the arrival slot, departure plus the floor of the arrival cost over the slot length, is below the window end. | A2 |
| b | Parcel and vehicle | The vehicle must support the parcel class. | A2 |
| c | Vehicle and slot | One vehicle load has at most the configured capacity. | D1 |
| d | Vehicle | A vehicle has time to drive its tour. The exact cheapest depot-to-stops-to-depot tour, computed with the OEL planner's cell costs, keeps the van away for the ceiling of its cost over the slot length. The same van cannot depart again before it is back. | D2 |
| e | Slot | At most the configured number of vans may load. A closed depot has no available bays. | D6 |
| f | Vehicle and slot | At most four assigned parcels may have destinations within Manhattan distance six of the rival home. | D5, parcel theft |

Rule (a) needs an arrival time for each stop, which depends on the visit order. The model uses the bound arrival ≤ tour cost − direct return cost of the stop. Arrival at a stop is the tour cost minus the rest of the tour back to the depot, and that rest costs at least the stop's direct return. The bound therefore holds for every visit order, and a load that passes it is on time whichever order the driver takes. For a single parcel the bound equals the exact one-way cost.

Every rule only gets harder as a load grows: the tour cost, the load size, the time away and the exposure to the rival can only increase. Forward checking can therefore prune a value as soon as a partial load breaks a rule, and removing parcels from a consistent plan keeps it consistent.

The model takes optional fixed assignments, closed depot slots, unavailable vehicle-slot pairs and a set of late parcels for use by the scheduler. The rival home comes from the caller so schedule checks can use the same home as the simulator.

Run `python -m fleet.FleetCsp` to verify the six constraints, late deferral and the return-to-depot rule on a small fixture. Run `python -m world.Parcels` to reproduce the stamped parcel summaries. Run `python -m pytest` for the feasibility, deferral and disruption tests.

## Why 39 daily parcels had empty domains

The earlier model required a whole depot-to-stops-to-depot tour to fit inside one slot. The slot length, however, comes from one-way depot costs. A round trip costs about twice the one-way cost, so only parcels with a one-way cost below about 65 units could ever be served. On instance `9dc56812` that left 39 of the 47 daily parcels and 100 of the 128 stress parcels with empty domains. All slots have the same length, so moving those parcels to a later slot could not help, and a deferral rule alone could not fix them.

The other suspects were checked and ruled out:

| Suspect | Finding |
| --- | --- |
| Slot length against real route costs | Root cause. Daily one-way costs have a median of 86 and a maximum of 181, so every parcel can be reached within its two-slot window (260 units). Solo round trips have a median of 169 and a maximum of 362, so most cannot fit one 130-unit slot. |
| Multi-trip capacity model | One load per vehicle and slot is not the binding rule. The empty domains appear before any load is formed. |
| Window placement | Windows are two slots wide and start uniformly in slots 0 to 8. With the corrected model every daily window is reachable, so the generator was left unchanged. |
| Destination choice | Destinations are uniform over reachable cells, which gives the long tail of 180-unit trips. These trips are legal, so the generator was left unchanged. |

## The fix

The tour rule now models what the fleet simulator already does. A van keeps driving across slot boundaries, and it can load again only at the depot. A value is therefore a departure slot, not a slot that must contain the whole tour. The slot length stays at 130, so the risk model and its fitted Bayesian network do not change. No constraint was removed: (a) now checks arrival instead of departure, and (d) checks that a vehicle has time for its tour before its next departure.

With this model the daily day has no empty domains. It still has no all-on-time schedule. Backtracking with MRV and forward checking proves this in 8 assignments. Slot 1 alone has four parcels whose window allows no other departure, with round trips of 260 to 356 units. Two bays allow only two vans, and each of them is then away until slot 4 while twelve parcels need departures in slots 2 and 3.

## Late deferral

When the on-time CSP has no solution, the scheduler does not drop parcels. It relaxes some deadlines to the end of the horizon, and those parcels are counted late. A late parcel still departs no earlier than its window start and still obeys every other rule.

1. The earliest-deadline greedy places parcels at their earliest consistent departure with every deadline relaxed. The parcels it delivers late form the first relaxed set. This greedy plan is a witness that the relaxed CSP has a solution.
2. The chosen solver, backtracking or min-conflicts, solves the CSP with that relaxed set.
3. Each relaxed deadline is then restored in turn, latest deadline first, if the solver still finds a plan: backtracking within 1,000 assignments, min-conflicts within 200 repair steps started from the current plan. A deadline the current plan already meets is restored without a search.
4. Each late parcel moves to the earliest departure where every rule still holds.
5. Parcels that fit no remaining slot even when late are deferred to the next day. They stay in the day's parcel list and count toward lateIncludingDeferred.

The result is minimal for single parcels: no late parcel can be put back on time in its planned load without breaking a rule. It is not a proof of the minimum number of late parcels, which would need an optimisation search over subsets.

## Backtracking and API

The solver chooses the variable with the fewest remaining values, preferring the greatest remaining degree on ties. It visits values with the most remaining choices for neighbors first. Forward checking prunes neighbor domains on each branch, leaving the caller's domains and fixed assignments intact. Two parcels are neighbors when they share a possible slot (bays) or a possible vehicle (tours).

The stamped GET /schedule endpoint reports feasible when the day has a complete plan, otherwise infeasible or limit. strictStatus reports the on-time CSP: feasible, infeasible (proved by exhaustive backtracking), limit or unresolved (min-conflicts stopped with conflicts). late lists parcels planned to arrive after their window and deferred lists parcels left for the next day. Assignments tried counts candidates explored after forward checking, over the whole run. Runtime covers the whole run.

The scheduler accepts fixed assignments, unavailable vehicle-slot pairs and closed depot slots. Disruption repair preserves delivered and onboard parcels. A van that is away keeps its unavailable slots until its remaining cargo is delivered and it is back at the depot. Repair moves every pending parcel's window start to the current slot and runs the same backtracking and late deferral. Cargo on a broken-down van stays onboard and remains undelivered. After the slot 7 breakdown of V4, V1 is the only cold-chain van, and cold-chain parcels that V1 cannot carry in time are late or deferred.

## Min-conflicts

The scheduler accepts method=minConflicts and a random seed. It first checks for empty domains, then initializes from given values or greedily. On each step it chooses a conflicted variable and prefers a minimum-conflict value, with a 5% random walk to leave plateaus. Fixed assignments never move. The generic solver keeps the best assignment seen. A problem may supply conflictCounts to count every variable's conflicts in one pass. FleetCsp does this in time linear in the number of parcels, and a test checks that it matches the single-variable count. A step-limit result with remaining conflicts does not prove infeasibility.

The stress day is larger than one day's fleet can carry under rule (e). Two bays allow at most 20 departures, and a full load across the city keeps a van away for three to four of the 50 van-slots. Min-conflicts cannot remove every conflict on the on-time CSP. Deferral then plans what fits and carries the rest to the next day.

Run python -m experiments.MinConflictsExperiments for the stamped five-seed results in outputs/min_conflicts.csv. The feasible comparison fixture keeps 128 parcels and their generated classes, moves the destinations to a short common trip, and widens windows within the existing horizon.

## Results

All tables come from the stamped full runs: `python -m experiments.CspExperiments` (outputs/csp_comparison.csv, csp_trials.csv, figures/csp_scaling.png), `python -m experiments.MinConflictsExperiments` (min_conflicts.csv) and `python -m experiments.ConfigExperiments` (config_comparison.csv, config_pairs.csv, config_days.csv). Means are over ten seeded days with Student t 95% half-widths. Seed 0 is the official daily or stress day; seeds 1 to 9 are generated days of the same size. "Before" is the unchanged code at `origin/fix/theft-balance`.

### Before and after

| Measure | Before | After |
| --- | --- | --- |
| Daily empty domains (47 parcels) | 39 | 0 |
| Stress empty domains (128 parcels) | 93 (with its own 140-unit slot) | 0 |
| Daily assignments tried, MRV + FC | 0 (stopped at empty domains) | 213 to prove on-time infeasible, 5,698 for the full plan |
| Daily parcels planned | 0 | 47 on seed 0; 45.4 on average over ten days |
| C1 and C2 days run | 0 of 20 | 20 of 20 |

### Scheduler comparison

| Parcels | Method | On-time CSP | Tried, on-time CSP | Seconds, on-time CSP | Tried, whole plan | Seconds, whole plan | Late | Next day |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 47 | MRV + FC | 10 proved infeasible | 213 ± 203 | 0.55 ± 0.53 | 5,698 ± 3,543 | 21.0 ± 13.3 | 13.2 ± 4.8 | 1.6 ± 1.7 |
| 47 | Min-conflicts | 10 unresolved | 1,120 ± 53 | 1.26 ± 0.28 | 2,838 ± 492 | 3.4 ± 1.0 | 16.4 ± 4.5 | 0.9 ± 1.2 |
| 128 | MRV + FC | 10 proved infeasible | 5 ± 6 | 0.07 ± 0.06 | 2,032 ± 204 | 2.0 ± 0.3 | 51.4 ± 4.9 | 43.6 ± 4.9 |
| 128 | Min-conflicts | 10 unresolved | 1,125 ± 25 | 4.51 ± 0.64 | 6,270 ± 419 | 35.4 ± 4.9 | 51.5 ± 4.9 | 43.5 ± 4.8 |

For min-conflicts, tried counts value changes. On the seed-0 daily day, backtracking plans all 47 parcels with 9 late and min-conflicts with 17 late. Twenty-parcel days are small enough to be on time: both methods solve 6 of 10 strictly, and backtracking proves the other 4 infeasible.

Backtracking works better on the daily day. Forward checking proves the on-time CSP infeasible in a few hundred assignments, and its systematic search restores more deadlines, so fewer parcels end up late. Min-conflicts cannot prove infeasibility. It stops at its step limit with conflicts left, but each step is cheap and the result does not depend on the variable order. On the 128-parcel day both methods end with the same plan size, because the fleet's capacity is the limit there, not the search. On the feasible 128-parcel comparison fixture, min-conflicts finds a conflict-free plan in 0.04 seconds on all five seeds. On the 25-parcel ablation fixture, MRV with forward checking succeeds in 25 assignments and chronological backtracking hits its 5,000-assignment limit.

### Min-conflicts on the stress day

| Case | Seeds | On-time CSP | Value changes, on-time CSP | Planned | Late | Next day | Seconds |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Generated stress day | 5 | step limit, all seeds | 1,033 to 1,158 | 76 to 77 | 42 to 43 | 51 to 52 | 13 to 15 |
| Feasible comparison fixture | 5 | feasible, all seeds | 0 | 128 | 0 | 0 | 0.05 |

### C0, C1 and C2 over ten days

| Scenario | Config | On-time rate | Route cost | Thefts | Rival blocks | Late incl. deferred |
| --- | --- | --- | --- | --- | --- | --- |
| Normal | C0 | 0.115 ± 0.023 | 4,719 ± 11 | 3.0 ± 1.5 | 4.6 ± 2.8 | 8.7 ± 1.0 |
| Normal | C1 | 0.164 ± 0.019 | 5,836 ± 32 | 2.9 ± 1.6 | 4.2 ± 2.8 | 17.7 ± 1.5 |
| Normal | C2 | 0.138 ± 0.019 | 5,854 ± 19 | 3.7 ± 1.3 | 5.2 ± 2.4 | 17.5 ± 1.1 |
| Disrupted | C0 | 0.082 ± 0.024 | 5,294 ± 52 | 2.6 ± 1.0 | 3.7 ± 1.7 | 29.1 ± 1.8 |
| Disrupted | C1 | 0.157 ± 0.028 | 5,140 ± 82 | 3.4 ± 2.0 | 8.6 ± 3.8 | 28.8 ± 2.4 |
| Disrupted | C2 | 0.145 ± 0.024 | 5,199 ± 124 | 3.2 ± 1.3 | 9.6 ± 3.8 | 28.6 ± 2.3 |

Paired differences show that C1 beats C0 on the on-time rate by 0.049 ± 0.024 on normal days and 0.075 ± 0.038 on disrupted days. C2 does not beat C1: the differences are −0.026 ± 0.026 and −0.012 ± 0.027. On normal days C1 drives 1,117 ± 36 more cost units than C0, because round-robin packs early slots and ignores windows. Late incl. deferred counts parcels delivered after their window plus deferred parcels. It does not count parcels still undelivered at the end of the day, which is why C0 looks low on normal days. In every configuration, slip and the rival slow execution to roughly half the planned speed, so about half the parcels are still on the vans when the day ends. Disruption repair now runs backtracking with late deferral for C0 as well, which moved the disrupted C0 on-time rate from 0.075 ± 0.018 before to 0.082 ± 0.024.
