from game.Evaluation import popcount
from world.Simulator import Simulator, directions

# Expected slip inflation is about 1/(1 - 0.4) at full load, plus replanning, so the budgets are
# generous multiples of the deterministic plan length.
winMultiplier = 3
drawMultiplier = 6


def judge(done: bool, steps: int, limit: int) -> str:
    """Official result, where limit = drawMultiplier * plannedSteps. A game stopped early is unfinished."""
    if not done:
        return "loss" if steps >= limit else "unfinished"
    return "win" if steps <= limit * winMultiplier // drawMultiplier else "draw"


def runEpisode(world, rng, agent, rival, rivalStart, maxSteps: int, *, trace=None) -> dict:
    """Alternate agent and rival steps until delivery or maxSteps agent steps. Callers pass
    maxSteps = drawMultiplier * plannedSteps. win: delivered within winMultiplier * plannedSteps;
    draw: delivered by maxSteps; loss: otherwise."""
    sim = Simulator(world, rng, rivalStart)
    expectedSlips = 0.0
    directionalSteps = 0
    agentStays = rivalStays = 0
    while not sim.done() and sim.state.step < maxSteps:
        if trace is not None:
            agentBefore, rivalBefore, carriedBefore = sim.state.agent, sim.state.rival, sim.state.carriedMask
        action = agent(sim)
        agentStays += action == "stay"
        if action in directions:
            directionalSteps += 1
            expectedSlips += world.instance.slipFor(popcount(sim.state.carriedMask))
        slipped = sim.agentStep(action)
        stolen = False
        if not sim.done():
            rivalAction = rival(sim) if (sim.rivalTurns + 1) % sim.rivalEvery == 0 else "stay"
            stolen = sim.rivalStep(rivalAction)
            rivalStays += sim.rivalMoved and rivalAction == "stay"
            agent.observe(slipped, stolen)
        if trace is not None:
            state = sim.state
            trace.append(
                (
                    state.step,
                    agentBefore,
                    rivalBefore,
                    carriedBefore,
                    "contest" if agent.inContest else "plan",
                    action,
                    slipped,
                    stolen,
                    state.agent,
                    state.rival,
                    state.carriedMask,
                )
            )
    s = sim.state
    return {
        "outcome": judge(sim.done(), s.step, maxSteps),
        "cost": s.cost,
        "steps": s.step,
        "slips": s.slips,
        "thefts": s.thefts,
        "replans": agent.replans,
        "slipReplans": agent.slipReplans,
        "theftReplans": agent.theftReplans,
        "blockReplans": agent.blockReplans,
        "sidesteps": agent.sidesteps,
        "contestTurns": agent.contestTurns,
        "nodes": agent.nodes,
        "agentStays": agentStays,
        "rivalStays": rivalStays,
        "plannedCost": agent.plannedCost,
        "extraCost": s.cost - agent.plannedCost,
        "delivered": popcount(s.deliveredMask),
        "expectedSlips": expectedSlips,
        "directionalSteps": directionalSteps,
    }
