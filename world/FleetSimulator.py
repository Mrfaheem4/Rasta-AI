import math
from collections import defaultdict
from copy import copy
from dataclasses import dataclass, field, replace

import numpy as np

from core.Instance import Cell
from game.Policies import BlockerRival
from world.Heuristics import StopDistances
from world.Planner import Planner
from world.Simulator import Simulator, rivalStartFor, slipMove
from world.World import World


@dataclass
class Van:
    id: int
    cell: Cell
    waiting: list[int] = field(default_factory=list)
    cargo: list[int] = field(default_factory=list)
    route: list = field(default_factory=list)
    remaining: float = 0.0
    cost: float = 0.0
    replans: int = 0
    needsReplan: bool = False


class FleetDay:
    def __init__(self, instance, parcels, schedule, perSlot, seed=0, costMap=None, *, rivalHome=None):
        if not math.isfinite(perSlot) or perSlot <= 0:
            raise ValueError("slot budget must be positive and finite")
        if any(not math.isfinite(cost) or cost <= 0 for cost in instance.terrainCost.values()):
            raise ValueError("fleet movement requires positive finite terrain costs")
        self.instance = instance
        self.project = instance.project
        self.perSlot = perSlot
        self.world = World(instance)
        self.basePlanner = Planner(self.world)
        self.slotCostMap = costMap if callable(costMap) else None
        self.planner = (
            self.basePlanner if costMap is None or self.slotCostMap else Planner(self.world, costMap)
        )
        self.rng = np.random.default_rng(seed)
        if rivalHome is None:
            rivalHome = rivalStartFor(self.world, np.random.default_rng(seed))
        self.rivalHome = rivalHome
        self.disabledVans = set()
        self.closedSlots = set()

        self.rival = Simulator(self.world, self.rng, rivalHome)
        self.rivalPolicies = {}
        self.parcels = {parcel.id: parcel for parcel in parcels}
        if len(self.parcels) != len(parcels):
            raise ValueError("parcel IDs must be unique")
        self.delivered = {}
        self.vans = [Van(vehicle, instance.start) for vehicle in range(self.project.fleetSize)]
        self.loads = defaultdict(list)
        assigned = set()
        for assignment in schedule.assignments:
            parcel = self.parcels.get(assignment.parcelId)
            if parcel is None or assignment.parcelId in assigned:
                raise ValueError("schedule must assign a known parcel at most once")
            if (
                not 0 <= assignment.vehicle < len(self.vans)
                or not 0 <= assignment.slot < self.project.horizonSlots
            ):
                raise ValueError("vehicle or slot is outside the fleet day")
            if parcel.parcelClass not in self.project.vehicleCapabilities[assignment.vehicle]:
                raise ValueError("assignment uses an incompatible vehicle")
            assigned.add(parcel.id)
            self.loads[assignment.slot].append(assignment)
        self.deferred = self.parcels.keys() - assigned
        self.baysUsed = set()
        self.slot = 0
        self.turn = 0
        self.blocks = 0
        self.thefts = 0
        self.slips = 0
        self.log = []

    def startSlot(self, slot, callbacks=()):
        self.slot = slot
        self.baysUsed.clear()
        if self.slotCostMap is not None:
            self.planner = Planner(self.world, self.slotCostMap(slot))
            for van in self.vans:
                van.route.clear()
        for van in self.vans:
            van.remaining = self.perSlot
        for callback in callbacks:
            callback(self, slot)
        for assignment in self.loads[slot]:
            self.vans[assignment.vehicle].waiting.append(assignment.parcelId)
        self.record([{"type": "slotStart"}])

    def load(self, van):
        if self.slot in self.closedSlots or van.cell != self.instance.start or not van.waiting:
            return None
        if van.id not in self.baysUsed and len(self.baysUsed) >= self.project.chargingBays:
            return None
        count = self.project.vehicleCapacity - len(van.cargo)
        if count <= 0:
            return None
        picked = van.waiting[:count]
        del van.waiting[:count]
        van.cargo.extend(picked)
        van.route.clear()
        self.baysUsed.add(van.id)
        return {"type": "loaded", "vehicle": van.id, "parcels": picked}

    def goals(self, van):
        return tuple(dict.fromkeys(self.parcels[parcel].cell for parcel in van.cargo)) or (
            self.instance.start,
        )

    def deliver(self, van, events):
        delivered = [parcel for parcel in van.cargo if self.parcels[parcel].cell == van.cell]
        for parcel in delivered:
            self.delivered[parcel] = self.slot
            van.cargo.remove(parcel)
            events.append({"type": "delivered", "vehicle": van.id, "parcel": parcel})

    def move(self, van, events):
        if van.id in self.disabledVans or van.remaining <= 0:
            return False
        loaded = self.load(van)
        if loaded is not None:
            events.append(loaded)
            self.deliver(van, events)
        if not van.cargo and van.cell == self.instance.start:
            return False

        if not van.route:
            result = self.planner.plan(van.cell, self.goals(van))
            van.route = list(zip(result.actions, (state[0] for state in result.path[1:]), strict=True))
            if van.needsReplan:
                van.replans += 1
                van.needsReplan = False
                events.append({"type": "replan", "vehicle": van.id})
        if not van.route:
            return False
        action, target = van.route[0]
        rivalCell = self.rival.state.rival
        options = [move for move in self.world.neighbors(van.cell) if move[1] != rivalCell]
        if target == rivalCell:
            events.append({"type": "blocked", "vehicle": van.id})
            self.blocks += 1
            remaining = self.planner.distancesTo(target)
            candidates = [move for move in options if move[1] in remaining]
            if not candidates:
                return False
            action, target, _ = min(
                candidates,
                key=lambda move: (
                    (move[2] if move[0] == "teleport" else self.planner.world.costMap[move[1]])
                    + remaining[move[1]]
                ),
            )
            van.needsReplan = True
            van.route.clear()

        options.append(("stay", van.cell, float(self.world.costMap[van.cell])))
        (actual, cell, cost), slipped = slipMove(
            options, action, self.instance.slipFor(len(van.cargo)), self.rng
        )
        if cost > van.remaining:
            van.remaining = 0
            return False

        van.cell = cell
        van.remaining -= cost
        van.cost += cost
        if slipped:
            van.needsReplan = True
            van.route.clear()
            self.slips += 1
            events.append({"type": "slip", "vehicle": van.id, "action": actual})
        elif van.route:
            van.route.pop(0)
        self.deliver(van, events)
        return True

    def rivalTurn(self, events):
        loaded = [van for van in self.vans if van.cargo and van.id not in self.disabledVans]
        if not loaded:
            return False
        target = max(loaded, key=lambda van: (len(van.cargo), -van.id))
        goals = self.goals(target)
        if goals not in self.rivalPolicies:
            world = copy(self.world)
            world.instance = replace(self.instance, stops=goals)
            world.stopBit = {cell: 1 << index for index, cell in enumerate(goals)}
            world.fullMask = (1 << len(goals)) - 1
            self.rivalPolicies[goals] = BlockerRival(
                world, StopDistances(world, loadField=self.basePlanner.distancesTo)
            )
        state = self.rival.state
        state.agent = target.cell
        state.deliveredMask = 0
        state.carriedMask = (1 << len(goals)) - 1
        active = (self.rival.rivalTurns + 1) % self.rival.rivalEvery == 0
        action = self.rivalPolicies[goals](self.rival) if active else "stay"
        stolen = self.rival.rivalStep(action)
        if stolen:
            parcel = min(target.cargo)
            target.cargo.remove(parcel)
            target.waiting.insert(0, parcel)
            target.route.clear()
            target.needsReplan = True
            self.thefts += 1
            events.append({"type": "theft", "vehicle": target.id, "parcel": parcel})
        return stolen or self.rival.rivalMoved

    def record(self, events):
        self.log.append(
            {
                "turn": self.turn,
                "slot": self.slot,
                "rival": self.rival.state.rival,
                "vans": [{"id": van.id, "cell": van.cell, "cargo": len(van.cargo)} for van in self.vans],
                "events": events,
            }
        )

    def run(self, onSlotStart=(), *, untilSlot=None):
        slots = self.project.horizonSlots if untilSlot is None else untilSlot
        for slot in range(slots):
            self.startSlot(slot, onSlotStart)
            # A turn requires a van to move or a blocking rival to get a chance to move.
            # The cap bounds repeated blocked turns even when no travel budget is spent.
            maxTurns = 2 * math.ceil(self.perSlot / min(2, *self.instance.terrainCost.values()))
            for _ in range(maxTurns):
                events = []
                moved = False
                for van in self.vans:
                    moved = self.move(van, events) or moved
                blocked = any(event["type"] == "blocked" for event in events)
                if moved or blocked:
                    self.rivalTurn(events)
                if not moved and not events:
                    break
                self.turn += 1
                self.record(events)

        outcomes = []
        for parcel in self.parcels.values():
            delivered = self.delivered.get(parcel.id)
            onTime = delivered is not None and parcel.windowStart <= delivered < parcel.windowEnd
            outcomes.append(
                {
                    "parcel": parcel.id,
                    "deliveredSlot": delivered,
                    "onTime": onTime,
                    "deferred": parcel.id in self.deferred,
                }
            )
        onTime = sum(outcome["onTime"] for outcome in outcomes)
        late = sum(slot >= self.parcels[parcel].windowEnd for parcel, slot in self.delivered.items())
        early = len(self.delivered) - onTime - late
        return {
            "metrics": {
                "parcels": len(outcomes),
                "delivered": len(self.delivered),
                "onTime": onTime,
                "early": early,
                "late": late,
                "lateIncludingDeferred": late + len(self.deferred),
                "onTimeRate": onTime / len(outcomes) if outcomes else 0,
                "deferred": len(self.deferred),
                "undelivered": len(outcomes) - len(self.delivered),
                "totalCost": sum(van.cost for van in self.vans),
                "slips": self.slips,
                "thefts": self.thefts,
                "rivalBlocks": self.blocks,
                "replans": sum(van.replans for van in self.vans),
            },
            "outcomes": outcomes,
            "log": self.log,
        }
