import math
from copy import copy
from dataclasses import replace

import numpy as np

from algo import aStar, costField
from world.DeliveryProblem import DeliveryProblem
from world.Heuristics import ReverseGrid, StopDistances, tunnelMst
from world.World import World


class Planner:
    """Plan on one fixed world and reuse its exact reverse distance fields."""

    def __init__(self, world, costMap=None):
        self.world = world
        if costMap is not None:
            costs = np.asarray(costMap, dtype=float)
            free = world.instance.grid >= 0
            if (
                costs.shape != free.shape
                or not np.isfinite(costs[free]).all()
                or np.any(costs[free] < 0)
                or not np.isposinf(costs[~free]).all()
            ):
                raise ValueError("cost map needs finite non-negative entry costs and infinite obstacles")
            self.world = copy(world)
            self.world.costMap = costs.copy()
        self.fields = {}

    def distancesTo(self, target):
        if target not in self.fields:
            self.fields[target] = costField(ReverseGrid(self.world, target))
        return self.fields[target]

    def cost(self, start, target):
        return self.distancesTo(target).get(start, math.inf)

    def nextMove(self, start, target):
        distances = self.distancesTo(target)
        return min(
            (move for move in self.world.neighbors(start) if move[1] in distances),
            key=lambda move: move[2] + distances[move[1]],
            default=None,
        )

    def plan(self, start, goals):
        goals = tuple(dict.fromkeys(goal for goal in goals if goal != start))
        world = copy(self.world)
        for row, col in (start, *goals):
            if not (0 <= row < world.rows and 0 <= col < world.cols and np.isfinite(world.costMap[row, col])):
                raise ValueError(f"invalid route cell: {(row, col)}")
        world.instance = replace(world.instance, stops=goals)
        world.stopBit = {cell: 1 << index for index, cell in enumerate(goals)}
        world.fullMask = (1 << len(goals)) - 1
        distances = StopDistances(world, loadField=self.distancesTo)
        return aStar(DeliveryProblem(world, start=start), tunnelMst(distances))


def plan(instance, start, goals, costMap=None):
    """Find a least-cost route while keeping the original depot and tunnel pairs."""
    return Planner(World(instance), costMap).plan(start, goals)
