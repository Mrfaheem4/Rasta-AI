from hashlib import sha256

import numpy as np

from fleet.Schedule import Parcel
from world.Planner import Planner
from world.Regions import regionOf
from world.World import World


def generateParcels(instance, count, purpose, *, firstId=0, earliest=0, includeStops=False):
    project = instance.project
    latest = project.horizonSlots - project.windowWidth
    if not 1 <= project.windowWidth <= project.horizonSlots or not 0 <= earliest <= latest:
        raise ValueError("parcel windows must fit inside the scheduling horizon")

    destinations = list(instance.stops) if includeStops else []
    if count < len(destinations) or (includeStops and count < len(project.specialClasses)):
        raise ValueError("the parcel count must cover the required stops and special classes")

    seed = int.from_bytes(sha256(f"{instance.instanceId}:{purpose}".encode()).digest()[:8], "big")
    rng = np.random.default_rng(seed)
    reachable = sorted(Planner(World(instance)).distancesTo(instance.start).keys() - {instance.start})
    destinations.extend(reachable[i] for i in rng.integers(len(reachable), size=count - len(destinations)))

    special = project.specialClasses
    probabilities = [0.7, *([0.3 / len(special)] * len(special))] if special else [1.0]
    parcelClasses = rng.choice(("standard", *special), size=count, p=probabilities)
    specialIndices = rng.permutation(count)[: len(special)]
    for index, parcelClass in zip(specialIndices, special[:count], strict=True):
        parcelClasses[index] = parcelClass

    starts = rng.integers(earliest, latest + 1, size=count)
    return [
        Parcel(
            firstId + index,
            cell,
            str(parcelClass),
            int(start),
            int(start) + project.windowWidth,
            regionOf(cell),
        )
        for index, (cell, parcelClass, start) in enumerate(
            zip(destinations, parcelClasses, starts, strict=True)
        )
    ]


def dailyParcels(instance):
    return generateParcels(instance, instance.project.parcelsPerDay, "daily", includeStops=True)


def stressParcels(instance):
    return generateParcels(instance, instance.project.stressParcels, "stress", includeStops=True)


def rushParcels(instance):
    parcels = []
    firstId = max(instance.project.parcelsPerDay, instance.project.stressParcels)
    for slot, kind, count in sorted(instance.project.disruptions):
        if kind == "rush_parcel":
            parcels.extend(
                generateParcels(
                    instance,
                    count,
                    f"rush:{slot}:{len(parcels)}",
                    firstId=firstId + len(parcels),
                    earliest=slot,
                )
            )
    return parcels


def main():
    from collections import Counter

    from core.Instance import Instance
    from experiments.Stamp import printTable

    instance = Instance.load()
    rows = []
    for name, generate in (("daily", dailyParcels), ("stress", stressParcels), ("rush", rushParcels)):
        parcels = generate(instance)
        for attribute in ("parcelClass", "region", "windowStart"):
            counts = Counter(getattr(parcel, attribute) for parcel in parcels)
            rows.extend((name, attribute, value, count) for value, count in sorted(counts.items()))
    printTable("Seeded fleet parcels", ["set", "category", "value", "count"], rows)


if __name__ == "__main__":
    main()
