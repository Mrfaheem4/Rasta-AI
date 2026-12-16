# Fleet scheduling constraints

The variables are parcel IDs, with 47 variables on the daily instance and 128 on the stress instance. Each value is a vehicle and slot pair. The generated instance has 5 vehicles and 10 slots, so the unconstrained domain has 50 values per parcel. The domain is pruned by the parcel's window, capability, solo travel budget, fixed values and availability.

| ID | Scope | Rule | Team plan |
| --- | --- | --- | --- |
| a | Parcel | The slot is at least the window start and below its exclusive end. | A2 |
| b | Parcel and vehicle | The vehicle must support the parcel class. | A2 |
| c | Vehicle and slot | One vehicle load has at most the configured capacity. | D1 |
| d | Vehicle and slot | A depot-to-stops-to-depot tour must fit one slot. The tour uses nearest-neighbour ordering with exact directed cell costs. A solo round-trip lower bound removes impossible domain values. | D2 |
| e | Slot | At most the configured number of vans may load. A closed depot has no available bays. | D6 |
| f | Vehicle and slot | At most four assigned parcels may have destinations within Manhattan distance six of the rival home. | D5, parcel theft |

Every load starts and ends at the depot, so consecutive slots join at the depot without extra travel. The nominal model takes optional fixed assignments, closed depot slots and unavailable vehicle-slot pairs for use by a rescheduler. The rival home comes from the caller so schedule checks can use the same home as the simulator.

## Infeasibility on the generated instance

For instance `9dc56812`, the D2 percentile rule produces a 130-unit slot. The shortest solo round trip exceeds this budget for 39 of the 47 daily parcels. A route that visits such a parcel and returns to the depot cannot cost less than its exact solo round trip, even when it serves other parcels. The model therefore gives these parcels empty domains. An all-parcel solution under the current D2 rule is impossible. Moving any of those parcels to another equal-length slot preserves the underlying travel conflict.

The team needs to choose whether tours can span slots, whether vehicles can finish a slot away from the depot, or whether to change the slot-budget rule. The model currently follows the written A2 rule.

Run `python -m fleet.FleetCsp` to verify the six constraints on a small fixture. Run `python -m world.Parcels` to reproduce the stamped parcel summaries.
