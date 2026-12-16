from core.Instance import Instance
from experiments.Stamp import printTable, writeCsv
from fleet.FleetCsp import slotCost
from fleet.RoundRobin import roundRobin
from world.FleetSimulator import FleetDay
from world.Parcels import dailyParcels


def main(quick=False, instance=None):
    instance = instance if instance is not None else Instance.load()
    parcels = dailyParcels(instance)
    if quick:
        parcels = parcels[:6]
    budget = slotCost(instance, parcels)
    schedule = roundRobin(instance, parcels)
    rows = []
    for seed in range(1 if quick else 3):
        metrics = FleetDay(instance, parcels, schedule, budget, seed).run()["metrics"]
        rows.append((seed, budget, *metrics.values()))
    header = ["seed", "slotCost", *metrics]
    printTable("Round-robin fleet days", header, rows)
    writeCsv("fleet_round_robin.csv", header, rows)


if __name__ == "__main__":
    main()
