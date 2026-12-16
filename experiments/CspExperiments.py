from time import perf_counter
from typing import NamedTuple

import numpy as np

from algo.Backtracking import backtrack
from algo.MinConflicts import minConflicts
from core.Instance import Instance
from experiments import Plots
from experiments.Stamp import printTable, saveFigure, writeCsv
from experiments.Stats import meanCi
from fleet.FleetCsp import FleetCsp
from fleet.Schedule import Parcel
from world.Parcels import dailyParcels, generateParcels, stressParcels
from world.Planner import Planner
from world.Regions import regionOf
from world.Simulator import rivalStartFor
from world.World import World

methods = ("MRV + FC", "Min-conflicts")


class Trial(NamedTuple):
    case: str
    parcels: int
    seed: int
    method: str
    status: str
    slotCost: int
    emptyDomains: int
    assignmentsTried: int
    seconds: float
    setupSeconds: float


def parcelSet(instance, count, seed):
    if seed == 0 and count == instance.project.parcelsPerDay:
        return dailyParcels(instance)
    if seed == 0 and count == instance.project.stressParcels:
        return stressParcels(instance)
    return generateParcels(instance, count, f"benchmark:{count}:{seed}", includeStops=True)


def runTrial(model, case, seed, method, setupSeconds):
    empty = sum(not model.domain(variable) for variable in model.variables())
    if method == "Min-conflicts":
        solved = minConflicts(model, 2_000, np.random.default_rng(seed))
        feasible = solved.assignment is not None and solved.conflicts == 0
    else:
        solved = backtrack(model, limit=5_000, guided=method == "MRV + FC")
        feasible = solved.assignment is not None

    if feasible:
        assert len(solved.assignment) == len(model.parcels)
        assert all(
            model.consistent(variable, value, solved.assignment)
            for variable, value in solved.assignment.items()
        )
        status = "feasible"
    elif empty:
        status = "empty domains"
    elif solved.limitHit:
        status = "limit"
    else:
        status = "unresolved" if method == "Min-conflicts" else "infeasible"
    return Trial(
        case,
        len(model.parcels),
        seed,
        method,
        status,
        model.slotBudget,
        empty,
        solved.assignmentsTried,
        solved.runtime,
        setupSeconds,
    )


def ablation(rivalHome):
    # Keep the feasible comparison fixture independent of viva fleet overrides.
    instance = Instance.load()
    world = World(instance)
    depot = instance.start
    planner = Planner(world)
    reachable = planner.distancesTo(depot).keys() - {depot}
    nearby = [cell for cell in reachable if abs(cell[0] - rivalHome[0]) + abs(cell[1] - rivalHome[1]) > 6]
    near = min(nearby, key=lambda cell: (planner.cost(depot, cell) + planner.cost(cell, depot), cell))
    region = regionOf(near)
    first, second = instance.project.specialClasses
    parcels = [Parcel(index, near, "standard", 0, 4, region) for index in range(17)]
    parcels += [
        Parcel(17 + index, near, parcelClass, 0, 1, region)
        for index, parcelClass in enumerate([first] * 4 + [second] * 4)
    ]
    rows = []
    for method in ("MRV + FC", "Chronological"):
        start = perf_counter()
        model = FleetCsp(instance, parcels, rivalHome)
        rows.append(runTrial(model, "feasible ablation", 0, method, perf_counter() - start))
    return rows


def main(quick=False, instance=None):
    instance = instance if instance is not None else Instance.load()
    world = World(instance)
    rivalHome = rivalStartFor(world, np.random.default_rng(0))
    sizes = sorted({20, instance.project.parcelsPerDay, 80, instance.project.stressParcels})
    seedCount = 3 if quick else 10
    suffix = "_quick" if quick else ""
    trials, summary = [], []
    for count in sizes:
        for seed in range(seedCount):
            start = perf_counter()
            model = FleetCsp(instance, parcelSet(instance, count, seed), rivalHome)
            setupSeconds = perf_counter() - start
            trials.extend(runTrial(model, "generated day", seed, method, setupSeconds) for method in methods)
        for method in methods:
            rows = [row for row in trials if row.parcels == count and row.method == method]
            meanTried, triedCi = meanCi([row.assignmentsTried for row in rows])
            meanTime, timeCi = meanCi([row.seconds for row in rows])
            setup = float(np.mean([row.setupSeconds for row in rows]))
            summary.append(
                (
                    count,
                    method,
                    meanTried,
                    triedCi,
                    meanTime,
                    timeCi,
                    setup,
                    sum(row.status == "feasible" for row in rows),
                    sum(row.status == "empty domains" for row in rows),
                    sum(row.status == "limit" for row in rows),
                    seedCount,
                )
            )

    header = [
        "parcels",
        "method",
        "meanTried",
        "triedCi95",
        "meanSeconds",
        "secondsCi95",
        "meanSetupSeconds",
        "feasible",
        "emptyDomainRuns",
        "limited",
        "seeds",
    ]
    official = {instance.project.parcelsPerDay, instance.project.stressParcels}
    printTable(
        "Daily and stress scheduler comparison", header, [row for row in summary if row[0] in official]
    )
    writeCsv(f"csp_comparison{suffix}.csv", header, summary)
    ablationRows = ablation(rivalHome)
    printTable("Feasible fixture ablation", list(Trial._fields), ablationRows)
    writeCsv(f"csp_trials{suffix}.csv", Trial._fields, [*trials, *ablationRows])
    figure = Plots.cspScaling(summary, methods)
    saveFigure(figure, f"csp_scaling{suffix}.png")
    import matplotlib.pyplot as plt

    plt.close(figure)


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Benchmark the fleet scheduling algorithms.")
    parser.add_argument("--quick", action="store_true", help="run three seeds instead of ten")
    main(quick=parser.parse_args().quick)
