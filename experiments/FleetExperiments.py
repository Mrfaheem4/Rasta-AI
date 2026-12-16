from core.Instance import Instance
from experiments.Stamp import printTable, writeCsv
from fleet.FleetCsp import slotCost
from fleet.RoundRobin import roundRobin
from world.Disruptions import Disruptions
from world.FleetSimulator import FleetDay
from world.Parcels import dailyParcels


def main(quick=False, instance=None):
    instance = instance if instance is not None else Instance.load()
    parcels = dailyParcels(instance)
    if quick:
        parcels = parcels[:6]
    budget = slotCost(instance, parcels)
    schedule = roundRobin(instance, parcels)
    rows, comparisons, events = [], [], []
    for seed in range(1 if quick else 3):
        for name, callbacks in (("normal", ()), ("disrupted", (Disruptions(instance),))):
            result = FleetDay(instance, parcels, schedule, budget, seed).run(callbacks)
            metrics = result["metrics"]
            comparisons.append((name, seed, budget, *metrics.values()))
            if name == "normal":
                rows.append((seed, budget, *metrics.values()))
            for frame in result["log"]:
                for event in frame["events"]:
                    if event["type"] in ("disruption", "reschedule"):
                        events.append((name, seed, frame["slot"], event))

    header = ["seed", "slotCost", *metrics]
    printTable("Normal and disrupted round-robin fleet days", ["scenario", *header], comparisons)
    writeCsv("fleet_round_robin.csv", header, rows)
    writeCsv("fleet_day_comparison.csv", ["scenario", *header], comparisons)
    writeCsv("fleet_disruptions.csv", ["scenario", "seed", "slot", "event"], events)


if __name__ == "__main__":
    main()
