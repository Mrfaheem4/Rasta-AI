from dataclasses import asdict
from functools import lru_cache

from fastapi import APIRouter

from core.Config import stampLine
from fleet.Scheduler import schedule
from world.Parcels import dailyParcels


def scheduleRouter(getInstance):
    router = APIRouter(prefix="/schedule")

    @lru_cache(maxsize=4)
    def solveDay(instance):
        parcels = dailyParcels(instance)
        result = schedule(instance, parcels, limit=50_000)
        status = "feasible" if result.schedule is not None else "limit" if result.limitHit else "infeasible"
        return {
            "status": status,
            "slotCost": result.slotBudget,
            "fleetSize": instance.project.fleetSize,
            "horizonSlots": instance.project.horizonSlots,
            "parcels": [asdict(parcel) for parcel in parcels],
            "assignments": None
            if result.schedule is None
            else [asdict(item) for item in result.schedule.assignments],
            "emptyDomains": result.emptyDomains,
            "strictStatus": result.strictStatus,
            "late": result.late,
            "deferred": result.deferred,
            "assignmentsTried": result.assignmentsTried,
            "runtime": result.runtime,
            "stamp": stampLine,
        }

    @router.get("")
    def dailySchedule():
        return solveDay(getInstance())

    return router
