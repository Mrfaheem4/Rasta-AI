import math

import numpy as np

from world.Planner import Planner
from world.World import World


def slotCost(instance, parcels):
    """Round the 75th percentile of depot-to-parcel costs up to a multiple of ten."""
    planner = Planner(World(instance))
    costs = [planner.cost(instance.start, parcel.cell) for parcel in parcels]
    if not costs or not all(math.isfinite(cost) for cost in costs):
        raise ValueError("slot cost requires at least one parcel and reachable destinations")
    return 10 * math.ceil(float(np.percentile(costs, 75)) / 10)
