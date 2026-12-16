from dataclasses import dataclass

import numpy as np

from algo.Backtracking import backtrack
from algo.MinConflicts import minConflicts
from fleet.FleetCsp import FleetCsp
from fleet.Schedule import Assignment, Schedule
from world.Simulator import rivalStartFor
from world.World import World


@dataclass(frozen=True)
class ScheduleResult:
    schedule: Schedule | None
    emptyDomains: tuple[int, ...]
    slotBudget: int
    assignmentsTried: int
    runtime: float
    limitHit: bool
    conflicts: int | None = None
    steps: int | None = None


def schedule(
    instance,
    parcels,
    limit=None,
    *,
    method="backtracking",
    seed=0,
    rivalHome=None,
    fixed=None,
    unavailable=(),
    closedSlots=(),
):
    """Solve one day with optional frozen assignments and availability constraints."""
    if method not in ("backtracking", "minConflicts"):
        raise ValueError(f"unknown scheduling method: {method}")
    if not parcels:
        return ScheduleResult(Schedule(()), (), 0, 0, 0.0, False)
    if rivalHome is None:
        rivalHome = rivalStartFor(World(instance), np.random.default_rng(0))
    model = FleetCsp(
        instance, parcels, rivalHome, fixed=fixed, unavailable=unavailable, closedSlots=closedSlots
    )
    empty = tuple(variable for variable in model.variables() if not model.domain(variable))
    if method == "minConflicts":
        maxSteps = 2_000 if limit is None else limit
        solved = minConflicts(model, maxSteps, np.random.default_rng(seed), fixed=model.fixed)
        conflicts, steps = solved.conflicts, solved.steps
    else:
        solved = backtrack(model, model.fixed, limit)
        conflicts, steps = None, None
    result = None
    if solved.assignment is not None and not conflicts:
        result = Schedule(
            tuple(Assignment(parcelId, *position) for parcelId, position in sorted(solved.assignment.items()))
        )
    return ScheduleResult(
        result,
        empty,
        model.slotBudget,
        solved.assignmentsTried,
        solved.runtime,
        solved.limitHit,
        conflicts,
        steps,
    )
