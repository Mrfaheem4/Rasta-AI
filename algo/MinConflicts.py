from dataclasses import dataclass
from time import perf_counter

from algo.CspProblem import CspProblem

walkProbability = 0.05  # chance of a random value instead of the best one, to leave plateaus


@dataclass
class MinConflictsResult:
    assignment: dict | None
    conflicts: int
    assignmentsTried: int
    runtime: float
    steps: int
    limitHit: bool


def minConflicts(problem: CspProblem, maxSteps, rng, fixed=None, initial=None):
    """Use seeded greedy initialization and local repair on a complete assignment.

    initial may give starting values; other movable variables start at a minimum-conflict value.
    """
    if maxSteps < 0:
        raise ValueError("step limit must be non-negative")

    started = perf_counter()
    assignment = dict(fixed or {})
    domains = {variable: tuple(problem.domain(variable)) for variable in problem.variables()}
    invalidFixed = sum(
        variable not in domains or value not in domains[variable] for variable, value in assignment.items()
    )
    emptyDomains = sum(not values for values in domains.values())
    if invalidFixed or emptyDomains:
        return MinConflictsResult(
            None, max(invalidFixed, emptyDomains), 0, perf_counter() - started, 0, False
        )

    def choose(variable, *, walk=False):
        values = domains[variable]
        if walk:
            return values[int(rng.integers(len(values)))]
        scores = [problem.conflicts(variable, value, assignment) for value in values]
        best = min(scores)
        options = [value for value, score in zip(values, scores, strict=True) if score == best]
        return options[int(rng.integers(len(options)))]

    movable = tuple(variable for variable in domains if variable not in assignment)
    initial = initial or {}
    for variable in movable:
        if initial.get(variable) in domains[variable]:
            assignment[variable] = initial[variable]
    for variable in movable:
        if variable not in assignment:
            assignment[variable] = choose(variable)

    # A problem may count every variable's conflicts in one pass instead of one call per variable.
    countAll = getattr(problem, "conflictCounts", None)

    def conflicts():
        if countAll is not None:
            return {variable: count for variable, count in countAll(assignment).items() if count}
        return {
            variable: count
            for variable, value in assignment.items()
            if (count := problem.conflicts(variable, value, assignment))
        }

    violated = conflicts()
    bestAssignment = assignment.copy()
    bestScore = sum(violated.values())
    changes = 0
    steps = 0
    while violated and steps < maxSteps:
        candidates = [variable for variable in movable if variable in violated]
        if not candidates:
            # A violation on a fixed variable can still depend on a movable neighbor.
            peers = {peer for variable in violated for peer in problem.neighbors(variable)}
            candidates = [variable for variable in movable if variable in peers]
        if not candidates:
            break
        variable = candidates[int(rng.integers(len(candidates)))]
        newValue = choose(variable, walk=rng.random() < walkProbability)
        if newValue != assignment[variable]:
            assignment[variable] = newValue
            changes += 1
        steps += 1
        violated = conflicts()
        score = sum(violated.values())
        if score < bestScore:
            bestAssignment = assignment.copy()
            bestScore = score

    return MinConflictsResult(
        bestAssignment,
        bestScore,
        changes,
        perf_counter() - started,
        steps,
        bool(bestScore and steps == maxSteps),
    )
