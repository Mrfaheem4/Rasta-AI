import numpy as np

from core.Instance import Cell
from game.Evaluation import Evaluation, defaultWeights, manhattan
from world.Heuristics import StopDistances
from world.World import World, moves

defaultRadius = 4


def windowOf(world: World, center: Cell, radius: int) -> frozenset:
    """Free cells within Chebyshev distance radius of center (center is always included)."""
    r0, c0 = center
    cells = {
        (r, c)
        for r in range(max(r0 - radius, 0), min(r0 + radius, world.rows - 1) + 1)
        for c in range(max(c0 - radius, 0), min(c0 + radius, world.cols - 1) + 1)
        if np.isfinite(world.costMap[r, c])
    }
    cells.add(center)
    return frozenset(cells)


class RivalGame:
    """Reduced delivery game: MAX = delivery agent, MIN = blocker rival, both confined to a window.

    Entering the depot reloads undelivered parcels; entering a stop delivers it if carried; the
    rival steals the lowest carried parcel when it is within Manhattan distance 1 of the agent.
    Deterministic on purpose: no slip, and no no-camping rule (that rule is simulator-only).

    Two rule sets share this class:
    - pessimistic (the default, a 4-tuple state (agent, rival, deliveredMask, carriedMask)): the
      rival moves on every ply and steals after any ply, with no theft cooldown. The blocker rival
      and the node-count table use it.
    - simulator rules (pass a 6-tuple root (..., cooldown, clock) and rivalEvery / theftCooldown):
      the rival moves only on every rivalEvery-th MIN ply (clock counts rival turns modulo
      rivalEvery, as in the simulator) and passes otherwise, the cooldown ticks down once per MIN
      ply, and a theft happens only after a MIN ply with the cooldown at 0, then resets it. The
      delivery agent uses these so its look-ahead plays the game it is actually in.
    """

    def __init__(
        self,
        world: World,
        root,
        radius: int = defaultRadius,
        evaluation: Evaluation | None = None,
        *,
        rivalEvery: int = 1,
        theftCooldown: int = 0,
    ):
        self.world = world
        self.root = root
        self.window = windowOf(world, root[0], radius)
        if evaluation is None:
            evaluation = Evaluation(StopDistances(world), defaultWeights, world)
        self.evaluation = evaluation
        self.rivalEvery = rivalEvery
        self.theftCooldown = theftCooldown

    def initialState(self):
        return self.root

    def isTerminal(self, state) -> bool:
        return state[2] == self.world.fullMask

    def evaluate(self, state) -> float:
        return self.evaluation(state)

    def moves(self, state, maximizing: bool):
        agent, rival = state[0], state[1]
        if maximizing:
            options = [("stay", agent)]
            options += [
                (a, cell)
                for a, cell, _ in self.world.neighbors(agent)
                if cell in self.window and cell != rival
            ]
        elif len(state) > 4 and (state[5] + 1) % self.rivalEvery:
            options = [("stay", rival)]  # an off turn of the slower rival: it must wait
        else:
            options = [("stay", rival)]
            options += [(a, (rival[0] + dr, rival[1] + dc)) for a, dr, dc in moves]
            options = [(a, cell) for a, cell in options if cell in self.window and cell != agent]
        for action, cell in options:
            yield action, self.advance(state, maximizing, cell)

    def advance(self, state, maximizing: bool, cell):
        if len(state) > 4:
            return self.advanceTimed(state, maximizing, cell)
        agent, rival, delivered, carried = state
        if maximizing:
            if cell != agent:
                delivered, carried = self.world.enter(cell, delivered, carried)
            agent = cell
        else:
            rival = cell
        if carried and manhattan(agent, rival) <= 1:
            carried &= carried - 1  # steal the lowest carried parcel
        return agent, rival, delivered, carried

    def advanceTimed(self, state, maximizing: bool, cell):
        """Simulator rules: the same order as Simulator.agentStep then Simulator.rivalStep."""
        agent, rival, delivered, carried, cooldown, clock = state
        if maximizing:
            if cell != agent:
                delivered, carried = self.world.enter(cell, delivered, carried)
            return cell, rival, delivered, carried, cooldown, clock
        cooldown = max(cooldown - 1, 0)
        clock = (clock + 1) % self.rivalEvery
        if carried and cooldown == 0 and manhattan(agent, cell) <= 1:
            carried &= carried - 1
            cooldown = self.theftCooldown
        return agent, cell, delivered, carried, cooldown, clock
