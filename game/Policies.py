from algo.AlphaBeta import alphaBeta
from algo.BestFirst import bestFirst
from game.Evaluation import Evaluation, defaultWeights, manhattan
from game.MoveOrdering import orderMoves
from game.RivalGame import RivalGame
from world.DeliveryProblem import DeliveryProblem
from world.Heuristics import StopDistances, tunnelMst
from world.World import World

interceptHorizon = 30  # agent steps ahead that the interception forecast covers
contestRadius = 1  # contest only when a parcel is carried and the rival is this close (tuned on seeds 0-39)
standoffWindow = 6  # contest turns in a row without a drop in tunnelMst h count as a standoff
escapeTurns = 4  # turns of rival-avoiding plan after a standoff
# Tuned on seeds 0-39 and judged on seeds 100-129: contestRadius, depotGuard and interceptPenalty.
# The other limits were not part of that tuning.


def chebyshev(a, b) -> int:
    return max(abs(a[0] - b[0]), abs(a[1] - b[1]))


def memoized(h):
    """Cache a heuristic per state: replans revisit the same states."""
    cache = {}

    def cached(state) -> float:
        if state not in cache:
            cache[state] = h(state)
        return cache[state]

    return cached


class AvoidCell:
    """Block the rival cell and optionally add cost to nearby route steps."""

    def __init__(self, problem, cell, penaltyCells=(), penalty=0):
        self.problem = problem
        self.cell = cell
        self.penaltyCells = penaltyCells
        self.penalty = penalty

    def initialState(self):
        return self.problem.initialState()

    def isGoal(self, state) -> bool:
        return self.problem.isGoal(state)

    def successors(self, state):
        for action, nextState, cost in self.problem.successors(state):
            cell = nextState[0]
            if cell != self.cell:
                yield action, nextState, cost + (self.penalty if cell in self.penaltyCells else 0)


class DeliverFirst:
    """Forbid the depot while parcels are carried: deliver what is on board before reloading."""

    def __init__(self, problem, depot):
        self.problem = problem
        self.depot = depot

    def initialState(self):
        return self.problem.initialState()

    def isGoal(self, state) -> bool:
        return self.problem.isGoal(state)

    def successors(self, state):
        for action, nextState, cost in self.problem.successors(state):
            if not (state[2] and nextState[0] == self.depot):
                yield action, nextState, cost


class DeliveryAgent:
    """Follows an A*(tunnelMst) plan. Replans after slips, thefts, or when the rival blocks or is
    adjacent to the next cell (blockReplans); plans avoid the rival's cell. Contests a threatening
    rival with alphaBeta; a standoff (no progress for standoffWindow contest turns) is broken by
    following the rival-avoiding plan for escapeTurns.

    timedModel: contest in RivalGame under the simulator's rules (rival speed and theft cooldown)
        instead of the pessimistic full-speed, no-cooldown game.
    cooldownSafe: while the theft cooldown is above this many turns no theft can happen, so the agent
        neither contests nor routes around the rival: it follows its plan straight past it (None
        contests and avoids regardless of the cooldown).
    depotGuard: while the rival is within this Manhattan distance of the depot, plans deliver every
        carried parcel before going back to reload (0 turns this off). A reload next to the rival
        hands it a full load to steal from.
    interceptPenalty: while parcels are carried, plans pay this extra cost to enter a cell the rival
        can reach before the agent (see interceptCells); 0 turns it off.
    slipAllowance: expected agent turns per planned step under slip, for that forecast.
    """

    def __init__(
        self,
        world: World,
        distances: StopDistances,
        weights=defaultWeights,
        depth=4,
        radius=4,
        *,
        threatPenalty=0,
        timedModel=True,
        contestRadius=contestRadius,
        cooldownSafe=3,
        depotGuard=40,
        interceptPenalty=30,
        slipAllowance=1.5,
    ):
        self.world = world
        self.distances = distances
        self.heuristic = memoized(tunnelMst(distances))
        self.evaluation = Evaluation(distances, weights, world)
        self.depth = depth
        self.radius = radius
        self.threatPenalty = threatPenalty
        self.timedModel = timedModel
        self.contestRadius = contestRadius
        self.cooldownSafe = cooldownSafe
        self.depotGuard = depotGuard
        self.interceptPenalty = interceptPenalty
        self.slipAllowance = slipAllowance
        self.rivalEvery = 1
        self.route = None
        self.plannedCost = None
        self.inContest = False
        self.progress = []
        self.escapeLeft = 0
        self.lastSlipped = False
        self.lastTheft = False
        self.replans = 0
        self.slipReplans = 0
        self.theftReplans = 0
        self.blockReplans = 0
        self.sidesteps = 0
        self.contestTurns = 0
        self.nodes = 0  # alphaBeta nodes over all contest turns

    def observe(self, slipped: bool, theft: bool):
        self.lastSlipped, self.lastTheft = slipped, theft

    def planFrom(self, s, avoid=False):
        """Plan from s. With avoid, route around the rival's cell if that is possible at all; a cut-off
        rival makes the avoiding search exhaustive, so it falls back to the plain plan."""
        problem = DeliveryProblem(self.world, s.agent, s.deliveredMask, carriedMask=s.carriedMask)
        depot = self.world.instance.start
        if self.depotGuard and s.carriedMask and manhattan(s.rival, depot) <= self.depotGuard:
            problem = DeliverFirst(problem, depot)  # deliveries stay reachable: the depot only reloads
        if self.interceptPenalty and s.carriedMask and s.theftCooldown <= (self.cooldownSafe or 0):
            problem = AvoidCell(problem, None, self.interceptCells(s), self.interceptPenalty)
        if avoid:
            pending = [c for c, bit in self.world.stopBit.items() if not s.deliveredMask & bit]
            seen = self.reachable(s.agent, s.rival)
            if all(c in seen for c in (*pending, self.world.instance.start)):
                threatCells = self.threatCells(s.rival) if self.threatPenalty else ()
                result = self.astar(AvoidCell(problem, s.rival, threatCells, self.threatPenalty))
                if result.found:
                    return result
        return self.astar(problem)

    def stepsFrom(self, source, limit, teleport):
        """Breadth-first step counts from source up to limit (4-way moves, plus tunnels if teleport)."""
        steps, frontier = {source: 0}, [source]
        for depth in range(1, limit + 1):
            nextFrontier = []
            for cell in frontier:
                for action, nxt, _ in self.world.neighbors(cell):
                    if nxt not in steps and (teleport or action != "teleport"):
                        steps[nxt] = depth
                        nextFrontier.append(nxt)
            frontier = nextFrontier
        return steps

    def interceptCells(self, s) -> set:
        """Cells within interceptHorizon agent steps that the rival (walking, no tunnels, one move per
        rivalEvery turns) reaches no later than one cell short of the agent's expected arrival, which
        allows slipAllowance turns per step. Entering them invites a theft or a block."""
        agentSteps = self.stepsFrom(s.agent, interceptHorizon, True)
        reach = int(interceptHorizon * self.slipAllowance) // self.rivalEvery + 1
        rivalSteps = self.stepsFrom(s.rival, reach, False)
        return {
            cell
            for cell, k in agentSteps.items()
            if cell in rivalSteps and (rivalSteps[cell] - 1) * self.rivalEvery <= k * self.slipAllowance
        }

    def threatCells(self, rival):
        predicted = {
            rival,
            *(cell for action, cell, _ in self.world.neighbors(rival) if action != "teleport"),
        }
        return predicted | {
            cell
            for origin in predicted
            for action, cell, _ in self.world.neighbors(origin)
            if action != "teleport"
        }

    def astar(self, problem):
        # A* without the @measured wrapper: planning inside an episode is not benchmarked
        return bestFirst(problem, self.heuristic, lambda g, h: g + h)

    def reachable(self, source, blockedCell) -> set:
        seen, frontier = {source}, [source]
        while frontier:
            for _, nxt, _ in self.world.neighbors(frontier.pop()):
                if nxt != blockedCell and nxt not in seen:
                    seen.add(nxt)
                    frontier.append(nxt)
        return seen

    def nextCell(self, s):
        if not self.route:
            return None
        return {a: c for a, c, _ in self.world.neighbors(s.agent)}.get(self.route[0])

    def contest(self, sim, s) -> str:
        self.contestTurns += 1
        self.inContest = True
        self.route = None
        root = (s.agent, s.rival, s.deliveredMask, s.carriedMask)
        if self.timedModel:
            root += (s.theftCooldown, sim.rivalTurns % sim.rivalEvery)
            game = RivalGame(
                self.world,
                root,
                self.radius,
                self.evaluation,
                rivalEvery=sim.rivalEvery,
                theftCooldown=sim.cooldownLength,
            )
        else:
            game = RivalGame(self.world, root, self.radius, self.evaluation)
        result = alphaBeta(game, root, self.depth, order=orderMoves(game))
        self.nodes += result.nodes
        move = result.move
        self.progress.append(self.heuristic((s.agent, s.deliveredMask, s.carriedMask)))
        if len(self.progress) >= standoffWindow and self.progress[-1] >= self.progress[-standoffWindow]:
            self.escapeLeft = escapeTurns
            self.progress = []
        return move

    def __call__(self, sim) -> str:
        """Choose one move, by the first rule that applies:
        1. carrying, a theft is possible soon, rival within contestRadius, not escaping: contest;
        2. no route left, or a slip, a theft or a blocked next cell: replan with A* (around the rival
           when blocked or escaping), then go on;
        3. the planned step is illegal: sidestep;
        4. otherwise: take the next step of the route.
        """
        s = sim.state
        slipped, theft = self.lastSlipped, self.lastTheft
        self.lastSlipped = self.lastTheft = False
        if self.plannedCost is None:
            self.rivalEvery = sim.rivalEvery
            # plannedCost is the plain optimal plan; the route itself may carry rival penalties
            self.plannedCost = self.astar(
                DeliveryProblem(self.world, s.agent, s.deliveredMask, carriedMask=s.carriedMask)
            ).cost
            self.route = list(self.planFrom(s).actions)
        immune = self.cooldownSafe is not None and s.theftCooldown > self.cooldownSafe
        threatened = not immune and s.carriedMask != 0 and chebyshev(s.agent, s.rival) <= self.contestRadius
        if threatened and self.escapeLeft == 0:
            return self.contest(sim, s)
        if self.escapeLeft > 0:
            self.escapeLeft -= 1
        if self.inContest:
            self.inContest = False
            self.progress = []
            self.route = None
        nxt = self.nextCell(s)
        # an empty or immune agent has nothing to lose next to the rival: only its cell is in the way
        exposed = s.carriedMask != 0 and not immune
        blocked = nxt is not None and (
            nxt == s.rival
            or (exposed and manhattan(nxt, s.rival) <= 1)
            or (exposed and self.threatPenalty and nxt in self.threatCells(s.rival))
        )
        if self.route is None or not self.route or slipped or theft or blocked:
            self.replans += 1
            self.slipReplans += slipped
            self.theftReplans += theft
            self.blockReplans += bool(blocked)
            self.route = list(self.planFrom(s, avoid=blocked or self.escapeLeft > 0).actions)
        if not self.route or self.route[0] not in {m[0] for m in sim.legalMoves(s.agent, s.rival)}:
            return self.sidestep(sim, s)
        return self.route.pop(0)

    def sidestep(self, sim, s) -> str:
        """The next step is blocked: step to the legal neighbour closest to the nearest useful target,
        then replan next turn. Stay only when no neighbour is legal."""
        self.sidesteps += 1
        self.route = []
        options = [m for m in sim.legalMoves(s.agent, s.rival) if m[0] != "stay"]
        if not options:
            return "stay"
        target = self.target(s)
        return min(options, key=lambda m: m[2] + self.distances.cellCost(m[1], target))[0]

    def target(self, s) -> int:
        """Nearest pending stop; the depot if that parcel is not carried (it must be reloaded first)."""
        pending = [i for i in range(len(self.distances.stops)) if not (s.deliveredMask >> i) & 1]
        nearest = min(pending, key=lambda i: self.distances.cellCost(s.agent, i))
        return nearest if (s.carriedMask >> nearest) & 1 else self.distances.depotIndex


class BlockerRival:
    """Minimising alphaBeta in the reduced game when the agent is within the window; otherwise
    greedily walks toward the agent's nearest pending stop (4-way or stay, no teleport)."""

    def __init__(self, world: World, distances: StopDistances, depth=None, radius=4, weights=defaultWeights):
        self.world = world
        self.distances = distances
        self.depth = world.instance.adversaryDepth if depth is None else depth
        self.radius = radius
        self.evaluation = Evaluation(distances, weights, world)

    def __call__(self, sim) -> str:
        s = sim.state
        if chebyshev(s.agent, s.rival) <= self.radius:
            root = (s.agent, s.rival, s.deliveredMask, s.carriedMask)
            game = RivalGame(self.world, root, self.radius, self.evaluation)
            move = alphaBeta(game, root, self.depth, maximizing=False, order=orderMoves(game)).move
            if move == "stay" and sim.rivalStayed:  # no camping: take the best non-stay child instead
                moves = [(m, nxt) for m, nxt in game.moves(root, False) if m != "stay"]
                if moves:
                    move = min(moves, key=lambda mv: game.evaluate(mv[1]))[0]
            return move
        pending = [i for i in range(len(self.distances.stops)) if not (s.deliveredMask >> i) & 1]
        if not pending:
            return "stay"
        target = min(pending, key=lambda i: self.distances.cellCost(s.agent, i))
        options = [m for m in sim.legalMoves(s.rival, s.agent) if m[0] != "teleport"]
        if sim.rivalStayed and len(options) > 1:
            options = [m for m in options if m[0] != "stay"]
        return min(options, key=lambda m: self.distances.cellCost(m[1], target))[0]


class PassiveRival:
    """Baseline: stays put, except that the simulator's no-camping rule forces a step after a stay
    (a small confound: this baseline is not a pure no-adversary game)."""

    def __call__(self, sim) -> str:
        if not sim.rivalStayed:
            return "stay"
        s = sim.state
        return next(
            (m[0] for m in sim.legalMoves(s.rival, s.agent) if m[0] not in ("stay", "teleport")), "stay"
        )
