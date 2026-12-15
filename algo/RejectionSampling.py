from time import perf_counter

import numpy as np


def priorSample(network, rng, n=1):
    """Draw encoded states in the supplied topological order, one array per node."""
    samples = {}
    parents, states, cpts = (network[key] for key in ("parents", "states", "cpts"))
    for node, incoming in parents.items():
        column = np.zeros(n, dtype=np.intp)
        for parent in incoming:
            column = column * len(states[parent]) + samples[parent]
        cutoffs = np.cumsum(cpts[node], axis=0)[:-1, column]
        samples[node] = np.sum(rng.random(n) >= cutoffs, axis=0)
    return samples


def rejectionSample(network, query, evidence, n, rng):
    """Return a conditional estimate, accepted count and runtime in seconds."""
    if n < 1:
        raise ValueError("sample count must be positive")
    started = perf_counter()
    states = network["states"]
    node, value = query
    queryIndex = states[node].index(value)
    evidenceIndices = {name: states[name].index(state) for name, state in evidence.items()}
    samples = priorSample(network, rng, n)
    accepted = np.ones(n, dtype=bool)
    for name, index in evidenceIndices.items():
        accepted &= samples[name] == index
    count = int(np.count_nonzero(accepted))
    estimate = float(np.mean(samples[node][accepted] == queryIndex)) if count else float("nan")
    return estimate, count, perf_counter() - started
