# Fleet scheduling constraints

The variables are parcel IDs, with 47 variables on the daily instance and 128 on the stress instance. Each value is a vehicle and slot pair. The generated instance has 5 vehicles and 10 slots, so the unconstrained domain has 50 values per parcel. The domain is pruned by the parcel's window, capability, solo travel budget, fixed values and availability.

| ID | Scope | Rule | Team plan |
| --- | --- | --- | --- |
| a | Parcel | The slot is at least the window start and below its exclusive end. | A2 |
| b | Parcel and vehicle | The vehicle must support the parcel class. | A2 |
| c | Vehicle and slot | One vehicle load has at most the configured capacity. | D1 |
| d | Vehicle and slot | A depot-to-stops-to-depot tour must fit one slot. The model uses nearest-neighbour ordering as a quick upper bound with exact directed cell costs. If that tour exceeds the budget, a subset search checks the minimum tour before pruning the value. A solo round-trip lower bound removes impossible domain values. | D2 |
| e | Slot | At most the configured number of vans may load. A closed depot has no available bays. | D6 |
| f | Vehicle and slot | At most four assigned parcels may have destinations within Manhattan distance six of the rival home. | D5, parcel theft |

Every load starts and ends at the depot, so consecutive slots join at the depot without extra travel. The nominal model takes optional fixed assignments, closed depot slots and unavailable vehicle-slot pairs for use by a rescheduler. The rival home comes from the caller so schedule checks can use the same home as the simulator.

## Infeasibility on the generated instance

For instance `9dc56812`, the D2 percentile rule produces a 130-unit slot. The shortest solo round trip exceeds this budget for 39 of the 47 daily parcels. A route that visits such a parcel and returns to the depot cannot cost less than its exact solo round trip, even when it serves other parcels. The model therefore gives these parcels empty domains. An all-parcel solution under the current D2 rule is impossible. Moving any of those parcels to another equal-length slot preserves the underlying travel conflict.

The team needs to choose whether tours can span slots, whether vehicles can finish a slot away from the depot, or whether to change the slot-budget rule. The model currently follows the written A2 rule.

Run `python -m fleet.FleetCsp` to verify the six constraints on a small fixture. Run `python -m world.Parcels` to reproduce the stamped parcel summaries.

## Backtracking and API

The solver chooses the variable with the fewest remaining values, preferring the greatest remaining degree on ties. It visits values with the most remaining choices for neighbors first. Forward checking prunes neighbor domains on each branch, leaving the caller's domains and fixed assignments intact.

The stamped GET /schedule endpoint reports feasible, infeasible, or limit status. An infeasible response includes the IDs of parcels with no legal domain and the slot budget. A feasible response contains the vehicle and slot for each parcel. An infeasible or limited run has null assignments. Assignments tried counts candidates explored after forward checking. Runtime measures the solver only.

The scheduler accepts fixed assignments, unavailable vehicle-slot pairs, and closed depot slots. Disruption repair preserves delivered and onboard parcels. It tries pending parcels in deadline order and uses the earliest feasible remaining slot, including slots beyond the original window. Parcels with no legal placement are reported as deferred and count toward lateIncludingDeferred. Cargo on a broken-down van stays onboard and remains undelivered. The default strict day is still infeasible under the current slot budget.

## Min-conflicts

The scheduler accepts method=minConflicts and a random seed. It first checks for empty domains, then greedily initializes an assignment. On each step it chooses a conflicted variable and prefers a minimum-conflict value, with a 5% random walk to leave plateaus. Fixed assignments never move. The generic solver retains the best assignment seen. The scheduler returns a usable Schedule only when every constraint is satisfied. A step-limit result with remaining conflicts does not prove infeasibility.

Run python -m experiments.MinConflictsExperiments for the stamped five-seed results in outputs/min_conflicts.csv. The generated stress day uses the rules above. The feasible comparison fixture keeps 128 parcels and their generated classes, moves the destinations to a short common trip, and widens windows within the existing horizon.
