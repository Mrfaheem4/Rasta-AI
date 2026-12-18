from functools import lru_cache
from typing import Literal

import numpy as np
from fastapi import APIRouter, HTTPException, Query

from core.Config import stampLine
from fleet.FleetCsp import slotCost
from fleet.RoundRobin import roundRobin
from fleet.Scheduler import schedule
from world.Disruptions import Disruptions
from world.FleetSimulator import FleetDay
from world.Parcels import dailyParcels
from world.Simulator import rivalStartFor
from world.World import World

DayMode = Literal["csp", "roundRobin"]


def fleetRouter(getInstance, searchLock):
    router = APIRouter(prefix="/day")

    @lru_cache(maxsize=4)
    def runDay(instance, mode, seed, disrupted):
        parcels = dailyParcels(instance)
        rivalHome = rivalStartFor(World(instance), np.random.default_rng(seed))
        if mode == "csp":
            result = schedule(instance, parcels, limit=50_000, rivalHome=rivalHome)
            if result.schedule is None:
                return {
                    "status": "limit" if result.limitHit else "infeasible",
                    "mode": mode,
                    "seed": seed,
                    "slotCost": result.slotBudget,
                    "emptyDomains": result.emptyDomains,
                    "stamp": stampLine,
                }
            assignment, budget = result.schedule, result.slotBudget
            plan = {"strictStatus": result.strictStatus, "late": result.late, "deferred": result.deferred}
        else:
            assignment, budget = roundRobin(instance, parcels), slotCost(instance, parcels)
            plan = {}

        with searchLock:
            callbacks = (Disruptions(instance),) if disrupted else ()
            result = FleetDay(instance, parcels, assignment, budget, seed, rivalHome=rivalHome).run(callbacks)
        return {
            "status": "completed",
            "mode": mode,
            "seed": seed,
            "slotCost": budget,
            "disrupted": disrupted,
            "stamp": stampLine,
            **plan,
            **result,
        }

    @router.get("")
    def day(mode: DayMode = "csp", seed: int = Query(default=0, ge=0), disrupted: bool = False):
        return runDay(getInstance(), mode, seed, disrupted)

    @router.post("/step")
    def step(
        index: int = Query(ge=0),
        mode: DayMode = "csp",
        seed: int = Query(default=0, ge=0),
        disrupted: bool = False,
    ):
        result = runDay(getInstance(), mode, seed, disrupted)
        if result["status"] != "completed":
            return result
        frames = result["log"]
        if index >= len(frames):
            raise HTTPException(404, "Frame index is outside the recorded day")
        return {
            "index": index,
            "frame": frames[index],
            "done": index == len(frames) - 1,
            "stamp": stampLine,
        }

    return router
