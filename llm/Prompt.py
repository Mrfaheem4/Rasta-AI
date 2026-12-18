"""System prompts for the evaluated dispatcher: tool schemas plus short worked examples.

The examples use values that appear in no evaluated request, so they teach the format
without leaking answers."""

import json

from llm.Backends import actionReply, finalReply
from llm.ProjectTools import projectSpecs
from llm.Tools import baseInstance, toolSpecs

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


def buildSystemPrompt(project: bool = False, examples: bool = True) -> str:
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
    if examples:
        lines.append("Examples:")
        for request, reply in projectExamples if project else oelExamples:
            lines.append(f"User: {request}\n{reply}")
    return "\n".join(lines)
