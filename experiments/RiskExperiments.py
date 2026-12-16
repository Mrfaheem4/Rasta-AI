import argparse
from collections import Counter
from dataclasses import asdict, fields

import numpy as np

from core.Instance import Instance
from experiments.RiskRouteExperiments import referenceRoute, routeStudy
from experiments.Stamp import printTable, writeCsv
from fleet.FleetCsp import slotCost
from risk.TripSimulator import Trip, TripSimulator
from world.Parcels import dailyParcels


def main(quick=False, instance=None):
    instance = instance if instance is not None else Instance.load()
    parcels = dailyParcels(instance)
    perSlot = slotCost(instance, parcels)
    simulator = TripSimulator(instance, perSlot)
    rng = np.random.default_rng(int(instance.instanceId, 16))
    trips = [
        simulator.run(parcels[index], rng)
        for index in rng.integers(len(parcels), size=300 if quick else 2000)
    ]
    rows = [asdict(trip) for trip in trips]
    header = [field.name for field in fields(Trip)]
    writeCsv("bn_runs.csv", header, (row.values() for row in rows))
    printTable(
        "Risk simulation", ["instance", "trips", "slotCost"], [(instance.instanceId, len(rows), perSlot)]
    )

    summary = []
    for name in header:
        counts = Counter(row[name] for row in rows)
        for value, count in sorted(counts.items()):
            delays = sum(row["delay"] for row in rows if row[name] == value)
            summary.append((name, value, count, count / len(rows), delays / count))
    printTable(
        "Risk marginals and observed delays", ["variable", "value", "count", "frequency", "P(delay)"], summary
    )

    referenceRoute(instance)
    if not quick and instance.project.riskLambda > 0:
        routeStudy(instance)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Generate stamped trip data for the Bayesian network.")
    parser.add_argument("--quick", action="store_true", help="simulate 300 trips")
    main(quick=parser.parse_args().quick)
