from dataclasses import dataclass, replace
from time import perf_counter

import numpy as np

from algo.Backtracking import backtrack
from algo.MinConflicts import minConflicts
from fleet.FleetCsp import FleetCsp
from fleet.Schedule import Assignment, Schedule
from world.Simulator import rivalStartFor
from world.World import World

methods = ("backtracking", "minConflicts")
# Assignments allowed for each attempt to restore one relaxed deadline.
shrinkLimit = 1_000
# Local repair steps for the same attempt with min-conflicts, started from the current plan.
shrinkSteps = 200
# Rounds in which min-conflicts may relax the deadlines of parcels it left in conflict.
repairRounds = 4
repairLimit = 5_000


@dataclass(frozen=True)
class ScheduleResult:
    """A solved day.

    strictStatus describes the all-on-time CSP: feasible, infeasible (proved by exhaustive backtracking),
    limit or unresolved (min-conflicts stopped with conflicts). With deferral, late lists parcels whose
    planned arrival misses the original window, and deferred lists parcels that no slot can hold. Both
    count toward lateIncludingDeferred in the fleet simulator. Counters and runtime cover the whole run.
    """

    schedule: Schedule | None
    emptyDomains: tuple[int, ...]
    slotBudget: int
    assignmentsTried: int
    runtime: float
    limitHit: bool
    conflicts: int | None = None
    steps: int | None = None
    strictStatus: str = "feasible"
    late: tuple[int, ...] = ()
    deferred: tuple[int, ...] = ()
    strictAssignmentsTried: int = 0
    strictRuntime: float = 0.0


def byDeparture(value):
    return value[1], value[0]


class DaySolver:
    """Solve the on-time CSP and, when it has no solution, the late-deferral relaxation."""

    def __init__(self, instance, parcels, rivalHome, method, seed, limit, budget, planner, constraints):
        self.instance = instance
        self.parcels = parcels
        self.rivalHome = rivalHome
        self.method = method
        self.seed = seed
        self.limit = limit
        self.models = {}
        self.base = FleetCsp(instance, parcels, rivalHome, planner=planner, budget=budget, **constraints)
        self.models[frozenset()] = self.base
        self.constraints = constraints
        self.tried = 0
        self.steps = 0
        self.limitHit = False

    def model(self, late):
        late = frozenset(late)
        if late not in self.models:
            model = FleetCsp(
                self.instance,
                self.parcels,
                self.rivalHome,
                planner=self.base.planner,
                budget=self.base.slotBudget,
                late=late,
                **self.constraints,
            )
            # Tour costs do not depend on deadlines, so every relaxation shares one cache.
            model.routeCosts = self.base.routeCosts
            model.loadCosts = self.base.loadCosts
            self.models[late] = model
        return self.models[late]

    def solve(self, late, limit, initial=None):
        """Return a consistent complete assignment or None, the parcels left in conflict and a
        consistent partial assignment."""
        model = self.model(late)
        if self.method == "minConflicts":
            solved = minConflicts(
                model,
                2_000 if limit is None else limit,
                np.random.default_rng(self.seed),
                fixed=model.fixed,
                initial=initial,
            )
            self.tried += solved.assignmentsTried
            self.steps += solved.steps
            if solved.assignment is None:
                return None, set(model.variables()), {}
            counts = model.conflictCounts(solved.assignment)
            conflicted = {
                variable for variable, count in counts.items() if count and variable not in model.fixed
            }
            self.limitHit = solved.limitHit
            # Every constraint only tightens as a load grows, so removing conflicted parcels leaves
            # a consistent partial plan.
            partial = {
                variable: value for variable, value in solved.assignment.items() if variable not in conflicted
            }
            return (None if conflicted else solved.assignment), conflicted, partial
        solved = backtrack(model, model.fixed, limit)
        self.tried += solved.assignmentsTried
        self.limitHit = solved.limitHit
        return solved.assignment, set(), solved.assignment or dict(model.fixed)

    def greedy(self, late, first=None, start=None):
        """Place parcels by earliest deadline at the earliest consistent departure."""
        model = self.model(late)
        assignment = dict(model.fixed if start is None else start)
        missed = []
        ordered = sorted(
            (parcel.id for parcel in self.parcels if parcel.id not in assignment),
            key=lambda parcelId: (
                parcelId != first,
                model.deadline(parcelId),
                len(model.domain(parcelId)),
                parcelId,
            ),
        )
        for parcelId in ordered:
            for value in sorted(model.domain(parcelId), key=byDeparture):
                self.tried += 1
                if model.consistent(parcelId, value, assignment):
                    assignment[parcelId] = value
                    break
            else:
                missed.append(parcelId)
        return assignment, missed

    def earliest(self, assignment, parcelIds, late):
        """Move each listed parcel to its earliest departure that keeps every constraint."""
        model = self.model(late)
        assignment = dict(assignment)
        for parcelId in parcelIds:
            if parcelId not in assignment or parcelId in model.fixed:
                continue
            current = assignment.pop(parcelId)
            for value in sorted(model.domain(parcelId), key=byDeparture):
                if byDeparture(value) >= byDeparture(current):
                    break
                self.tried += 1
                if model.consistent(parcelId, value, assignment):
                    current = value
                    break
            assignment[parcelId] = current
        return assignment

    def relax(self, priority=None):
        """Return an assignment, its relaxed deadlines and the parcels deferred to the next day.

        1. Ignore all windows and plan greedily by earliest deadline. This plan proves that a relaxed
           day is possible. If some parcels fit nowhere, defer them, let every other parcel be late and
           go to step 4.
        2. Only the parcels this plan delivers late may be late. Solve that relaxed CSP.
        3. Take each late parcel in turn, latest deadline first, and restore its real deadline if the
           solver still finds a plan (within shrinkLimit assignments, or shrinkSteps repair steps).
        4. Move the parcels that stay late to the earliest slot that works.
        """
        everyone = frozenset(parcel.id for parcel in self.parcels)
        solution, deferred = self.greedy(everyone, priority)
        limit = repairLimit if self.limit is None else self.limit
        if deferred:
            if self.method == "minConflicts":
                _, _, partial = self.solve(everyone, limit, solution)
                repaired, leftover = self.greedy(everyone, priority, partial)
                if len(leftover) < len(deferred):
                    solution, deferred = repaired, leftover
            late = everyone
        else:
            late = frozenset(self.missedWindows(solution))
            for _ in range(repairRounds):
                candidate, conflicted, _ = self.solve(late, limit, solution)
                if candidate is not None:
                    solution = candidate
                    break
                if not conflicted or late == everyone:
                    break
                late |= conflicted
            for parcelId in sorted(late, key=lambda parcelId: (-self.base.deadline(parcelId), parcelId)):
                tighter = late - {parcelId}
                if parcelId not in self.missedWindows(solution):
                    # The current plan already meets this deadline, so it stays consistent.
                    late = tighter
                    continue
                if self.method == "minConflicts":
                    candidate, _, _ = self.solve(tighter, shrinkSteps, solution)
                else:
                    candidate, _, _ = self.solve(tighter, shrinkLimit)
                if candidate is not None:
                    late, solution = tighter, candidate
        order = sorted(late, key=lambda parcelId: (self.base.deadline(parcelId), parcelId))
        if priority is not None:
            order.insert(0, priority)
        return self.earliest(solution, order, late), late, tuple(sorted(deferred))

    def missedWindows(self, assignment):
        """Parcels whose planned arrival bound falls after the original window."""
        model = self.base
        loads = {}
        for parcelId, value in assignment.items():
            loads.setdefault(value, []).append(parcelId)
        return tuple(
            sorted(
                parcelId
                for parcelId, (vehicle, slot) in assignment.items()
                if model.arrivalSlot(slot, model.loadCost(loads[vehicle, slot]) - model.inbound[parcelId])
                >= model.deadline(parcelId)
            )
        )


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
    defer=True,
    budget=None,
    planner=None,
    priority=None,
):
    """Solve one day with optional frozen assignments and availability constraints.

    The on-time CSP is solved first. If it has no solution and defer is set, the day is still planned
    completely: parcels may arrive after their window, never before it, and are reported as late.
    """
    if method not in methods:
        raise ValueError(f"unknown scheduling method: {method}")
    if not parcels:
        return ScheduleResult(Schedule(()), (), 0, 0, 0.0, False)
    started = perf_counter()
    if rivalHome is None:
        rivalHome = rivalStartFor(World(instance), np.random.default_rng(0))
    constraints = {"fixed": fixed, "unavailable": unavailable, "closedSlots": closedSlots}
    solver = DaySolver(instance, parcels, rivalHome, method, seed, limit, budget, planner, constraints)
    model = solver.base
    empty = tuple(variable for variable in model.variables() if not model.domain(variable))
    strictStarted = perf_counter()
    assignment, _, _ = solver.solve(frozenset(), limit)
    strictRuntime = perf_counter() - strictStarted
    strictTried = solver.tried
    strictLimit = solver.limitHit
    late, deferred = (), ()
    if assignment is not None:
        strictStatus = "feasible"
        if priority is not None:
            assignment = solver.earliest(assignment, [priority], frozenset())
    else:
        if solver.method == "minConflicts":
            strictStatus = "limit" if strictLimit else "unresolved"
        else:
            strictStatus = "limit" if strictLimit else "infeasible"
        if defer:
            assignment, _, deferred = solver.relax(priority)
            late = solver.missedWindows(assignment)
    planned = None
    if assignment is not None:
        planned = Schedule(
            tuple(Assignment(parcelId, *position) for parcelId, position in sorted(assignment.items()))
        )
    return ScheduleResult(
        planned,
        empty,
        model.slotBudget,
        solver.tried,
        perf_counter() - started,
        strictLimit if planned is None else False,
        None if method == "backtracking" else 0 if planned is not None else None,
        solver.steps if method == "minConflicts" else None,
        strictStatus,
        late,
        deferred,
        strictTried,
        strictRuntime,
    )


def repair(
    instance, parcels, rivalHome, slot, budget, *, planner, unavailable=(), closedSlots=(), priority=None
):
    """Replan pending parcels from slot onward with backtracking and late deferral."""
    pending = [replace(parcel, windowStart=max(slot, parcel.windowStart)) for parcel in parcels]
    return schedule(
        instance,
        pending,
        repairLimit,
        rivalHome=rivalHome,
        unavailable=unavailable,
        closedSlots=closedSlots,
        budget=budget,
        planner=planner,
        priority=priority,
    )


def reschedule(
    instance,
    parcels,
    rivalHome,
    slot,
    budget,
    *,
    planner,
    unavailable=(),
    closedSlots=(),
    priorityParcel=None,
):
    """Place pending parcels in the remaining horizon, preserving original delivery windows for scoring."""
    started = perf_counter()
    if not parcels:
        return Schedule(()), (), 0, perf_counter() - started
    result = repair(
        instance,
        parcels,
        rivalHome,
        slot,
        budget,
        planner=planner,
        unavailable=unavailable,
        closedSlots=closedSlots,
        priority=priorityParcel,
    )
    return result.schedule, result.deferred, result.assignmentsTried, perf_counter() - started
