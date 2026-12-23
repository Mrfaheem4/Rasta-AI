import math
from time import perf_counter

from algo.TourCost import minimumPathCost
from fleet.Scheduler import repair
from world.Parcels import generateParcels


class Disruptions:
    def __init__(self, instance):
        project = instance.project
        # A live fleetSize change can remove the van that a generated breakdown names.
        removedVans = range(project.fleetSize, len(project.vehicleCapabilities))
        self.events = tuple(
            event
            for event in sorted(project.disruptions)
            if event[1] != "vehicle_breakdown" or event[2] not in removedVans
        )
        self.nextParcelId = max(project.parcelsPerDay, project.stressParcels)

    def __call__(self, day, slot):
        events = [(kind, target) for at, kind, target in self.events if at == slot]
        for kind, target in events:
            if kind == "rush_parcel":
                first = max(self.nextParcelId, max(day.parcels, default=-1) + 1)
                parcels = generateParcels(
                    day.instance,
                    target,
                    f"rush:{slot}:{first}",
                    firstId=first,
                    earliest=min(slot, day.project.horizonSlots - day.project.windowWidth),
                )
                day.parcels.update((parcel.id, parcel) for parcel in parcels)
                day.deferred.update(parcel.id for parcel in parcels)
                self.nextParcelId = first + len(parcels)
            elif kind == "depot_outage":
                day.closedSlots.update(range(slot, min(slot + target, day.project.horizonSlots)))
            elif kind == "vehicle_breakdown":
                if not 0 <= target < len(day.vans):
                    raise ValueError(f"invalid breakdown vehicle: {target}")
                day.disabledVans.add(target)
            else:
                raise ValueError(f"unsupported fleet disruption: {kind}")
            day.record([{"type": "disruption", "kind": kind, "target": target}])
            self.reassign(day, slot)

    @staticmethod
    def returnSlots(day, van):
        """Slots a van still needs to deliver its cargo and drive back to the depot."""
        start = day.instance.start
        if not van.cargo and van.cell == start:
            return 0
        cells = [day.parcels[parcel].cell for parcel in van.cargo]
        cost = minimumPathCost(van.cell, cells, start, day.basePlanner.cost)
        return max(1, math.ceil(cost / day.perSlot))

    def reassign(self, day, slot):
        future = {
            item.parcelId: (item.vehicle, item.slot)
            for at, items in day.loads.items()
            if at >= slot
            for item in items
        }
        waiting = {parcel for van in day.vans for parcel in van.waiting}
        pending = set(future) | waiting | day.deferred
        frozen = set(day.delivered) | {parcel for van in day.vans for parcel in van.cargo}
        parcels = [day.parcels[parcel] for parcel in sorted(pending - frozen)]
        unavailable = {
            (van.id, at)
            for van in day.vans
            for at in range(slot, day.project.horizonSlots)
            if van.id in day.disabledVans or at < slot + self.returnSlots(day, van)
        }
        started = perf_counter()
        result = repair(
            day.instance,
            parcels,
            day.rivalHome,
            slot,
            day.perSlot,
            planner=day.basePlanner,
            unavailable=unavailable,
            closedSlots=day.closedSlots,
        )
        updated, deferred, tried = result.schedule, result.deferred, result.assignmentsTried
        seconds = perf_counter() - started
        for at in list(day.loads):
            if at >= slot:
                day.loads[at].clear()
        for van in day.vans:
            van.waiting.clear()
        day.deferred = set(deferred)
        for item in updated.assignments:
            day.loads[item.slot].append(item)
        changed = sum(future.get(item.parcelId) != (item.vehicle, item.slot) for item in updated.assignments)
        day.record(
            [
                {
                    "type": "reschedule",
                    "reassigned": changed,
                    "late": list(result.late),
                    "deferred": list(deferred),
                    "assignmentsTried": tried,
                    "seconds": seconds,
                }
            ]
        )
