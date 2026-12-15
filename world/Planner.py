import math

from algo import costField
from world.Heuristics import ReverseGrid


class Planner:
    """Exact single-target distance fields, cached for a fixed world and cost map."""

    def __init__(self, world):
        self.world = world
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
