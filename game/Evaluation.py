from world.Heuristics import StopDistances, tunnelMst
from world.World import World

rivalCap = 6  # rival distances beyond this all look the same to the evaluation
# One delivery is worth 10 units of remaining route cost. Starting values, kept after tuning:
# on seeds 0-39, rivalDistance 0.5 or 2 and theftExposure -4 or -15 gave the same number of wins.
defaultWeights = {
    "progress": 1.0,
    "delivered": 10.0,
    "rivalDistance": 0.5,
    "theftExposure": -4.0,
    "blockage": -3.0,
}


def manhattan(a, b) -> int:
    return abs(a[0] - b[0]) + abs(a[1] - b[1])


def popcount(mask: int) -> int:
    return bin(mask).count("1")


class Evaluation:
    """Score from MAX's view. Features, each a weighted term in __call__:
    progress: negated tunnelMst cost to finish (remaining work);
    delivered: parcels already delivered (what MAX is paid for);
    rivalDistance: Manhattan gap to the rival, capped (MAX wants room to move);
    theftExposure: carried parcels while the rival is adjacent and the theft cooldown (a 6-tuple
        state's fifth field; 0 in the pessimistic game) runs out by the next rival ply;
    blockage: 1 if the rival stands on the agent's best next cell toward its nearest pending stop.
    """

    def __init__(self, distances: StopDistances, weights: dict, world: World):
        self.distances = distances
        self.weights = weights
        self.world = world
        self.progressHeuristic = tunnelMst(distances)
        self.cache = {}  # the same states recur across alphaBeta branches

    def blockage(self, agent, rival, delivered) -> int:
        pending = [i for i in range(len(self.distances.stops)) if not (delivered >> i) & 1]
        if not pending:
            return 0
        nearest = min(pending, key=lambda i: self.distances.cellCost(agent, i))
        best = min(
            self.world.neighbors(agent),
            key=lambda step: step[2] + self.distances.cellCost(step[1], nearest),
            default=None,
        )
        return int(best is not None and best[1] == rival)

    def features(self, state) -> dict:
        agent, rival, delivered, carried = state[:4]
        cooldown = state[4] if len(state) > 4 else 0
        gap = manhattan(agent, rival)
        return {
            "progress": -self.progressHeuristic((agent, delivered, carried)),
            "delivered": popcount(delivered),
            "rivalDistance": min(gap, rivalCap),
            "theftExposure": popcount(carried) * int(gap <= 1 and cooldown <= 1),
            "blockage": self.blockage(agent, rival, delivered),
        }

    def __call__(self, state) -> float:
        if state not in self.cache:
            self.cache[state] = sum(
                self.weights[name] * value for name, value in self.features(state).items()
            )
        return self.cache[state]
