from dataclasses import dataclass
from time import perf_counter

from algo.CspProblem import CspProblem


@dataclass
class BacktrackResult:
    assignment: dict | None
    assignmentsTried: int
    runtime: float
    limitHit: bool


def selectVariable(choices, neighbors):
    """MRV: fewest values left. Ties go to the variable with the most unassigned neighbours (degree)."""
    return min(
        choices, key=lambda item: (len(choices[item]), -sum(peer in choices for peer in neighbors[item]))
    )


def forwardCheck(problem, peers, candidate, remaining):
    """Drop values that no longer fit; return None as soon as a peer has no value left."""
    pruned = remaining.copy()
    for peer in peers:
        if peer in pruned:
            pruned[peer] = tuple(
                value for value in pruned[peer] if problem.consistent(peer, value, candidate)
            )
            if not pruned[peer]:
                return None
    return pruned


def backtrack(problem: CspProblem, fixed=None, limit=None, *, guided=True):
    """Solve a CSP by MRV, degree tie-breaking, LCV and forward checking."""
    if limit is not None and limit < 0:
        raise ValueError("assignment limit must be non-negative")

    started = perf_counter()
    variables = tuple(problem.variables())
    neighbors = {variable: tuple(problem.neighbors(variable)) for variable in variables} if guided else {}
    assignment = dict(fixed or {})
    fixedValid = assignment.keys() <= set(variables) and all(
        value in problem.domain(variable) and problem.consistent(variable, value, assignment)
        for variable, value in assignment.items()
    )
    if not fixedValid:
        return BacktrackResult(None, 0, perf_counter() - started, False)

    domains = {
        variable: tuple(
            value for value in problem.domain(variable) if problem.consistent(variable, value, assignment)
        )
        for variable in variables
        if variable not in assignment
    }
    if any(not values for values in domains.values()):
        return BacktrackResult(None, 0, perf_counter() - started, False)
    tried = 0
    limitHit = False

    def search(current, choices):
        nonlocal tried, limitHit
        if not choices:
            return current
        variable = selectVariable(choices, neighbors) if guided else next(iter(choices))
        remaining = {peer: values for peer, values in choices.items() if peer != variable}
        candidates = []
        for value in choices[variable]:
            if not problem.consistent(variable, value, current):
                continue
            candidate = {**current, variable: value}
            pruned = forwardCheck(problem, neighbors.get(variable, ()), candidate, remaining)
            if pruned is not None:
                candidates.append((sum(map(len, pruned.values())), candidate, pruned))

        # LCV: try the value that leaves the other variables the most options first
        candidates.sort(key=lambda row: row[0], reverse=True)
        for _, candidate, pruned in candidates:
            if limit is not None and tried >= limit:
                limitHit = True
                return None
            tried += 1
            solution = search(candidate, pruned)
            if solution is not None or limitHit:
                return solution
        return None

    solution = search(assignment, domains)
    return BacktrackResult(solution, tried, perf_counter() - started, limitHit)
