from itertools import product

import numpy as np
from pgmpy.factors.discrete import TabularCPD
from pgmpy.models import DiscreteBayesianNetwork

# Topological order, with state names matching the stamped trip CSV.
parents = {
    "weather": (),
    "rushHour": (),
    "publicEvent": (),
    "sensorOutage": (),
    "congestion": ("weather", "rushHour", "publicEvent"),
    "delay": ("congestion", "sensorOutage", "weather"),
}
binaryStates = ("False", "True")
states = {
    "weather": ("clear", "rain"),
    "rushHour": binaryStates,
    "publicEvent": binaryStates,
    "sensorOutage": binaryStates,
    "congestion": ("low", "high"),
    "delay": binaryStates,
}


def parentAssignments(node):
    return tuple(product(*(states[parent] for parent in parents[node])))


def estimateCpts(rows):
    """Count each state and parent combination, then add one per possible outcome."""
    assignments = {
        node: {values: column for column, values in enumerate(parentAssignments(node))} for node in parents
    }
    counts = {node: np.ones((len(states[node]), len(assignments[node])), dtype=int) for node in parents}
    observed = 0
    for row in rows:
        values = {node: str(row[node]) for node in parents}
        for node, incoming in parents.items():
            state = states[node].index(values[node])
            column = assignments[node][tuple(values[parent] for parent in incoming)]
            counts[node][state, column] += 1
        observed += 1
    if not observed:
        raise ValueError("CPT estimation needs at least one observed trip")
    return {node: table / table.sum(axis=0) for node, table in counts.items()}


def buildModel(cpts):
    model = DiscreteBayesianNetwork(
        (parent, node) for node, incoming in parents.items() for parent in incoming
    )
    for node, incoming in parents.items():
        model.add_cpds(
            TabularCPD(
                node,
                len(states[node]),
                cpts[node],
                evidence=list(incoming),
                evidence_card=[len(states[parent]) for parent in incoming],
                state_names={variable: list(states[variable]) for variable in (node, *incoming)},
            )
        )
    model.check_model()
    return model
