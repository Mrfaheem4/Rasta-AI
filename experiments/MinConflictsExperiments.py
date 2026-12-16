from dataclasses import replace

from core.Instance import Instance
from experiments.Stamp import printTable, writeCsv
from fleet.FleetCsp import FleetCsp
from fleet.Scheduler import schedule
from world.Parcels import stressParcels
from world.Planner import Planner
from world.World import World


def main():
    instance = Instance.load()
    parcels = stressParcels(instance)
    world = World(instance)
    planner = Planner(world)
    depot = instance.start
    cells = planner.distancesTo(depot).keys() - {depot}
    near = min(cells, key=lambda cell: (planner.cost(depot, cell) + planner.cost(cell, depot), cell))
    rivalHome = max(cells, key=lambda cell: (planner.cost(depot, cell), cell))
    fixture = [
        replace(parcel, cell=near, windowStart=0, windowEnd=instance.project.horizonSlots)
        for parcel in parcels
    ]
    rows = []
    for label, inputs in (("generated stress day", parcels), ("feasible comparison fixture", fixture)):
        model = FleetCsp(instance, inputs, rivalHome)
        for seed in range(5):
            result = schedule(
                instance, inputs, limit=2_000, method="minConflicts", seed=seed, rivalHome=rivalHome
            )
            if result.schedule is not None:
                assignment = {
                    item.parcelId: (item.vehicle, item.slot) for item in result.schedule.assignments
                }
                assert len(assignment) == len(inputs)
                assert all(
                    model.consistent(parcelId, value, assignment) for parcelId, value in assignment.items()
                )
            rows.append(
                (
                    label,
                    seed,
                    len(inputs),
                    statusFor(result),
                    result.slotBudget,
                    len(result.emptyDomains),
                    result.conflicts,
                    result.steps,
                    result.assignmentsTried,
                    result.runtime,
                )
            )
    header = [
        "case",
        "seed",
        "parcels",
        "status",
        "slotCost",
        "emptyDomains",
        "conflicts",
        "steps",
        "valueChanges",
        "seconds",
    ]
    printTable("Min-conflicts stress experiments", header, rows)
    writeCsv("min_conflicts.csv", header, rows)


def statusFor(result):
    if result.schedule is not None:
        return "feasible"
    if result.emptyDomains:
        return "empty domains"
    if result.limitHit:
        return "step limit"
    return "unresolved conflicts"


if __name__ == "__main__":
    main()
