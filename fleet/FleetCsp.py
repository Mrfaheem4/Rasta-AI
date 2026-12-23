import math
from collections import defaultdict
from functools import cache

import numpy as np

from algo.TourCost import minimumTourCost
from world.Planner import Planner
from world.World import World

rivalReach = 6  # a parcel this close to the rival's start (Manhattan cells) counts as exposed
maxExposed = 4  # most exposed parcels allowed in one load


def slotCost(instance, parcels):
    """Round the 75th percentile of depot-to-parcel costs up to a multiple of ten."""
    return percentileSlotCost(Planner(World(instance)), instance.start, parcels)


def percentileSlotCost(planner, depot, parcels):
    costs = [planner.cost(depot, parcel.cell) for parcel in parcels]
    if not costs or not all(math.isfinite(cost) for cost in costs):
        raise ValueError("slot cost requires at least one parcel and reachable destinations")
    return 10 * math.ceil(float(np.percentile(costs, 75)) / 10)


@cache
def daySlotCost(instance):
    """One slot length for the whole instance, taken from the generated daily parcels."""
    from world.Parcels import dailyParcels

    return slotCost(instance, dailyParcels(instance))


class FleetCsp:
    """Assign each parcel a vehicle and a departure slot.

    A value (vehicle, slot) means the parcel leaves the depot on that vehicle at the start of that
    slot. One slot is slotBudget cost units of driving. A tour may run into later slots, and the
    vehicle cannot depart again until the tour is back at the depot. Parcels in late are allowed to
    arrive after their window, up to the end of the horizon.
    """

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
        late=(),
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
        self.late = frozenset(late) & self.parcels.keys()
        self.unavailable = frozenset(unavailable)
        self.closedSlots = frozenset(closedSlots)
        self.planner = Planner(World(instance)) if planner is None else planner
        self.slotBudget = daySlotCost(instance) if budget is None else budget
        if not math.isfinite(self.slotBudget) or self.slotBudget <= 0:
            raise ValueError("slot length must be positive and finite")
        self.routeCosts = {}
        self.outbound = {}
        self.inbound = {}
        for parcel in parcels:
            self.outbound[parcel.id] = self.planner.cost(self.depot, parcel.cell)
            self.inbound[parcel.id] = self.planner.cost(parcel.cell, self.depot)
        self.domains = {
            parcel.id: tuple(
                (vehicle, slot)
                for vehicle in range(self.project.fleetSize)
                for slot in range(max(0, parcel.windowStart), self.deadline(parcel.id))
                if parcel.parcelClass in self.project.vehicleCapabilities[vehicle]
                and (vehicle, slot) not in self.unavailable
                and slot not in self.closedSlots
                and math.isfinite(self.outbound[parcel.id] + self.inbound[parcel.id])
                and self.arrivalSlot(slot, self.outbound[parcel.id]) < self.deadline(parcel.id)
                and (parcel.id not in self.fixed or self.fixed[parcel.id] == (vehicle, slot))
            )
            for parcel in parcels
        }
        self.domainSets = {parcelId: frozenset(domain) for parcelId, domain in self.domains.items()}
        self.deadlines = {parcel.id: self.deadline(parcel.id) for parcel in parcels}
        self.exposed = {parcel.id: self.nearRival(parcel.cell) for parcel in parcels}
        self.loadCosts = {}
        self.possibleVehicles = {
            parcelId: {vehicle for vehicle, _ in domain} for parcelId, domain in self.domains.items()
        }
        self.possibleSlots = {
            parcelId: {slot for _, slot in domain} for parcelId, domain in self.domains.items()
        }

    def deadline(self, parcelId):
        """First slot that is too late for the parcel, capped by the horizon."""
        parcel = self.parcels[parcelId]
        end = self.project.horizonSlots if parcelId in self.late else parcel.windowEnd
        return min(self.project.horizonSlots, end)

    def arrivalSlot(self, departure, cost):
        return departure + math.floor(cost / self.slotBudget)

    def tourSlots(self, cost):
        """Slots a vehicle is away from the depot; a tour always uses its departure slot."""
        return max(1, math.ceil(cost / self.slotBudget))

    def variables(self):
        return self.parcels.keys()

    def domain(self, variable):
        return self.domains[variable]

    def neighbors(self, variable):
        # Bays couple parcels in one slot. Tours couple parcels on one vehicle in any slots.
        slots = self.possibleSlots[variable]
        vehicles = self.possibleVehicles[variable]
        return tuple(
            other
            for other in self.parcels
            if other != variable
            and (slots & self.possibleSlots[other] or vehicles & self.possibleVehicles[other])
        )

    def nearRival(self, cell):
        return sum(abs(a - b) for a, b in zip(cell, self.rivalHome, strict=True)) <= rivalReach

    def tourCost(self, cells):
        """Exact cheapest depot-to-stops-to-depot tour; loads have at most capacity stops."""
        targets = tuple(sorted(set(cells)))
        if targets not in self.routeCosts:
            self.routeCosts[targets] = minimumTourCost(self.depot, targets, self.planner.cost)
        return self.routeCosts[targets]

    def lateInLoad(self, slot, load, cost):
        """Count parcels that might arrive after their deadline.

        Latest arrival at a stop = tour cost - direct return to the depot. The van needs at least the
        direct return after that stop, so on a cheapest tour it never arrives later than this. The rule
        is cautious: it can reject a load that some visit order would deliver on time.
        """
        return sum(
            slot + math.floor((cost - self.inbound[parcel]) / self.slotBudget) >= self.deadlines[parcel]
            for parcel in load
        )

    def loadCost(self, load):
        key = frozenset(load)
        cost = self.loadCosts.get(key)
        if cost is None:
            cost = self.loadCosts[key] = self.tourCost([self.parcels[parcel].cell for parcel in key])
        return cost

    def loadConflicts(self, slot, load, cost, overlaps, vans):
        """Count the broken rules of one load, in this order: too many parcels, a parcel may be late,
        the van is still on another tour, too many vans at the charging bays, too many exposed parcels."""
        return (
            (len(load) > self.project.vehicleCapacity)
            + (self.lateInLoad(slot, load, cost) > 0)
            + overlaps
            + (vans > self.project.chargingBays)
            + (sum(self.exposed[parcel] for parcel in load) > maxExposed)
        )

    def conflicts(self, variable, value, assignment):
        if value not in self.domainSets[variable]:
            return 1
        vehicle, slot = value
        active = {**assignment, **self.fixed} if self.fixed else assignment
        load = [variable]
        vans = {vehicle}
        tours = {}
        for other, (van, at) in active.items():
            if at == slot:
                vans.add(van)
                if van == vehicle and other != variable:
                    load.append(other)
            elif van == vehicle and other != variable:
                tours.setdefault(at, []).append(other)
        cost = self.loadCost(load)
        overlaps = False
        if tours:
            back = slot + self.tourSlots(cost)
            for at, others in tours.items():
                if (at > slot and back > at) or (
                    at < slot and at + self.tourSlots(self.loadCost(others)) > slot
                ):
                    overlaps = True
                    break
        return self.loadConflicts(slot, load, cost, overlaps, len(vans))

    def consistent(self, variable, value, assignment):
        return self.conflicts(variable, value, assignment) == 0

    def conflictCounts(self, assignment):
        """Same rules as conflicts, counted for every assigned variable in one pass (for speed)."""
        active = {**assignment, **self.fixed}
        loads = defaultdict(list)
        vans = defaultdict(set)
        departures = defaultdict(list)
        for parcelId, (vehicle, slot) in active.items():
            if not loads[vehicle, slot]:
                departures[vehicle].append(slot)
            loads[vehicle, slot].append(parcelId)
            vans[slot].add(vehicle)
        returns = {
            (vehicle, at): at + self.tourSlots(self.loadCost(load))
            for (vehicle, at), load in loads.items()
            if load
        }
        counts = {}
        for (vehicle, slot), load in loads.items():
            if not load:
                continue
            cost = self.loadCost(load)
            overlaps = any(
                (at < slot and returns[vehicle, at] > slot) or (slot < at < returns[vehicle, slot])
                for at in departures[vehicle]
            )
            shared = self.loadConflicts(slot, load, cost, overlaps, len(vans[slot]))
            for parcelId in load:
                counts[parcelId] = 1 if (vehicle, slot) not in self.domainSets[parcelId] else shared
        return counts


def main():
    from dataclasses import replace

    from core.Instance import Instance
    from experiments.Stamp import printTable
    from fleet.Schedule import Parcel
    from world.Parcels import dailyParcels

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
    farOut = planner.cost(depot, far)
    farTour = farOut + planner.cost(far, depot)

    budget = slotCost(instance, dailyParcels(instance))
    model = FleetCsp(instance, parcels, near, budget=budget)
    assert nearCost <= model.slotBudget < farOut < 2 * model.slotBudget < farTour
    shortSpecial = [*parcels[:5], replace(parcels[5], cell=near)]
    capabilityModel = FleetCsp(instance, shortSpecial, near, budget=budget)
    capacityModel = FleetCsp(Instance.load(vehicleCapacity=1), parcels, near, budget=budget)
    fixedModel = FleetCsp(
        instance, parcels, near, fixed={0: (1, 0)}, unavailable={(2, 0)}, closedSlots={1}, budget=budget
    )
    tightFar = [*parcels[:5], replace(parcels[5], windowEnd=1)]
    tightModel = FleetCsp(instance, tightFar, near, budget=budget)
    lateModel = FleetCsp(instance, tightFar, near, late={5}, budget=budget)
    capable = next(
        vehicle for vehicle, options in instance.project.vehicleCapabilities.items() if special in options
    )

    checks = [
        ("window", not model.consistent(0, (0, 2), {})),
        ("vehicle capability", not capabilityModel.consistent(5, (incapable, 0), {})),
        ("load capacity", not capacityModel.consistent(1, (0, 0), {0: (0, 0)})),
        ("arrival inside window", not tightModel.domain(5) and model.consistent(5, (capable, 0), {})),
        ("late deferral", lateModel.domain(5) and min(slot for _, slot in lateModel.domain(5)) == 0),
        ("vehicle back at depot", not model.consistent(0, (capable, 1), {5: (capable, 0)})),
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
