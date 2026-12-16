from functools import cache


def minimumTourCost(depot, targets, distance):
    """Find the cheapest closed tour over a small set of targets with directed costs."""

    @cache
    def visit(cell, remaining):
        if not remaining:
            return distance(cell, depot)
        return min(
            distance(cell, target) + visit(target, remaining[:index] + remaining[index + 1 :])
            for index, target in enumerate(remaining)
        )

    return visit(depot, tuple(targets))
