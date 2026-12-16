from dataclasses import dataclass

from core.Instance import Cell


@dataclass(frozen=True)
class Parcel:
    id: int
    cell: Cell
    parcelClass: str
    windowStart: int
    windowEnd: int
    region: str


@dataclass(frozen=True)
class Assignment:
    parcelId: int
    vehicle: int
    slot: int


@dataclass(frozen=True)
class Schedule:
    assignments: tuple[Assignment, ...]

    def byVehicle(self, vehicle):
        return tuple(assignment for assignment in self.assignments if assignment.vehicle == vehicle)

    def bySlot(self, slot):
        return tuple(assignment for assignment in self.assignments if assignment.slot == slot)
