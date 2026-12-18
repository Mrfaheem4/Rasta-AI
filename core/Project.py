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
