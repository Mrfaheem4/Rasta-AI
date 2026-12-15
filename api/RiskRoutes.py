from typing import Literal

import numpy as np
from fastapi import APIRouter, HTTPException

from core.Config import stampLine
from risk.RiskMap import applyRiskCosts, riskMap, routeCosts
from world.Planner import plan
from world.Regions import regionOf
from world.World import World

Region = Literal["north", "south", "east", "west", "centre"]
Weather = Literal["clear", "rain"]


def riskRouter(getInstance, searchLock):
    router = APIRouter(prefix="/risk")

    def calculate(slot, weather, publicEvent, sensorOutage):
        instance = getInstance()
        evidence = {
            key: value
            for key, value in {
                "weather": weather,
                "publicEvent": publicEvent,
                "sensorOutage": sensorOutage,
            }.items()
            if value is not None
        }
        try:
            grid = riskMap(instance, slot, evidence)
        except FileNotFoundError as error:
            raise HTTPException(
                503, "Generate risk data with python -m experiments.RiskExperiments"
            ) from error
        except ValueError as error:
            raise HTTPException(400, str(error)) from error
        return (
            instance,
            grid,
            {
                "slot": slot,
                "horizonSlots": instance.project.horizonSlots,
                "lambda": instance.project.riskLambda,
                "stamp": stampLine,
            },
        )

    @router.get("")
    def grid(
        slot: int,
        weather: Weather | None = None,
        publicEvent: bool | None = None,
        sensorOutage: bool | None = None,
    ):
        _, values, metadata = calculate(slot, weather, publicEvent, sensorOutage)
        return {**metadata, "risk": np.where(np.isfinite(values), values, None).tolist()}

    @router.get("/query")
    def query(
        region: Region,
        slot: int,
        weather: Weather | None = None,
        publicEvent: bool | None = None,
        sensorOutage: bool | None = None,
    ):
        _, grid, metadata = calculate(slot, weather, publicEvent, sensorOutage)
        probabilities = [
            grid[row, col]
            for row, col in np.argwhere(np.isfinite(grid))
            if regionOf((int(row), int(col))) == region
        ]
        if not probabilities:
            raise HTTPException(404, "No drivable cells in the requested region")
        return {
            **metadata,
            "region": region,
            "delayProbability": float(np.mean(probabilities)),
            "cells": len(probabilities),
        }

    @router.get("/routes")
    def routes(
        slot: int,
        stop: int | None = None,
        weather: Weather | None = None,
        publicEvent: bool | None = None,
        sensorOutage: bool | None = None,
    ):
        instance, risk, metadata = calculate(slot, weather, publicEvent, sensorOutage)
        if stop is not None and not 1 <= stop <= len(instance.stops):
            raise HTTPException(400, "Stop is outside the delivery list")
        goals = instance.stops if stop is None else (instance.stops[stop - 1],)
        adjusted = applyRiskCosts(instance, risk)
        world = World(instance)
        with searchLock:
            plain = plan(instance, instance.start, goals)
            riskAware = plan(instance, instance.start, goals, adjusted)

        results = {}
        for name, result in (("plain", plain), ("riskAware", riskAware)):
            if not result.found:
                raise HTTPException(422, "No route reaches the selected delivery stops")
            baseCost, riskAdjustedCost, _ = routeCosts(world, result, adjusted, risk)
            results[name] = {
                "path": [state[0] for state in result.path],
                "baseCost": baseCost,
                "riskAdjustedCost": riskAdjustedCost,
                "nodesExpanded": result.nodesExpanded,
            }
        return {**metadata, **results}

    return router
