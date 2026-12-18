import time
import tracemalloc
from dataclasses import replace
from hashlib import sha256

import matplotlib.pyplot as plt
import numpy as np

from algo import SearchResult, aStar, bfs, dls, greedy, ids, ucs
from core.Config import cmsIds, stampLine
from core.Instance import Instance
from experiments.Stamp import printTable, saveFigure, writeCsv
from experiments.Stats import meanCi
from world import DeliveryProblem, World
from world.Heuristics import StopDistances, exactNearest, manhattanFarthest, manhattanNearest, tunnelMst

scenarioCount = 30
eps = 1e-9
samplesPerAblation = 30
scenarioSeed = int.from_bytes(sha256(",".join(cmsIds).encode()).digest()[:8], "big")
depthLimit = 200
routeHeader = ["scenario", "config", "nodesExpanded", "runtime", "peakMemory", "cost", "optimal", "status"]


class SearchBudgetError(Exception):
    def __init__(self, result, reason):
        super().__init__(reason)
        self.result = result
        self.reason = reason


class BudgetedDeliveryProblem(DeliveryProblem):
    def __init__(self, world, maxNodes, maxSeconds):
        super().__init__(world)
        self.maxNodes = maxNodes
        self.maxSeconds = maxSeconds
        self.started = time.perf_counter()
        self.expanded = 0

    def successors(self, state):
        elapsed = time.perf_counter() - self.started
        if self.expanded >= self.maxNodes or elapsed >= self.maxSeconds:
            reason = "node budget" if self.expanded >= self.maxNodes else "time budget"
            partial = SearchResult(
                False,
                nodesExpanded=self.expanded,
                runtime=elapsed,
                peakMemory=tracemalloc.get_traced_memory()[1],
            )
            raise SearchBudgetError(partial, reason)
        self.expanded += 1
        return super().successors(state)


def boundedSearch(world, search, maxNodes, maxSeconds, **options):
    problem = BudgetedDeliveryProblem(world, maxNodes, maxSeconds)
    try:
        result = search(problem, **options)
    except SearchBudgetError as cutoff:
        return cutoff.result, cutoff.reason
    status = "found" if result.found else "no solution within depth limit" if options else "no route"
    return result, status


def reachableCells(distances):
    return sorted(distances.toNode[0])  # cells that can reach stop 1: the main connected component


def makeScenario(base, baseWorld, baseDistances, k, stopCount):
    """Use the same reachable start and ordered stop sample for both problem sizes."""
    rng = np.random.default_rng(scenarioSeed + k)
    tunnelEnds = set(baseWorld.tunnels)
    pool = [c for c in reachableCells(baseDistances) if c not in tunnelEnds]
    start = pool[int(rng.integers(len(pool)))]
    others = [c for c in pool if c != start]
    picks = rng.permutation(len(others))[:stopCount]
    inst = replace(base, start=start, stops=tuple(others[i] for i in picks))
    world = World(inst)
    world.tunnels = dict(baseWorld.tunnels)
    return inst, world


def configurations(world, distances):
    problem = DeliveryProblem(world)
    tunnel = tunnelMst(distances)
    return [
        ("UCS", lambda: ucs(problem)),
        ("A*+manhattanNearest", lambda: aStar(problem, manhattanNearest(world))),
        ("A*+manhattanFarthest", lambda: aStar(problem, manhattanFarthest(world))),
        ("A*+exactNearest", lambda: aStar(problem, exactNearest(distances))),
        ("A*+tunnelMst", lambda: aStar(problem, tunnel)),
        ("Greedy+tunnelMst", lambda: greedy(problem, tunnel)),
        ("wA*(w=2)+tunnelMst", lambda: aStar(problem, tunnel, 2.0)),
    ]


def compareScenario(k, world, distances, quick=False):
    results = {name: run() for name, run in configurations(world, distances)}
    optimal = results["UCS"].cost
    measured = {name: (r, "found" if r.found else "no route") for name, r in results.items()}
    measured["BFS"] = boundedSearch(world, bfs, 250_000, 6.0)
    depthNodes = 3_000 if quick else 25_000
    measured["DLS"] = boundedSearch(world, dls, depthNodes, 2.0, limit=depthLimit)
    measured["IDS"] = boundedSearch(world, ids, depthNodes, 2.0, maxDepth=depthLimit)
    records = [
        (
            k,
            name,
            r.nodesExpanded,
            r.runtime,
            r.peakMemory,
            r.cost if r.found else None,
            r.found and abs(r.cost - optimal) < eps,
            status,
        )
        for name, (r, status) in measured.items()
    ]
    return results, records


def routeStudy(base, baseWorld, baseDistances, count, stopCount, *, ablate=False, quick=False):
    records, failures, ablationB, gaps = [], [], [], []
    for k in range(count):
        inst, world = makeScenario(base, baseWorld, baseDistances, k, stopCount)
        distances = StopDistances(world)
        results, rows = compareScenario(k, world, distances, quick)
        records.extend(rows)
        if not quick and (k + 1) % 5 == 0:
            print(f"Completed {k + 1}/{count} scenarios with {stopCount} stops", flush=True)
        optimal = results["UCS"].cost
        if not ablate:
            continue
        initial = DeliveryProblem(world).initialState()
        for name, h in [
            ("manhattanNearest", manhattanNearest(world)),
            ("manhattanFarthest", manhattanFarthest(world)),
        ]:
            over = h(initial) - optimal
            if over > eps:
                failures.append((k, f"{name} overestimates the root", f"h={h(initial):g} > h*={optimal:g}"))
        ratio = results["Greedy+tunnelMst"].cost / optimal
        if ratio > 1.5:
            failures.append((k, "greedy cost > 1.5x optimal", f"ratio {ratio:.2f}"))
        gaps.append((100 * (results["wA*(w=2)+tunnelMst"].cost - optimal) / optimal, k))
        noTunnelWorld = World(inst)
        noTunnelWorld.tunnels = {}
        noTunnel = StopDistances(noTunnelWorld)
        b = aStar(DeliveryProblem(world), tunnelMst(noTunnel))
        ablationB.append((b.nodesExpanded, abs(b.cost - optimal) < eps))
    if gaps:
        worstGap, worstK = max(gaps)
        failures.append((worstK, "worst weighted A* gap (w=2)", f"{worstGap:.2f}%"))
    return records, failures, ablationB


def depotStudy(base, baseWorld, baseDistances, sampleCount=samplesPerAblation):
    """States with one stolen (uncarried) pending parcel: tunnelMst with vs without the depot node."""
    rng = np.random.default_rng(4242)
    cells = reachableCells(baseDistances)
    full = tunnelMst(baseDistances)

    def noDepot(state):
        return full((state[0], state[1], baseWorld.fullMask))

    variants = {"full tunnelMst": full, "(c) no depot term": noDepot}
    nodes = {name: [] for name in variants}
    overs = {name: 0 for name in variants}
    for _ in range(sampleCount):
        cell = cells[int(rng.integers(len(cells)))]
        delivered = 0
        while bin(baseWorld.fullMask & ~delivered).count("1") < 2:
            delivered = 0
            for i in range(len(base.stops)):
                if rng.random() < 0.3:
                    delivered |= 1 << i
        pending = [i for i in range(len(base.stops)) if not (delivered >> i) & 1]
        stolen = pending[int(rng.integers(len(pending)))]
        carried = baseWorld.fullMask & ~delivered & ~(1 << stolen)
        problem = DeliveryProblem(baseWorld, start=cell, deliveredMask=delivered, carriedMask=carried)
        hStar = ucs(problem).cost
        for name, h in variants.items():
            nodes[name].append(aStar(problem, h).nodesExpanded)
            overs[name] += h((cell, delivered, carried)) - hStar > eps
    return nodes, overs


def summarizeStudy(records, count, stopCount, *, reduced=False):
    names = list(dict.fromkeys(r[1] for r in records))
    stats = {}
    for name in names:
        rows = [row for row in records if row[1] == name]
        found = [row[5] for row in rows if row[5] is not None]
        stats[name] = {
            "nodes": meanCi([row[2] for row in rows]),
            "runtime": meanCi([row[3] for row in rows]),
            "peak": meanCi([row[4] / 1e6 for row in rows]),
            "cost": meanCi(found),
            "optimal": 100 * sum(row[6] for row in rows) / len(rows),
            "found": len(found),
            "timeouts": sum(row[7] in {"node budget", "time budget"} for row in rows),
        }
    header = [
        "config",
        "nodesExpanded",
        "nodesCI95",
        "runtimeS",
        "runtimeCI95",
        "peakMB",
        "peakCI95",
        "cost",
        "costCI95",
        "optimalPct",
        "found",
        "timeouts",
    ]
    tableRows = [
        (
            name,
            *row["nodes"],
            *row["runtime"],
            *row["peak"],
            *row["cost"],
            row["optimal"],
            row["found"],
            row["timeouts"],
        )
        for name, row in stats.items()
    ]
    printTable(
        f"Route configurations over {count} {stopCount}-stop scenarios (mean, 95% CI)", header, tableRows
    )
    suffix = "_reduced" if reduced else ""
    writeCsv(f"scenarios_summary{suffix}.csv", header, tableRows)
    writeCsv(f"scenarios_route{suffix}.csv", routeHeader, records)
    return stats


def main(quick=False, instance=None):
    print(stampLine)
    started = time.perf_counter()
    base = instance if instance is not None else Instance.load()
    count = 3 if quick else scenarioCount
    sampleCount = 0 if len(base.stops) < 2 else (3 if quick else samplesPerAblation)
    if quick:
        base = replace(base, stops=base.stops[:2])
    baseWorld = World(base)
    baseDistances = StopDistances(baseWorld)
    fullStops, reducedStops = (2, 1) if quick else (6, 3)

    records, failures, ablationB = routeStudy(
        base, baseWorld, baseDistances, count, fullStops, ablate=True, quick=quick
    )
    reducedRecords, _, _ = routeStudy(base, baseWorld, baseDistances, count, reducedStops, quick=quick)
    _, instanceRecords = compareScenario(base.instanceId, baseWorld, baseDistances, quick)
    printTable(f"Generated project instance ({len(base.stops)} stops)", routeHeader, instanceRecords)
    writeCsv("scenarios_instance.csv", routeHeader, instanceRecords)
    stats = summarizeStudy(records, count, fullStops)
    reducedStats = summarizeStudy(reducedRecords, count, reducedStops, reduced=True)

    depotNodes, depotOver = (
        depotStudy(base, baseWorld, baseDistances, sampleCount) if sampleCount else ({}, {})
    )
    exactRow = stats["A*+exactNearest"]
    fullRow = stats["A*+tunnelMst"]
    ablationB_nodes = meanCi([n for n, _ in ablationB])
    ablationRows = [
        ("full tunnelMst", fullRow["nodes"][0], fullRow["nodes"][1], fullRow["optimal"], None, None),
        (
            "(a) no MST term = exactNearest",
            exactRow["nodes"][0],
            exactRow["nodes"][1],
            exactRow["optimal"],
            None,
            None,
        ),
        (
            "(b) no tunnel awareness",
            ablationB_nodes[0],
            ablationB_nodes[1],
            100 * sum(ok for _, ok in ablationB) / len(ablationB),
            None,
            None,
        ),
    ]
    for name, nodes in depotNodes.items():
        m, ci = meanCi(nodes)
        ablationRows.append((name, m, ci, None, depotOver[name], f"{sampleCount} stolen-parcel states"))
    ablationHeader = ["ablation", "nodesExpanded", "nodesCI95", "optimalPct", "overestimates", "note"]
    printTable("Ablations", ablationHeader, ablationRows)
    writeCsv("scenarios_ablation.csv", ablationHeader, ablationRows)

    failureRows = [(f"scenario {k}", issue, detail) for k, issue, detail in failures]
    printTable(
        "Failure analysis (scenario ids cite the report)", ["scenario", "issue", "detail"], failureRows
    )
    writeCsv("scenarios_failures.csv", ["scenario", "issue", "detail"], failureRows)

    fig, axes = plt.subplots(1, 2, figsize=(13, 5), layout="constrained")
    for ax, size, study in zip(axes, (fullStops, reducedStops), (stats, reducedStats), strict=True):
        names = list(study)
        means = [study[name]["nodes"][0] for name in names]
        cis = [study[name]["nodes"][1] for name in names]
        lower = [min(c, 0.99 * m) for m, c in zip(means, cis, strict=True)]
        ax.bar(range(len(names)), means, yerr=[lower, cis], capsize=3)
        ax.set_xticks(range(len(names)), names, rotation=40, ha="right")
        ax.set_yscale("log")
        ax.set_ylabel("nodes expanded (mean, 95% CI)")
        ax.set_title(f"{size} stops · {count} scenarios")
    print("saved", saveFigure(fig, "scenarios_nodes.png"))
    plt.close(fig)
    print(f"runtime {time.perf_counter() - started:.1f} s")


if __name__ == "__main__":
    main()
