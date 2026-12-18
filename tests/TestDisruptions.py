import numpy as np
import pytest

from core.Instance import Instance
from fleet.FleetCsp import daySlotCost
from fleet.Scheduler import schedule
from world.Disruptions import Disruptions
from world.FleetSimulator import FleetDay
from world.Parcels import dailyParcels
from world.Simulator import rivalStartFor
from world.World import World


@pytest.fixture(scope="module")
def disruptedDay():
    instance = Instance.load()
    parcels = dailyParcels(instance)
    rivalHome = rivalStartFor(World(instance), np.random.default_rng(0))
    planned = schedule(instance, parcels, 50_000, rivalHome=rivalHome)
    day = FleetDay(instance, parcels, planned.schedule, daySlotCost(instance), 0, rivalHome=rivalHome)
    result = day.run((Disruptions(instance),))
    return instance, day, result


def events(result, kind):
    return [
        (frame["slot"], event)
        for frame in result["log"]
        for event in frame["events"]
        if event["type"] == kind
    ]


def testEveryDisruptionTriggersAReschedule(disruptedDay):
    instance, _, result = disruptedDay
    disruptions = events(result, "disruption")
    repairs = events(result, "reschedule")
    assert [(slot, event["kind"]) for slot, event in disruptions] == [
        (slot, kind) for slot, kind, _ in sorted(instance.project.disruptions)
    ]
    assert [slot for slot, _ in repairs] == [slot for slot, _ in disruptions]


def testRepairsRespectOutageAndBreakdown(disruptedDay):
    instance, day, _ = disruptedDay
    outage = next(slot for slot, kind, _ in instance.project.disruptions if kind == "depot_outage")
    breakdown, vehicle = next(
        (slot, target) for slot, kind, target in instance.project.disruptions if kind == "vehicle_breakdown"
    )
    assert not day.loads[outage]
    for slot in range(breakdown, instance.project.horizonSlots):
        assert all(item.vehicle != vehicle for item in day.loads[slot])


def testColdChainAfterBreakdownUsesTheRemainingCapableVan(disruptedDay):
    instance, day, _ = disruptedDay
    breakdown, broken = next(
        (slot, target) for slot, kind, target in instance.project.disruptions if kind == "vehicle_breakdown"
    )
    capable = {
        vehicle
        for vehicle, classes in instance.project.vehicleCapabilities.items()
        if "cold_chain" in classes
    } - {broken}
    for slot in range(breakdown, instance.project.horizonSlots):
        for item in day.loads[slot]:
            if day.parcels[item.parcelId].parcelClass == "cold_chain":
                assert item.vehicle in capable


def testRescheduledParcelsAreNeverDropped(disruptedDay):
    _, day, result = disruptedDay
    metrics = result["metrics"]
    outcomes = {outcome["parcel"] for outcome in result["outcomes"]}
    assert outcomes == set(day.parcels)
    assert metrics["parcels"] == len(day.parcels) == 51
    assert metrics["lateIncludingDeferred"] == metrics["late"] + metrics["deferred"]
