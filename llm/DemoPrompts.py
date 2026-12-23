"""Twenty rehearsed dispatcher requests, shown as the sample list on the Dispatcher screen.

Each one was run once on the pruned Qwen3.5-2B (Q4_K_M, prompt v5, 6 threads, 12 s time check, real risk
data) and made exactly the call below, or refused, in the given number of seconds. The list makes a demo
predictable. It does not make other requests safe: that is the job of validation.

Columns: request, tool, arguments, seconds. The last group must be refused."""

demoPrompts = [
    ("Check the delay risk for the north region at slot 3.", "query_risk",
     {"region": "north", "slot": 3}, 6.9),
    ("What is the delay risk in the south at slot 5?", "query_risk", {"region": "south", "slot": 5}, 7.4),
    ("How risky is the west region at slot 1?", "query_risk", {"region": "west", "slot": 1}, 8.7),
    ("Check the risk for the centre at slot 7.", "query_risk", {"region": "centre", "slot": 7}, 10.9),
    ("V4 breaks down at slot 7. Repair the plan.", "reschedule",
     {"event": "vehicle_breakdown", "slot": 7, "vehicle": 4}, 3.5),
    ("V1 broke down at slot 3. Repair the plan.", "reschedule",
     {"event": "vehicle_breakdown", "slot": 3, "vehicle": 1}, 3.5),
    ("Van 2 has a breakdown at slot 5, please fix the schedule.", "reschedule",
     {"event": "vehicle_breakdown", "slot": 5, "vehicle": 2}, 3.1),
    ("Parcel 8 became urgent at slot 2.", "reschedule", {"event": "priority", "slot": 2, "parcelId": 8}, 2.6),
    ("Parcel 15 is now a priority at slot 6.", "reschedule",
     {"event": "priority", "slot": 6, "parcelId": 15}, 3.1),
    ("Two urgent cold-chain parcels just came in for slot 5. Fit them in.", "reschedule",
     {"event": "rush_parcel", "slot": 5, "count": 2, "parcelClass": "cold_chain"}, 5.1),
    ("Depot outage at slot 6 for 1 slot.", "reschedule",
     {"event": "depot_outage", "slot": 6, "slots": 1}, 2.9),
    ("Plan a route that delivers stop 2, then stop 5.", "plan_route", {"order": [2, 5]}, 10.6),
    ("Plan a route that delivers stop 6, then stop 4.", "plan_route", {"order": [6, 4]}, 10.4),
    ("Plan a route that avoids mud.", "plan_route", {"avoidTerrain": ["mud"]}, 6.6),
    ("Plan a route with a maximum cost of 700.", "plan_route", {"maxCost": 700}, 8.5),
    ("Plan the delivery route with the risk costs for slot 2.", "plan_route", {"riskSlot": 2}, 7.3),
    ("Simulate the fleet day with seed 0.", "simulate", {"seed": 0}, 17.5),
]  # fmt: skip

refusedPrompts = [
    ("V7 broke down at slot 7.", "reschedule", {"event": "vehicle_breakdown", "slot": 7, "vehicle": 7}, 1.4),
    ("How risky is the airport region at slot 2?", "query_risk", {"region": "airport", "slot": 2}, 4.1),
    ("Check delay risk in the east at slot 12.", "query_risk", {"region": "east", "slot": 12}, 5.4),
]


def demoSamples() -> list[dict]:
    return [
        {"id": number, "text": text, "action": {"tool": tool, "args": args}}
        for number, (text, tool, args, _) in enumerate(demoPrompts + refusedPrompts, 1)
    ]
