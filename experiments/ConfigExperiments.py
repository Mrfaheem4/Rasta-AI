import argparse
from collections import defaultdict

import matplotlib.pyplot as plt
import numpy as np

from core.Instance import Instance
from experiments.Plots import configurationComparison
from experiments.Stamp import printTable, saveFigure, writeCsv
from experiments.Stats import meanCi
from fleet.FleetCsp import daySlotCost
from fleet.RoundRobin import roundRobin
from fleet.Scheduler import schedule
from risk.RiskMap import riskCostMap
from world.Disruptions import Disruptions
from world.FleetSimulator import FleetDay
from world.Parcels import dailyParcels
from world.Planner import Planner
from world.Simulator import rivalStartFor
from world.World import World

configurations = ("C0", "C1", "C2")
scenarios = ("normal", "disrupted")
metricNames = ("onTimeRate", "totalCost", "thefts", "rivalBlocks", "lateIncludingDeferred")


def runDays(instance, seedCount):
    parcels = dailyParcels(instance)
    world = World(instance)
    planner = Planner(world)
    baseline = roundRobin(instance, parcels)
    budget = daySlotCost(instance)
    maps = {}
    rows = []

    def adjusted(slot):
        if slot not in maps:
            maps[slot] = riskCostMap(instance, slot)
        return maps[slot]

    for seed in range(seedCount):
        home = rivalStartFor(world, np.random.default_rng(seed))
        # The theft rule depends on the rival home, so each seeded day is solved again.
        planned = schedule(instance, parcels, limit=50_000, rivalHome=home, planner=planner)
        for configuration in configurations:
            assignment = baseline if configuration == "C0" else planned.schedule
            costMap = adjusted if configuration == "C2" else None
            plan = (
                ("roundRobin", 0, 0, 0)
                if configuration == "C0"
                else (
                    planned.strictStatus,
                    len(planned.emptyDomains),
                    len(planned.late),
                    len(planned.deferred),
                )
            )
            for scenario in scenarios:
                callbacks = (Disruptions(instance),) if scenario == "disrupted" else ()
                day = FleetDay(instance, parcels, assignment, budget, seed, costMap, rivalHome=home)
                metrics = day.run(callbacks)["metrics"]
                values = tuple(metrics[name] for name in metricNames)
                rows.append((scenario, seed, configuration, "completed", *plan, *values))
        print(f"Completed configuration checks for seed {seed}", flush=True)
    return rows


def summarized(rows):
    groups = defaultdict(list)
    for scenario, seed, config, status, _, _, _, _, *values in rows:
        if status == "completed":
            groups[scenario, config].append((seed, values))
    results = []
    pairs = []
    for scenario in scenarios:
        for config in configurations:
            completed = groups[scenario, config]
            for index, name in enumerate(metricNames):
                values = [metrics[index] for _, metrics in completed]
                results.append((scenario, config, name, len(values), *interval(values)))
        for left, right in (("C0", "C1"), ("C1", "C2")):
            before, after = dict(groups[scenario, left]), dict(groups[scenario, right])
            pairedSeeds = sorted(before.keys() & after.keys())
            for index, name in enumerate(metricNames):
                values = [after[seed][index] - before[seed][index] for seed in pairedSeeds]
                pairs.append((scenario, f"{right}-{left}", name, len(values), *interval(values)))
    return results, pairs


def interval(values):
    if not values:
        return None, None
    mean, ci = meanCi(values)
    return mean, ci if len(values) > 1 else None


def main(quick=False, instance=None):
    instance = instance if instance is not None else Instance.load()
    suffix = "_quick" if quick else ""
    rows = runDays(instance, 3 if quick else 10)
    summary, pairs = summarized(rows)
    writeCsv(
        f"config_days{suffix}.csv",
        [
            "scenario",
            "seed",
            "configuration",
            "status",
            "plan",
            "emptyDomains",
            "plannedLate",
            "plannedDeferred",
            *metricNames,
        ],
        rows,
    )
    fields = ["scenario", "configuration", "metric", "days", "mean", "ci95"]
    printTable("Fleet configuration means", fields, summary)
    writeCsv(f"config_comparison{suffix}.csv", fields, summary)
    pairFields = ["scenario", "comparison", "metric", "pairs", "meanDifference", "ci95"]
    printTable("Paired differences", pairFields, pairs)
    writeCsv(f"config_pairs{suffix}.csv", pairFields, pairs)
    fig = configurationComparison(summary, configurations, scenarios, metricNames)
    saveFigure(fig, f"config_comparison{suffix}.png")
    plt.close(fig)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Compare seeded fleet dispatch configurations.")
    parser.add_argument("--quick", action="store_true", help="run three seeds instead of ten")
    main(quick=parser.parse_args().quick)
