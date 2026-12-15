from hashlib import sha256

import numpy as np

from fleet.Schedule import Parcel
from world.Planner import Planner
from world.Regions import regionOf
from world.World import World


def dailyParcels(instance):
    project = instance.project
    if not 1 <= project.windowWidth <= project.horizonSlots:
        raise ValueError("window width must be between one and the scheduling horizon")
    classes = ("standard", *project.specialClasses)
    if project.parcelsPerDay < max(len(instance.stops), len(project.specialClasses)):
        raise ValueError("the parcel count must cover all instance stops and special classes")

    seed = int.from_bytes(sha256(f"{instance.instanceId}:daily".encode()).digest()[:8], "big")
    rng = np.random.default_rng(seed)
    reachable = sorted(Planner(World(instance)).distancesTo(instance.start).keys() - {instance.start})
    destinations = [*instance.stops]
    destinations.extend(
        reachable[i] for i in rng.integers(len(reachable), size=project.parcelsPerDay - len(destinations))
    )
    probabilities = (
        [0.7, *([0.3 / len(project.specialClasses)] * len(project.specialClasses))]
        if (project.specialClasses)
        else [1.0]
    )
    parcelClasses = rng.choice(classes, size=len(destinations), p=probabilities)
    specialIndices = rng.permutation(len(destinations))[: len(project.specialClasses)]
    for index, parcelClass in zip(specialIndices, project.specialClasses, strict=True):
        parcelClasses[index] = parcelClass

    return [
        Parcel(index, cell, str(parcelClass), int(start), int(start) + project.windowWidth, regionOf(cell))
        for index, (cell, parcelClass, start) in enumerate(
            zip(
                destinations,
                parcelClasses,
                rng.integers(project.horizonSlots - project.windowWidth + 1, size=len(destinations)),
                strict=True,
            )
        )
    ]
