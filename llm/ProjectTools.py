from dataclasses import asdict, replace

import numpy as np

from core.Config import stampLine
from fleet.FleetCsp import slotCost
from fleet.RoundRobin import roundRobin
from fleet.Scheduler import reschedule
from llm.Tools import baseInstance, planRoute, tunnelShortcut
from risk.RiskMap import regionRisk
from world.Disruptions import Disruptions
from world.FleetSimulator import FleetDay
from world.Parcels import dailyParcels, generateParcels
from world.Simulator import rivalStartFor
from world.World import World

regions = ("north", "south", "east", "west", "centre")


def simulateDay(seed=0, disrupted=False):
    instance = baseInstance()
    parcels = dailyParcels(instance)
    baseline = roundRobin(instance, parcels)
    day = FleetDay(instance, parcels, baseline, slotCost(instance, parcels), seed)
    result = day.run((Disruptions(instance),) if disrupted else ())
    return {"mode": "roundRobin", "seed": seed, "disrupted": disrupted, "metrics": result["metrics"]}


def rescheduleDay(event, slot, vehicle=None, slots=None, count=None, parcelClass=None, parcelId=None):
    """Calculate a stateless repair proposal for the generated day."""
    instance = baseInstance()
    project = instance.project
    parcels = dailyParcels(instance)
    budget = slotCost(instance, parcels)
    world = World(instance)
    home = rivalStartFor(world, np.random.default_rng(0))
    day = FleetDay(instance, parcels, roundRobin(instance, parcels), budget, rivalHome=home)
    day.run(untilSlot=slot)
    fixedIds = set(day.delivered) | {parcel for van in day.vans for parcel in van.cargo}
    if parcelId in fixedIds:
        return {"status": "alreadyInProgressOrDelivered", "parcelId": parcelId}
    pending = [parcel for parcel in parcels if parcel.id not in fixedIds]
    unavailable = {(van.id, slot) for van in day.vans if van.cargo or van.cell != instance.start}
    closed = ()
    if event == "vehicle_breakdown":
        unavailable.update((vehicle, at) for at in range(slot, project.horizonSlots))
    elif event == "depot_outage":
        closed = tuple(range(slot, min(slot + slots, project.horizonSlots)))
    elif event == "rush_parcel":
        new = generateParcels(
            instance,
            count,
            f"dispatch:{slot}:{parcelClass}",
            firstId=len(parcels),
            earliest=min(slot, project.horizonSlots - project.windowWidth),
        )
        pending.extend(replace(parcel, parcelClass=parcelClass) for parcel in new)

    proposed, deferred, tried, _ = reschedule(
        instance,
        pending,
        home,
        slot,
        budget,
        planner=day.basePlanner,
        unavailable=unavailable,
        closedSlots=closed,
        priorityParcel=parcelId,
    )
    return {
        "status": "proposed",
        "event": event,
        "slot": slot,
        "fixedAssignments": len(fixedIds),
        "fleetSize": project.fleetSize,
        "horizonSlots": project.horizonSlots,
        "slotCost": budget,
        "parcels": [asdict(parcel) for parcel in pending],
        "assignments": [
            {"parcelId": item.parcelId, "vehicle": item.vehicle, "slot": item.slot}
            for item in proposed.assignments
        ],
        "deferred": list(deferred),
        "assignmentsTried": tried,
    }


def queryRisk(region, slot):
    instance = baseInstance()
    probability, cells = regionRisk(instance, slot, region)
    return {
        "region": region,
        "slot": slot,
        "delayProbability": probability,
        "cells": cells,
        "riskMultiplier": 1 + instance.project.riskLambda * probability,
    }


projectTools = {
    "plan_route": planRoute,
    "simulate": simulateDay,
    "reschedule": rescheduleDay,
    "query_risk": queryRisk,
    "tunnelShortcut": tunnelShortcut,
}


def schema(name, description, required, **properties):
    return {
        "name": name,
        "description": description,
        "parameters": {
            "type": "object",
            "required": required,
            "properties": properties,
            "additionalProperties": False,
        },
    }


def enum(*values):
    return {"type": "string", "enum": list(values)}


integer = {"type": "integer"}
projectSpecs = [
    schema(
        "plan_route",
        "Plan the delivery route. Provide riskSlot to use risk-adjusted costs.",
        [],
        order={"type": "array", "items": integer, "uniqueItems": True},
        avoidTerrain={"type": "array", "items": enum("road", "grass", "mud", "ford")},
        maxCost={"type": "number"},
        start={"type": "array", "items": integer, "minItems": 2, "maxItems": 2},
        riskSlot=integer,
    ),
    schema(
        "simulate",
        "Run the round-robin fleet day and report metrics.",
        [],
        seed=integer,
        disrupted={"type": "boolean"},
    ),
    schema(
        "reschedule",
        "Propose a schedule repair. Requires operator confirmation.",
        ["event", "slot"],
        event=enum("vehicle_breakdown", "depot_outage", "rush_parcel", "priority"),
        slot=integer,
        vehicle=integer,
        slots=integer,
        count=integer,
        parcelClass=enum("standard", "fragile", "cold_chain", "hazmat"),
        parcelId=integer,
    ),
    schema(
        "query_risk",
        "Estimate delay probability and cost multiplier for the region and slot.",
        ["region", "slot"],
        region=enum(*regions),
        slot=integer,
    ),
    schema(
        "tunnelShortcut",
        "Extra tool for the tunnel twist.",
        ["fromStop", "toStop"],
        fromStop=integer,
        toStop=integer,
    ),
]


def stampedProjectResult(name, arguments):
    return {**projectTools[name](**arguments), "stamp": stampLine}
