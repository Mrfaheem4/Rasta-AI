import math

import numpy as np

from algo.TourCost import minimumTourCost
from world.Planner import Planner
from world.World import World


def slotCost(instance, parcels):
    """Round the 75th percentile of depot-to-parcel costs up to a multiple of ten."""
    return percentileSlotCost(Planner(World(instance)), instance.start, parcels)


def percentileSlotCost(planner, depot, parcels):
    costs = [planner.cost(depot, parcel.cell) for parcel in parcels]
    if not costs or not all(math.isfinite(cost) for cost in costs):
        raise ValueError("slot cost requires at least one parcel and reachable destinations")
    return 10 * math.ceil(float(np.percentile(costs, 75)) / 10)


class FleetCsp:
    def __init__(
        self,
        instance,
        parcels,
        rivalHome,
        *,
        fixed=None,
        unavailable=(),
        closedSlots=(),
        planner=None,
        budget=None,
    ):
        self.project = instance.project
        self.depot = instance.start
        self.rivalHome = rivalHome
        self.parcels = {parcel.id: parcel for parcel in parcels}
        if len(self.parcels) != len(parcels):
            raise ValueError("parcel IDs must be unique")
        self.fixed = dict(fixed or {})
        if not self.fixed.keys() <= self.parcels.keys():
            raise ValueError("fixed assignments must refer to known parcels")
        self.unavailable = frozenset(unavailable)
        self.closedSlots = frozenset(closedSlots)
        self.planner = Planner(World(instance)) if planner is None else planner
        self.slotBudget = percentileSlotCost(self.planner, self.depot, parcels) if budget is None else budget
        self.routeCosts = {}
        self.domains = {}
        for parcel in parcels:
            soloCost = self.planner.cost(self.depot, parcel.cell) + self.planner.cost(parcel.cell, self.depot)
            self.domains[parcel.id] = tuple(
                (vehicle, slot)
                for vehicle in range(self.project.fleetSize)
                for slot in range(
                    max(0, parcel.windowStart), min(self.project.horizonSlots, parcel.windowEnd)
                )
                if parcel.parcelClass in self.project.vehicleCapabilities[vehicle]
                and (vehicle, slot) not in self.unavailable
                and slot not in self.closedSlots
                and soloCost <= self.slotBudget
                and (parcel.id not in self.fixed or self.fixed[parcel.id] == (vehicle, slot))
            )
        self.possibleSlots = {
            parcelId: {slot for _, slot in domain} for parcelId, domain in self.domains.items()
        }

    def variables(self):
        return self.parcels.keys()

    def domain(self, variable):
        return self.domains[variable]

    def neighbors(self, variable):
        slots = self.possibleSlots[variable]
        return tuple(
            other for other in self.parcels if other != variable and slots & self.possibleSlots[other]
        )

    def nearRival(self, cell):
        return sum(abs(a - b) for a, b in zip(cell, self.rivalHome, strict=True)) <= 6

    def tourCost(self, cells):
        targets = tuple(sorted(set(cells)))
        if targets not in self.routeCosts:
            remaining = set(targets)
            current = self.depot
            total = 0.0
            while remaining:
                target = min(remaining, key=lambda cell: (self.planner.cost(current, cell), cell))
                total += self.planner.cost(current, target)
                remaining.remove(target)
                current = target
            total += self.planner.cost(current, self.depot)
            # A greedy overrun alone cannot prove infeasibility during forward checking.
            if total > self.slotBudget:
                total = minimumTourCost(self.depot, targets, self.planner.cost)
            self.routeCosts[targets] = total
        return self.routeCosts[targets]

    def conflicts(self, variable, value, assignment):
        if value not in self.domain(variable):
            return 1
        vehicle, slot = value
        active = {**assignment, **self.fixed}
        active[variable] = value
        load = [self.parcels[other] for other, position in active.items() if position == value]
        vans = {van for van, at in active.values() if at == slot}
        return sum(
            (
                len(load) > self.project.vehicleCapacity,
                self.tourCost([parcel.cell for parcel in load]) > self.slotBudget,
                len(vans) > self.project.chargingBays,
                sum(self.nearRival(parcel.cell) for parcel in load) > 4,
            )
        )

    def consistent(self, variable, value, assignment):
        return self.conflicts(variable, value, assignment) == 0


def main():
    from dataclasses import replace

    from core.Instance import Instance
    from experiments.Stamp import printTable
    from fleet.Schedule import Parcel

    instance = Instance.load()
    planner = Planner(World(instance))
    depot = instance.start
    candidates = [cell for cell in planner.distancesTo(depot) if cell != depot]
    near = min(candidates, key=lambda cell: planner.cost(depot, cell))
    far = max(candidates, key=lambda cell: planner.cost(depot, cell))
    nearCost = planner.cost(depot, near) + planner.cost(near, depot)
    special = instance.project.specialClasses[0]
    incapable = next(
        vehicle for vehicle, options in instance.project.vehicleCapabilities.items() if special not in options
    )
    parcels = [Parcel(index, near, "standard", 0, 2, "centre") for index in range(5)] + [
        Parcel(5, far, special, 0, 2, "east")
    ]

    model = FleetCsp(instance, parcels, near)
    assert nearCost <= model.slotBudget
    shortSpecial = [*parcels[:5], replace(parcels[5], cell=near)]
    capabilityModel = FleetCsp(instance, shortSpecial, near)
    capacityModel = FleetCsp(Instance.load(vehicleCapacity=1), parcels, near)
    fixedModel = FleetCsp(instance, parcels, near, fixed={0: (1, 0)}, unavailable={(2, 0)}, closedSlots={1})

    checks = [
        ("window", not model.consistent(0, (0, 2), {})),
        ("vehicle capability", not capabilityModel.consistent(5, (incapable, 0), {})),
        ("load capacity", not capacityModel.consistent(1, (0, 0), {0: (0, 0)})),
        ("slot travel budget", not model.domain(5)),
        ("charging bays", not model.consistent(2, (2, 0), {0: (0, 0), 1: (1, 0)})),
        ("theft exposure", not model.consistent(4, (0, 0), dict.fromkeys(range(4), (0, 0)))),
        ("valid load", model.consistent(1, (0, 0), {0: (0, 0)})),
        ("fixed assignment", fixedModel.domain(0) == ((1, 0),)),
        (
            "closed slots and unavailable vans",
            (2, 0) not in fixedModel.domain(1) and (0, 1) not in fixedModel.domain(1),
        ),
    ]
    printTable("Fleet constraint smoke checks", ["check", "passed"], checks)
    return 0 if all(passed for _, passed in checks) else 1


if __name__ == "__main__":
    raise SystemExit(main())
