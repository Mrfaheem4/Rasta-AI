from functools import cache, lru_cache
from typing import Literal

import numpy as np
from fastapi import APIRouter, HTTPException, Query

from core.Config import stampLine
from fleet.FleetCsp import slotCost
from fleet.RoundRobin import roundRobin
from fleet.Scheduler import schedule
from risk.RiskMap import riskCostMap
from world.Disruptions import Disruptions
from world.FleetSimulator import FleetDay
from world.Parcels import dailyParcels
from world.Simulator import rivalStartFor
from world.World import World

# C1, C0 and C2 in the report: C2 drives the C1 schedule on risk-adjusted costs.
DayMode = Literal["csp", "roundRobin", "riskAware"]


def fleetRouter(getInstance, searchLock):
    router = APIRouter(prefix="/day")

    @lru_cache(maxsize=4)
    def solveDay(instance, seed):
        rivalHome = rivalStartFor(World(instance), np.random.default_rng(seed))
        return schedule(instance, dailyParcels(instance), limit=50_000, rivalHome=rivalHome)

    @lru_cache(maxsize=6)
    def runDay(instance, mode, seed, disrupted):
        parcels = dailyParcels(instance)
        rivalHome = rivalStartFor(World(instance), np.random.default_rng(seed))
        if mode != "roundRobin":
            result = solveDay(instance, seed)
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
            costMap = cache(lambda slot: riskCostMap(instance, slot)) if mode == "riskAware" else None
            day = FleetDay(instance, parcels, assignment, budget, seed, costMap, rivalHome=rivalHome)
            try:
                result = day.run(callbacks)
            except FileNotFoundError as error:
                raise HTTPException(
                    503, "Generate risk data with python -m experiments.RiskExperiments"
                ) from error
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
