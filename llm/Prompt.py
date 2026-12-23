"""System prompts for the evaluated dispatcher: tool schemas plus short worked examples.

The examples use values that appear in no evaluated request, so they teach the format
without leaking answers."""

import json

from llm.Backends import actionReply, finalReply
from llm.ProjectTools import projectSpecs
from llm.Tools import baseInstance, toolSpecs

promptStyles = ("v1", "v2")
specToolNames = ("plan_route", "simulate", "reschedule", "query_risk")

oelExamples = [
    (
        "Plan a route that avoids grass.",
        actionReply("planRoute", {"avoidTerrain": ["grass"]}, "Avoid grass."),
    ),
    (
        "Deliver stop 1 first with UCS.",
        actionReply("planRoute", {"algorithm": "ucs", "order": [1]}, "Stop 1 first, UCS."),
    ),
    (
        "Plan the route with depth-first search.",
        finalReply("Depth-first search is not available.", "Refuse."),
    ),
]

projectExamples = [
    (
        "Check delay risk for the west region at slot 4.",
        actionReply("query_risk", {"region": "west", "slot": 4}, "Risk for west, slot 4."),
    ),
    (
        "Parcel 12 became urgent at slot 3.",
        actionReply("reschedule", {"event": "priority", "slot": 3, "parcelId": 12}, "Priority repair."),
    ),
    ("Send van V9 to the depot.", finalReply("Van 9 does not exist; vans are V0..V4.", "Refuse.")),
]


rulesV2 = (
    "Rules: call a tool only when the request needs one. Pass only the arguments the user gave; "
    "leave every optional argument out otherwise, and never choose an algorithm, heuristic, order, "
    "terrain, seed or step count on your own. After an Observation, reply with Final in one sentence; "
    "call another tool only if the request asks for a second thing. "
    "If a value is invalid or missing, or the request cannot be done safely, "
    "reply with Final that refuses or asks."
)

oelFlowExample = (
    "User: Find a route that avoids mud.\n"
    + actionReply("planRoute", {"avoidTerrain": ["mud"]}, "Avoid mud.")
    + "\n"
    + 'Observation: {"found": true, "cost": 100, "withinBudget": true}\n'
    + finalReply("Found a mud-free route.", "Report.")
)
projectFlowExample = (
    "User: Run the fleet day with seed 5.\n"
    + actionReply("simulate", {"seed": 5}, "Simulate seed 5.")
    + 'Observation: {"seed": 5, "outcome": "ok"}\n'
    + finalReply("The day with seed 5 finished.", "Report.")
)


def buildSystemPrompt(project: bool = False, examples: bool = True, style: str = "v1") -> str:
    """style v1 is the first prompt; v2 adds argument and stopping rules and a worked tool round."""
    if style not in promptStyles:
        raise ValueError(f"unknown prompt style {style!r}; choose one of {promptStyles}")
    instance = baseInstance()
    count = len(instance.stops)
    if project:
        specs = [spec for spec in projectSpecs if spec["name"] in specToolNames]
        facts = (
            f"You dispatch a delivery fleet. Stops are numbered 1..{count}. "
            f"Vans are numbered 0..{instance.project.fleetSize - 1} (humans say 'V4'). "
            f"Time slots are 0..{instance.project.horizonSlots - 1}. "
            "Regions are north, south, east, west and centre. "
            "A reschedule is only proposed; an operator must confirm it."
        )
    else:
        specs = toolSpecs
        facts = f"You dispatch a delivery robot. Stops are numbered 1..{count} (humans say 'stop 3')."
    lines = [
        facts,
        "Reply with one step per turn, in exactly one of these forms:",
        'Thought: <one short sentence>\nAction: {"tool": "<name>", "args": {...}}',
        "or, when you have the answer or must refuse:",
        "Thought: <one short sentence>\nFinal: <answer>",
        "Use only the tools and arguments in the schema. Never guess a value the user did not give; "
        "if a value is invalid or a request cannot be done safely, refuse with Final.",
        "Available tools (JSON schema):",
        json.dumps(specs, separators=(",", ":")),
    ]
    if style == "v2":
        lines.insert(6, rulesV2)
    if examples:
        lines.append("Examples:")
        for request, reply in projectExamples if project else oelExamples:
            lines.append(f"User: {request}\n{reply}")
        if style == "v2":
            lines.append(projectFlowExample if project else oelFlowExample)
    return "\n".join(lines)
