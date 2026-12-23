from copy import copy
from dataclasses import dataclass

from world.Planner import Planner
from world.Simulator import slipMove
from world.World import World

rainChance = 0.25
centreEventChance = 0.30
outerEventChance = 0.08
sensorOutageChance = 0.08
rushSlots = frozenset({2, 3, 7, 8})
rainSlipIncrease = 0.10
# Our assumptions for synthetic traffic, not measured data: congestion is high when a uniform draw plus
# the causes present reaches 1.
rainLoad = 0.25
rushLoad = 0.42
eventLoad = 0.42
congestedRoadFactor = 1.6
outageSteps = 3


@dataclass(frozen=True)
class Trip:
    weather: str
    rushHour: bool
    publicEvent: bool
    sensorOutage: bool
    congestion: str
    delay: bool
    region: str
    slot: int


class TripSimulator:
    def __init__(self, instance, slotCost):
        self.instance = instance
        self.slotCost = slotCost
        self.planners = {}
        for highCongestion in (False, True):
            world = World(instance)
            if highCongestion:
                world.costMap[instance.grid == 0] *= congestedRoadFactor
            self.planners[highCongestion] = Planner(world)

    def detourPlanner(self, planner, start, target):
        """Close the first planned cell temporarily, including any tunnel entrance to it."""
        move = planner.nextMove(start, target)
        if move is None or move[1] == target:
            return None
        blocked = move[1]
        world = copy(planner.world)
        world.costMap = world.costMap.copy()
        world.costMap[blocked] = float("inf")
        world.tunnels = {a: b for a, b in world.tunnels.items() if blocked not in (a, b)}
        detour = Planner(world)
        return detour if start in detour.distancesTo(target) else None

    def run(self, parcel, rng):
        slot = int(rng.integers(self.instance.project.horizonSlots))
        rain = rng.random() < rainChance
        rushHour = slot in rushSlots
        publicEvent = rng.random() < (centreEventChance if parcel.region == "centre" else outerEventChance)
        sensorOutage = rng.random() < sensorOutageChance
        # Background variation plus independent traffic contributions. Threshold at one unit.
        load = rng.random() + rainLoad * rain + rushLoad * rushHour + eventLoad * publicEvent
        highCongestion = load >= 1.0
        planner = self.planners[highCongestion]
        target = parcel.cell
        cell = self.instance.start
        budget = (parcel.windowEnd - parcel.windowStart) * self.slotCost
        slip = min(1.0, self.instance.slipFor(1) + rainSlipIncrease * rain)
        detour = self.detourPlanner(planner, cell, target) if sensorOutage else None
        cost = 0.0
        steps = 0
        # Positive movement costs make passing the deadline terminal for this binary outcome.
        while cell != target and cost <= budget:
            if sensorOutage and steps < outageSteps and detour is None:
                cost += float(planner.world.costMap[cell])
            else:
                active = detour if detour is not None and steps < outageSteps else planner
                move = active.nextMove(cell, target)
                options = active.world.neighbors(cell)
                options.append(("stay", cell, float(active.world.costMap[cell])))
                (_, cell, entryCost), _ = slipMove(options, move[0], slip, rng)
                cost += entryCost
            steps += 1

        return Trip(
            "rain" if rain else "clear",
            rushHour,
            publicEvent,
            sensorOutage,
            "high" if highCongestion else "low",
            cost > budget,
            parcel.region,
            slot,
        )
