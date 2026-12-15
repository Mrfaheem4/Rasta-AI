from typing import Literal

import numpy as np
from fastapi import APIRouter, HTTPException

from core.Config import stampLine
from risk.RiskMap import riskMap
from world.Regions import regionOf

Region = Literal["north", "south", "east", "west", "centre"]
Weather = Literal["clear", "rain"]


def riskRouter(getInstance):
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
        return grid, {"slot": slot, "lambda": instance.project.riskLambda, "stamp": stampLine}

    @router.get("")
    def grid(
        slot: int,
        weather: Weather | None = None,
        publicEvent: bool | None = None,
        sensorOutage: bool | None = None,
    ):
        values, metadata = calculate(slot, weather, publicEvent, sensorOutage)
        return {**metadata, "risk": np.where(np.isfinite(values), values, None).tolist()}

    @router.get("/query")
    def query(
        region: Region,
        slot: int,
        weather: Weather | None = None,
        publicEvent: bool | None = None,
        sensorOutage: bool | None = None,
    ):
        grid, metadata = calculate(slot, weather, publicEvent, sensorOutage)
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

    return router
