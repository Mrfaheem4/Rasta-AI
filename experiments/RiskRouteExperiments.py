from itertools import chain

import matplotlib.pyplot as plt
import numpy as np

from experiments.Stamp import printTable, saveFigure, writeCsv
from risk.RiskMap import riskCostMap, riskMap
from world.Planner import Planner, plan
from world.World import World


def routeCosts(world, result, adjusted, risk):
    plain, weighted = 0.0, 0.0
    probabilities = []
    for source, target, action in zip(result.path[:-1], result.path[1:], result.actions, strict=True):
        cell = target[0]
        baseCost = next(
            cost
            for name, destination, cost in world.neighbors(source[0])
            if name == action and destination == cell
        )
        plain += baseCost
        weighted += baseCost if action == "teleport" else adjusted[cell]
        probabilities.append(risk[cell])
    return plain, weighted, float(np.mean(probabilities))


def plotRoutes(risk, example, slot):
    start, goal, plain, weighted, plainCosts, weightedCosts = example
    fig, axes = plt.subplots(1, 2, figsize=(10, 5.5), layout="constrained")
    for ax, label, result, costs in zip(
        axes, ("Plain route", "Risk-aware route"), (plain, weighted), (plainCosts, weightedCosts), strict=True
    ):
        heatmap = ax.imshow(risk, vmin=0, vmax=1, cmap="magma")
        row, col = start
        ax.scatter(col, row, c="cyan", marker="s", label="Start")
        row, col = goal
        ax.scatter(col, row, c="white", marker="*", label="Stop")
        coordinates = [result.path[0][0]]
        for action, (cell, _, _) in zip(result.actions, result.path[1:], strict=True):
            if action == "teleport":
                coordinates.append((np.nan, np.nan))
            coordinates.append(cell)
        rows, cols = np.array(coordinates).T
        ax.plot(cols, rows, color="#79f2ff", linewidth=1.4)
        ax.set(
            title=f"{label}\nBase {costs[0]:.1f} · risk-adjusted {costs[1]:.1f}\n"
            f"Mean cell P(delay) {costs[2]:.1%}"
        )
        ax.legend(loc="lower right")
    fig.suptitle(f"Risk-aware routing · slot {slot}")
    fig.get_layout_engine().set(rect=(0, 0.05, 1, 0.95))
    fig.colorbar(heatmap, ax=axes, label="Cell P(delay)", shrink=0.75)
    saveFigure(fig, "risk_routes.png")
    plt.close(fig)


def routeStudy(instance):
    slot = min(2, instance.project.horizonSlots - 1)
    evidence = {"publicEvent": True}
    risk = riskMap(instance, slot, evidence)
    adjusted = riskCostMap(instance, slot, evidence)
    world = World(instance)
    rng = np.random.default_rng(int(instance.instanceId, 16))
    cells = sorted(Planner(world).distancesTo(instance.start))
    seededPairs = (
        tuple(cells[index] for index in rng.choice(len(cells), 2, replace=False)) for _ in range(80)
    )
    depotPairs = ((instance.start, stop) for stop in instance.stops)
    examples = []
    for start, goal in chain(depotPairs, seededPairs):
        plain = plan(instance, start, [goal])
        weighted = plan(instance, start, [goal], costMap=adjusted)
        if plain.path == weighted.path:
            continue
        plainCosts = routeCosts(world, plain, adjusted, risk)
        weightedCosts = routeCosts(world, weighted, adjusted, risk)
        if weightedCosts[1] >= plainCosts[1] - 1e-9:
            continue
        examples.append((start, goal, plain, weighted, plainCosts, weightedCosts))
        if len(examples) == 5:
            break

    if len(examples) < 5:
        raise RuntimeError(f"Only {len(examples)} seeded route changes reduced risk-adjusted cost")
    header = [
        "start",
        "goal",
        "plainBase",
        "plainAdjusted",
        "plainMeanDelayProbability",
        "riskAwareBase",
        "riskAwareAdjusted",
        "riskAwareMeanDelayProbability",
    ]
    rows = [
        (start, goal, *plainCosts, *weightedCosts)
        for start, goal, _, _, plainCosts, weightedCosts in examples
    ]
    printTable("Changed routes with lower risk-adjusted cost", header, rows)
    writeCsv("risk_route_comparison.csv", header, rows)
    plotRoutes(risk, examples[0], slot)
