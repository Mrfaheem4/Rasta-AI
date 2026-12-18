import csv
import math
from functools import lru_cache

import numpy as np
from pgmpy.inference import VariableElimination

from core.Output import outputDirectory
from risk.BayesNet import buildModel, estimateCpts, states
from risk.TripSimulator import rushSlots
from world.CostMap import buildCostMap
from world.Regions import regionOf


@lru_cache(maxsize=1)
def loadInference(path, modifiedTime, size):
    with path.open(encoding="utf-8", newline="") as handle:
        rows = csv.DictReader(line for line in handle if not line.startswith("#"))
        return VariableElimination(buildModel(estimateCpts(rows)))


@lru_cache(maxsize=128)
def delayProbability(inference, evidence):
    query = inference.query(["delay"], evidence=dict(evidence), show_progress=False)
    return float(query.get_value(delay="True"))


def riskMap(instance, slot, evidence=None):
    if not 0 <= slot < instance.project.horizonSlots:
        raise ValueError("slot is outside the scheduling horizon")
    supplied = {name: str(value) for name, value in (evidence or {}).items()}
    allowed = {"weather", "publicEvent", "sensorOutage"}
    for name, value in supplied.items():
        if name not in allowed or value not in states[name]:
            raise ValueError(f"invalid risk evidence: {name}={value!r}")

    tripData = outputDirectory.get() / "bn_runs.csv"
    file = tripData.stat()
    inference = loadInference(tripData, file.st_mtime_ns, file.st_size)
    risk = np.full(instance.grid.shape, np.nan)
    for row, col in np.argwhere(instance.grid >= 0):
        cell = (int(row), int(col))
        cellEvidence = {**supplied, "rushHour": str(slot in rushSlots)}
        if regionOf(cell) != "centre":
            cellEvidence["publicEvent"] = "False"
        if instance.grid[cell] in (2, 3):
            cellEvidence["congestion"] = "high"
        risk[cell] = delayProbability(inference, tuple(sorted(cellEvidence.items())))
    return risk


def riskCostMap(instance, slot, evidence=None):
    return applyRiskCosts(instance, riskMap(instance, slot, evidence))


def applyRiskCosts(instance, risk):
    weight = instance.project.riskLambda
    if not math.isfinite(weight) or weight < 0:
        raise ValueError("risk weight must be finite and non-negative")
    base = buildCostMap(instance.grid, instance.terrainCost)
    free = np.isfinite(base)
    base[free] *= 1 + weight * risk[free]
    return base


def routeCosts(world, result, adjusted, risk):
    plain, weighted = 0.0, 0.0
    probabilities = []
    for source, target, action in zip(result.path[:-1], result.path[1:], result.actions, strict=True):
        cell = target[0]
        baseCost = next(
            cost
            for name, destination, cost in world.neighbors(source[0])
            if name == action and destination == cell
        )
        plain += baseCost
        weighted += baseCost if action == "teleport" else adjusted[cell]
        probabilities.append(risk[cell])
    return plain, weighted, float(np.mean(probabilities))


def regionRisk(instance, slot, region, evidence=None):
    return regionMean(riskMap(instance, slot, evidence), region)


def regionMean(grid, region):
    values = [
        grid[row, col]
        for row, col in np.argwhere(np.isfinite(grid))
        if regionOf((int(row), int(col))) == region
    ]
    if not values:
        raise ValueError("No drivable cells in the requested region")
    return float(np.mean(values)), len(values)
