from dataclasses import replace

from core.Instance import Instance
from experiments.Stamp import printTable, writeCsv
from fleet.FleetCsp import FleetCsp
from fleet.Scheduler import schedule
from world.Parcels import stressParcels
from world.Planner import Planner
from world.World import World


def main(quick=False, instance=None):
    instance = instance if instance is not None else Instance.load()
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
        for seed in range(1 if quick else 5):
            result = schedule(
                instance,
                inputs,
                limit=2_000,
                method="minConflicts",
                seed=seed,
                rivalHome=rivalHome,
                planner=planner,
            )
            model = FleetCsp(instance, inputs, rivalHome, planner=planner, late=result.late)
            assignment = {item.parcelId: (item.vehicle, item.slot) for item in result.schedule.assignments}
            assert len(assignment) + len(result.deferred) == len(inputs)
            assert all(
                model.consistent(parcelId, value, assignment) for parcelId, value in assignment.items()
            )
            rows.append(
                (
                    label,
                    seed,
                    len(inputs),
                    result.strictStatus,
                    result.slotBudget,
                    len(result.emptyDomains),
                    result.strictAssignmentsTried,
                    result.strictRuntime,
                    len(assignment),
                    len(result.late),
                    len(result.deferred),
                    result.steps,
                    result.assignmentsTried,
                    result.runtime,
                )
            )
        print(f"Completed min-conflicts runs for the {label}", flush=True)
    header = [
        "case",
        "seed",
        "parcels",
        "strictStatus",
        "slotCost",
        "emptyDomains",
        "strictValueChanges",
        "strictSeconds",
        "planned",
        "late",
        "deferred",
        "steps",
        "valueChanges",
        "seconds",
    ]
    printTable("Min-conflicts stress experiments", header, rows)
    writeCsv("min_conflicts.csv", header, rows)


if __name__ == "__main__":
    main()
