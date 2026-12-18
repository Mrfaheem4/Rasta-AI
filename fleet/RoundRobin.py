from collections import defaultdict

from fleet.Schedule import Assignment, Schedule


def roundRobin(instance, parcels):
    """Assign each parcel to an early slot on a capable van, ignoring delivery windows."""
    project = instance.project
    loads = defaultdict(int)
    loadingVans = defaultdict(set)
    assignments = []
    nextVan = 0
    for parcel in parcels:
        for slot in range(project.horizonSlots):
            for offset in range(project.fleetSize):
                van = (nextVan + offset) % project.fleetSize
                key = (van, slot)
                compatible = parcel.parcelClass in project.vehicleCapabilities[van]
                hasBay = van in loadingVans[slot] or len(loadingVans[slot]) < project.chargingBays
                if compatible and hasBay and loads[key] < project.vehicleCapacity:
                    assignments.append(Assignment(parcel.id, van, slot))
                    loads[key] += 1
                    loadingVans[slot].add(van)
                    nextVan = (van + 1) % project.fleetSize
                    break
            else:
                continue
            break
    return Schedule(tuple(assignments))
