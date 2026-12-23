import math
from dataclasses import dataclass

from oel_instance import make_project_extension


@dataclass(frozen=True)
class Project:
    fleetSize: int
    vehicleCapacity: int
    vehicleCapabilities: dict[int, tuple[str, ...]]
    specialClasses: tuple[str, ...]
    parcelsPerDay: int
    stressParcels: int
    horizonSlots: int
    windowWidth: int
    chargingBays: int
    bnExtraCauses: tuple[str, ...]
    riskLambda: float
    disruptions: tuple[tuple[int, str, int], ...]

    def check(self):
        """Raise ValueError if a live override would break the scheduler, the risk map or the fleet day."""
        value = self.riskLambda
        if type(value) not in (int, float) or not math.isfinite(value) or value < 0:
            raise ValueError("riskLambda must be a finite non-negative number")
        if type(self.fleetSize) is not int or not 1 <= self.fleetSize <= len(self.vehicleCapabilities):
            raise ValueError(f"fleetSize must be a whole number from 1 to {len(self.vehicleCapabilities)}")
        for name in ("vehicleCapacity", "chargingBays", "parcelsPerDay"):
            count = getattr(self, name)
            if type(count) is not int or count < 1:
                raise ValueError(f"{name} must be a positive whole number")
        for event in self.disruptions:
            if len(event) != 3 or type(event[0]) is not int or type(event[2]) is not int:
                raise ValueError("each disruption must be (slot, kind, target)")
            slot, kind, target = event
            if not 0 <= slot < self.horizonSlots:
                raise ValueError("a disruption slot is outside the scheduling horizon")
            if kind == "vehicle_breakdown":
                if not 0 <= target < len(self.vehicleCapabilities):
                    raise ValueError(f"invalid breakdown vehicle: {target}")
            elif kind not in ("rush_parcel", "depot_outage"):
                raise ValueError(f"unsupported fleet disruption: {kind}")
            elif target < 1:
                raise ValueError(f"{kind} needs a positive target")

    @classmethod
    def load(cls, ids):
        raw = make_project_extension(ids)
        return cls(
            fleetSize=raw["fleet_size"],
            vehicleCapacity=raw["vehicle_capacity"],
            vehicleCapabilities={i: tuple(classes) for i, classes in enumerate(raw["vehicle_capabilities"])},
            specialClasses=tuple(raw["special_parcel_classes"]),
            parcelsPerDay=raw["parcels_per_day"],
            stressParcels=raw["stress_test_parcels"],
            horizonSlots=raw["horizon_slots"],
            windowWidth=raw["time_window_width_slots"],
            chargingBays=raw["charging_bays"],
            bnExtraCauses=tuple(raw["bn_extra_causes"]),
            riskLambda=raw["risk_lambda"],
            disruptions=tuple(
                (event["slot"], event["type"], event["target"]) for event in raw["disruptions"]
            ),
        )
