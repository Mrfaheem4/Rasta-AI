import itertools
from dataclasses import replace

import numpy as np
import pytest

from algo.Backtracking import backtrack
from core.Instance import Instance
from fleet.FleetCsp import FleetCsp, daySlotCost
from fleet.Schedule import Parcel
from fleet.Scheduler import schedule
from world.Parcels import dailyParcels, stressParcels
from world.Planner import Planner
from world.Simulator import rivalStartFor
from world.World import World


@pytest.fixture(scope="module")
def instance():
    return Instance.load()


@pytest.fixture(scope="module")
def planner(instance):
    return Planner(World(instance))


@pytest.fixture(scope="module")
def rivalHome(instance):
    return rivalStartFor(World(instance), np.random.default_rng(0))


@pytest.fixture(scope="module")
def daily(instance):
    return dailyParcels(instance)


@pytest.fixture(scope="module")
def dailyPlan(instance, daily, rivalHome, planner):
    return schedule(instance, daily, 50_000, rivalHome=rivalHome, planner=planner)


def assignmentOf(result):
    return {item.parcelId: (item.vehicle, item.slot) for item in result.schedule.assignments}


def testOldRoundTripRuleExplainsTheEmptyDomains(instance, daily, planner):
    budget = daySlotCost(instance)
    depot = instance.start
    roundTrips = [planner.cost(depot, parcel.cell) + planner.cost(parcel.cell, depot) for parcel in daily]
    assert budget == 130
    assert sum(cost > budget for cost in roundTrips) == 39
    assert all(planner.cost(depot, parcel.cell) < instance.project.windowWidth * budget for parcel in daily)


def testDailyDayHasNoEmptyDomains(instance, daily, rivalHome, planner):
    model = FleetCsp(instance, daily, rivalHome, planner=planner)
    assert len(model.parcels) == 47
    assert all(model.domain(parcelId) for parcelId in model.variables())


def testStrictDailyDayIsProvedInfeasible(instance, daily, rivalHome, planner):
    result = backtrack(FleetCsp(instance, daily, rivalHome, planner=planner), limit=50_000)
    assert result.assignment is None
    assert not result.limitHit


def testBacktrackingPlansEveryDailyParcel(instance, daily, rivalHome, planner, dailyPlan):
    assert dailyPlan.strictStatus == "infeasible"
    assert not dailyPlan.emptyDomains
    assert not dailyPlan.deferred
    assignment = assignmentOf(dailyPlan)
    assert assignment.keys() == {parcel.id for parcel in daily}
    model = FleetCsp(instance, daily, rivalHome, planner=planner, late=dailyPlan.late)
    assert all(model.consistent(parcelId, value, assignment) for parcelId, value in assignment.items())
    assert 0 < len(dailyPlan.late) < len(daily) // 4


def testLateParcelsDepartInsideTheirWindowOrLater(daily, dailyPlan):
    windows = {parcel.id: parcel for parcel in daily}
    for parcelId, (_, slot) in assignmentOf(dailyPlan).items():
        assert slot >= windows[parcelId].windowStart


def testEveryRelaxedDeadlineIsNeeded(instance, daily, rivalHome, planner, dailyPlan):
    """No late parcel can be put back on time by itself without breaking the plan's constraints."""
    assignment = assignmentOf(dailyPlan)
    for parcelId in dailyPlan.late:
        model = FleetCsp(instance, daily, rivalHome, planner=planner, late=set(dailyPlan.late) - {parcelId})
        others = {other: value for other, value in assignment.items() if other != parcelId}
        assert not model.consistent(parcelId, assignment[parcelId], others)


def testStrictlyFeasibleDayNeedsNoDeferral(instance, rivalHome, planner):
    depot = instance.start
    cell = min(planner.distancesTo(depot).keys() - {depot}, key=lambda item: planner.cost(depot, item))
    parcels = [Parcel(index, cell, "standard", index % 8, index % 8 + 2, "centre") for index in range(12)]
    result = schedule(instance, parcels, 5_000, rivalHome=rivalHome, planner=planner)
    assert result.strictStatus == "feasible"
    assert not result.late and not result.deferred
    assert len(result.schedule.assignments) == len(parcels)


def testOverflowMovesToTheNextFeasibleSlotAndIsCountedLate(rivalHome, planner):
    instance = Instance.load(vehicleCapacity=1, chargingBays=1)
    depot = instance.start
    cell = min(planner.distancesTo(depot).keys() - {depot}, key=lambda item: planner.cost(depot, item))
    parcels = [Parcel(index, cell, "standard", 0, 1, "centre") for index in range(3)]
    result = schedule(instance, parcels, 5_000, rivalHome=rivalHome, budget=130)
    assert result.strictStatus == "infeasible"
    assert sorted(item.slot for item in result.schedule.assignments) == [0, 1, 2]
    assert len(result.late) == 2 and not result.deferred


def testParcelsThatFitNoSlotAreDeferredNotDropped(rivalHome, planner):
    instance = Instance.load(vehicleCapacity=1, chargingBays=1)
    depot = instance.start
    cell = min(planner.distancesTo(depot).keys() - {depot}, key=lambda item: planner.cost(depot, item))
    slots = instance.project.horizonSlots
    parcels = [Parcel(index, cell, "standard", 0, 2, "centre") for index in range(slots + 3)]
    result = schedule(instance, parcels, 5_000, rivalHome=rivalHome, budget=130)
    assert len(result.schedule.assignments) == slots
    assert len(result.deferred) == 3
    planned = {item.parcelId for item in result.schedule.assignments}
    assert planned.isdisjoint(result.deferred) and planned | set(result.deferred) == set(range(slots + 3))


def testVehicleCannotDepartBeforeItsTourReturns(instance, rivalHome, planner):
    depot = instance.start
    far = max(planner.distancesTo(depot).keys(), key=lambda item: planner.cost(depot, item))
    parcels = [Parcel(0, far, "standard", 0, 2, "east"), Parcel(1, far, "standard", 1, 3, "east")]
    model = FleetCsp(instance, parcels, rivalHome, planner=planner, budget=130)
    away = model.tourSlots(model.loadCost([0]))
    assert away >= 2
    assert not model.consistent(1, (0, 1), {0: (0, 0)})
    assert model.consistent(1, (1, 1), {0: (0, 0)})


def testArrivalBoundHoldsForEveryVisitOrder(instance, daily, rivalHome, planner):
    model = FleetCsp(instance, daily, rivalHome, planner=planner)
    load = [parcel.id for parcel in daily[:4]]
    cost = model.loadCost(load)
    for order in itertools.permutations(load):
        cells = [model.parcels[parcelId].cell for parcelId in order]
        stops = [instance.start, *cells, instance.start]
        legs = [planner.cost(a, b) for a, b in itertools.pairwise(stops)]
        if sum(legs) != cost:
            continue
        for index, parcelId in enumerate(order):
            assert sum(legs[: index + 1]) <= cost - model.inbound[parcelId]


def testBatchConflictCountsMatchSingleCounts(instance, rivalHome, planner):
    parcels = stressParcels(instance)
    rng = np.random.default_rng(3)
    for late in (set(), {parcel.id for parcel in parcels[::2]}):
        model = FleetCsp(instance, parcels, rivalHome, planner=planner, late=late)
        for _ in range(10):
            assignment = {
                parcelId: domain[int(rng.integers(len(domain)))]
                for parcelId in model.variables()
                if (domain := model.domain(parcelId)) and rng.random() < 0.9
            }
            single = {
                parcelId: model.conflicts(parcelId, value, assignment)
                for parcelId, value in assignment.items()
            }
            assert model.conflictCounts(assignment) == single


def testMinConflictsPlansTheStressDayWithoutDroppingParcels(instance, rivalHome, planner):
    parcels = stressParcels(instance)
    result = schedule(
        instance, parcels, 300, method="minConflicts", seed=0, rivalHome=rivalHome, planner=planner
    )
    assert result.strictStatus in ("limit", "unresolved")
    assignment = assignmentOf(result)
    assert len(assignment) + len(result.deferred) == len(parcels)
    model = FleetCsp(instance, parcels, rivalHome, planner=planner, late=result.late)
    assert all(model.consistent(parcelId, value, assignment) for parcelId, value in assignment.items())


def testFixedAssignmentsSurviveDeferral(instance, daily, rivalHome, planner, dailyPlan):
    assignment = assignmentOf(dailyPlan)
    fixed = dict(itertools.islice(sorted(assignment.items()), 5))
    late = set(dailyPlan.late)
    parcels = [
        replace(parcel, windowEnd=instance.project.horizonSlots) if parcel.id in late else parcel
        for parcel in daily
    ]
    result = schedule(instance, parcels, 5_000, rivalHome=rivalHome, planner=planner, fixed=fixed)
    replanned = assignmentOf(result)
    assert all(replanned[parcelId] == value for parcelId, value in fixed.items())
